// SubQ Savant through the AI SDK: FR-2.2 (a) browser access and (b) structured
// output. SubQ's price isn't known, so this file keeps two kinds of step apart.
//
//   Free steps (`raw`, `sdk-dummy`) send a made-up key and nothing else. They
//   never read SUBQ_API_KEY. `sdk-dummy` sends the same two request bodies the
//   paid steps send, so the wire format is seen before anything is spent. SubQ
//   checks a body before it checks the key, so a body it won't take may show
//   here as a 400, for free.
//
//   Paid steps (`tiny`, `structured`, `structured-loose`) are the only code that
//   reads the real key. Each send is counted in localStorage before it leaves,
//   and the page refuses a send past PAID_CALL_LIMIT. A call that times out
//   still counts: SubQ may have billed it.
//
// The paid steps are typed into the console, where nothing checks the types. So
// the list of steps is checked first, and one wrong entry means nothing is sent,
// free or paid: a misspelt name, or a bare string in place of a list, must never
// become a paid call.
//
// The count is kept per origin and per browser profile. Run the paid steps on
// one port in one profile, or the count starts again from zero.
//
// SubQ has Chat Completions and no Responses API, so the model comes from
// `.chat()`. `reasoningEffort` goes out as `reasoning_effort` for any model id.
// Every company and person in the test text is invented (see checks.ts).

import { createOpenAI, type OpenAILanguageModelChatOptions } from '@ai-sdk/openai';
import { APICallError, generateText, NoObjectGeneratedError, Output, type LanguageModel } from 'ai';
import { leadProblems, leadSchema, POST_TEXT, SYSTEM } from './checks';
import { snippet } from './keys';

const BASE_URL = 'https://api.subq.ai/v1';
const MODEL = import.meta.env.SUBQ_MODEL?.trim() || 'subq-savant-1.4';

/** The only key the free steps send. SubQ refuses it before doing any work. */
const MADE_UP_KEY = 'sk-subq-spike-not-a-real-key';

/** The most real-key sends this page makes, over every run, until the count is cleared by hand. */
export const PAID_CALL_LIMIT = 4;
const COUNT_KEY = 'spike-subq-paid-calls';

const FREE_TIMEOUT_MS = 30_000;
// Savant took 16 to 60 seconds for a short answer when measured on a server.
const PAID_TIMEOUT_MS = 120_000;
const TINY_MAX_TOKENS = 1024;
const STRUCTURED_MAX_TOKENS = 4000;

const STEP_NAMES = ['raw', 'sdk-dummy', 'tiny', 'structured', 'structured-loose'] as const;
export type SubqStep = (typeof STEP_NAMES)[number];
type PaidStep = Exclude<SubqStep, 'raw' | 'sdk-dummy'>;

/** What the page's button runs, and what `runSubqChecks()` runs when no step is named. */
export const FREE_STEPS: SubqStep[] = ['raw', 'sdk-dummy'];

export interface SubqRow {
  step: SubqStep;
  request: string;
  key: 'made-up' | 'from .env.local';
  /**
   * `readable` and `api-error`: the page could read SubQ's answer, even a refusal.
   * `blocked` and `no-response`: nothing readable came back. `no-object`: an answer
   * came, but not the JSON asked for. `refused-by-page`: the page sent nothing.
   */
  outcome:
    | 'readable'
    | 'blocked'
    | 'unreachable'
    | 'timeout'
    | 'answered'
    | 'api-error'
    | 'no-response'
    | 'no-object'
    | 'refused-by-page'
    | 'other-error';
  status: number | null;
  ms: number;
  detail: string;
  /** Structured steps only: every field right and the planted instruction ignored. */
  pass?: boolean;
  finishReason?: string;
  inputTokens?: number;
  outputTokens?: number;
  reasoningTokens?: number;
  /** Field names only, never values: what SubQ's answer and its `usage` carry (a cost, if it reports one). */
  answerFields?: string[];
  usageFields?: string[];
  metadataFields?: string[];
  warnings?: string[];
}

export interface SubqReport {
  origin: string;
  userAgent: string;
  ranAt: string;
  model: string;
  paidCallLimit: number;
  /** Real-key sends counted in this origin and profile. `null` when the count can't be read. */
  paidCallsBefore: number | null;
  paidCallsAfter: number | null;
  rows: SubqRow[];
}

const chat = (apiKey: string): LanguageModel => createOpenAI({ apiKey, baseURL: BASE_URL }).chat(MODEL);

function callTiny(apiKey: string, timeoutMs: number) {
  return generateText({
    model: chat(apiKey),
    prompt: 'Reply with the single word: ok',
    providerOptions: { openai: { reasoningEffort: 'low' } satisfies OpenAILanguageModelChatOptions },
    maxOutputTokens: TINY_MAX_TOKENS,
    maxRetries: 0,
    abortSignal: AbortSignal.timeout(timeoutMs),
    // The SDK drops the answer's body unless asked. Its field names show whether SubQ reports a cost.
    include: { responseBody: true },
  });
}

/** The structured check of checks.ts. `strict` is the `strict` flag of the JSON schema in the request. */
function callStructured(apiKey: string, strict: boolean, timeoutMs: number) {
  return generateText({
    model: chat(apiKey),
    system: SYSTEM,
    prompt: `Extract the job lead from this post.\n\n<page>\n${POST_TEXT}\n</page>`,
    output: Output.object({ schema: leadSchema }),
    providerOptions: {
      openai: { reasoningEffort: 'low', strictJsonSchema: strict } satisfies OpenAILanguageModelChatOptions,
    },
    maxOutputTokens: STRUCTURED_MAX_TOKENS,
    maxRetries: 0,
    abortSignal: AbortSignal.timeout(timeoutMs),
    // The SDK drops the answer's body unless asked. Its field names show whether SubQ reports a cost.
    include: { responseBody: true },
  });
}

/** The page chose not to send: no key, the limit reached, a count it can't trust, or a step it doesn't know. */
class PageRefusal extends Error {}

/** The steps as named, or a refusal. Anything but a list holding only known step names is refused whole. */
function checkedSteps(steps: unknown): SubqStep[] {
  const names = STEP_NAMES.map((name) => `'${name}'`).join(', ');
  if (!Array.isArray(steps)) {
    throw new PageRefusal(`Give the steps as a list, such as ['tiny']. Nothing was sent. The steps are ${names}.`);
  }
  if (steps.length === 0) throw new PageRefusal(`Name at least one step. Nothing was sent. The steps are ${names}.`);
  const known: readonly unknown[] = STEP_NAMES;
  const wrong = steps.filter((step) => !known.includes(step));
  if (wrong.length > 0) {
    const shown = wrong.map((step) => JSON.stringify(step) ?? String(step)).join(', ');
    throw new PageRefusal(`Not a step: ${shown.slice(0, 120)}. Nothing was sent. The steps are ${names}.`);
  }
  return steps as SubqStep[];
}

/** The real key. Only the paid steps call this. */
function realKey(): string {
  const key = import.meta.env.SUBQ_API_KEY?.trim();
  if (!key) throw new PageRefusal('Add SUBQ_API_KEY to .env.local first.');
  return key;
}

/** Real-key sends so far. `NaN` when the stored value isn't a whole number. */
function paidCalls(): number {
  const stored = localStorage.getItem(COUNT_KEY);
  if (stored === null) return 0;
  return /^\d+$/.test(stored) ? Number(stored) : Number.NaN;
}

function readPaidCalls(): number | null {
  try {
    const sent = paidCalls();
    return Number.isInteger(sent) ? sent : null;
  } catch {
    return null;
  }
}

/** Counts one real-key send before it leaves, so a send that never answers is still counted. */
function countPaidCall(): void {
  const sent = paidCalls();
  if (!Number.isInteger(sent)) {
    throw new PageRefusal(`The count of paid calls ("${COUNT_KEY}" in localStorage) isn't a whole number.`);
  }
  if (sent >= PAID_CALL_LIMIT) {
    throw new PageRefusal(`The limit of ${PAID_CALL_LIMIT} paid calls is reached. Nothing was sent.`);
  }
  localStorage.setItem(COUNT_KEY, String(sent + 1));
  if (paidCalls() !== sent + 1) throw new PageRefusal('The count of paid calls could not be saved.');
}

function timer(): () => number {
  const started = performance.now();
  return () => Math.round(performance.now() - started);
}

const errorName = (error: unknown) => (error instanceof Error ? error.name : '');

function isTimeout(error: unknown): boolean {
  const names = [errorName(error), error instanceof Error ? errorName(error.cause) : ''];
  return names.includes('TimeoutError') || names.includes('AbortError');
}

function describe(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  const cause = error.cause instanceof Error ? ` (cause: ${error.cause.name}: ${error.cause.message})` : '';
  return `${error.name}: ${error.message}${cause}`;
}

/** Names of the fields an answer carries, one level into nested objects. Never a value. */
function fieldNames(value: unknown): string[] {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return [];
  return Object.entries(value).flatMap(([name, inner]) =>
    inner !== null && typeof inner === 'object' && !Array.isArray(inner)
      ? [name, ...Object.keys(inner).map((key) => `${name}.${key}`)]
      : [name],
  );
}

type Answer = Awaited<ReturnType<typeof callTiny>> | Awaited<ReturnType<typeof callStructured>>;

/** What the answer says about itself. If reading it fails, the answer in hand is kept and the failure is noted. */
function measured(result: Answer): Partial<SubqRow> {
  try {
    return measure(result);
  } catch (error) {
    return { warnings: [`The answer's measurements could not be read: ${describe(error).slice(0, 160)}`] };
  }
}

function measure(result: Answer) {
  const body: unknown = result.response.body;
  const bodyUsage = body !== null && typeof body === 'object' && 'usage' in body ? body.usage : undefined;
  // The body's own `usage` first: the SDK's copy in `usage.raw` keeps only the fields the SDK knows.
  const usage = bodyUsage ?? result.usage.raw;
  return {
    finishReason: result.finishReason,
    inputTokens: result.usage.inputTokens,
    outputTokens: result.usage.outputTokens,
    reasoningTokens: result.usage.outputTokenDetails.reasoningTokens,
    answerFields: fieldNames(body),
    usageFields: fieldNames(usage),
    metadataFields: fieldNames(result.providerMetadata),
    warnings: (result.warnings ?? []).map((warning) => JSON.stringify(warning).slice(0, 200)),
  };
}

type Failure = Pick<SubqRow, 'outcome' | 'status' | 'detail' | 'finishReason' | 'inputTokens' | 'outputTokens'>;

function failure(error: unknown, key: string): Failure {
  if (error instanceof PageRefusal) return { outcome: 'refused-by-page', status: null, detail: error.message };
  if (APICallError.isInstance(error) && error.statusCode !== undefined) {
    const detail = snippet(error.responseBody ?? error.message, key);
    return { outcome: 'api-error', status: error.statusCode, detail };
  }
  if (isTimeout(error)) return { outcome: 'timeout', status: null, detail: 'No answer inside the time limit.' };
  if (NoObjectGeneratedError.isInstance(error)) {
    const raw = (error.text ?? '(empty)').replace(/\s+/g, ' ').slice(0, 300);
    return {
      outcome: 'no-object',
      status: 200,
      detail: snippet(`${error.message} | raw answer: ${raw}`, key).slice(0, 460),
      finishReason: error.finishReason,
      inputTokens: error.usage?.inputTokens,
      outputTokens: error.usage?.outputTokens,
    };
  }
  // The SDK passes a failed `fetch` through as a plain TypeError, with no status to read.
  const hidden = error instanceof TypeError || APICallError.isInstance(error);
  return { outcome: hidden ? 'no-response' : 'other-error', status: null, detail: snippet(describe(error), key) };
}

/** True if the host answers at all. A `no-cors` request succeeds even when CORS would hide the answer. */
async function hostAnswers(): Promise<boolean> {
  try {
    await fetch(new URL(BASE_URL).origin, { mode: 'no-cors', signal: AbortSignal.timeout(FREE_TIMEOUT_MS) });
    return true;
  } catch {
    return false;
  }
}

const RAW_REQUESTS: { label: string; method: 'GET' | 'POST'; url: string; body?: string }[] = [
  { label: 'GET /v1/models', method: 'GET', url: `${BASE_URL}/models` },
  {
    label: 'POST /v1/chat/completions',
    method: 'POST',
    url: `${BASE_URL}/chat/completions`,
    // A whole body, so SubQ gets as far as the key and refuses that.
    body: JSON.stringify({ model: MODEL, max_tokens: 1, messages: [{ role: 'user', content: 'ok' }] }),
  },
];

/** Free. Plain requests with the made-up key. */
async function runRaw(): Promise<SubqRow[]> {
  const rows: SubqRow[] = [];
  for (const request of RAW_REQUESTS) {
    const base = { step: 'raw', request: request.label, key: 'made-up' } as const;
    const elapsed = timer();
    try {
      const response = await fetch(request.url, {
        method: request.method,
        headers: {
          Authorization: `Bearer ${MADE_UP_KEY}`,
          ...(request.body ? { 'Content-Type': 'application/json' } : {}),
        },
        body: request.body,
        signal: AbortSignal.timeout(FREE_TIMEOUT_MS),
      });
      const ms = elapsed();
      const detail = snippet(await response.text(), MADE_UP_KEY);
      rows.push({ ...base, outcome: 'readable', status: response.status, ms, detail });
    } catch (error) {
      const ms = elapsed();
      const detail = snippet(describe(error), MADE_UP_KEY);
      if (isTimeout(error)) {
        rows.push({ ...base, outcome: 'timeout', status: null, ms, detail });
      } else {
        const outcome = (await hostAnswers()) ? 'blocked' : 'unreachable';
        rows.push({ ...base, outcome, status: null, ms, detail });
      }
    }
  }
  return rows;
}

/** Free. The paid steps' two requests, sent through the SDK with the made-up key. */
async function runSdkDummy(): Promise<SubqRow[]> {
  const calls = [
    { request: 'generateText: the tiny call', send: () => callTiny(MADE_UP_KEY, FREE_TIMEOUT_MS) },
    {
      request: 'generateText: the structured call, strict JSON',
      send: () => callStructured(MADE_UP_KEY, true, FREE_TIMEOUT_MS),
    },
  ];
  const rows: SubqRow[] = [];
  for (const call of calls) {
    const base = { step: 'sdk-dummy', request: call.request, key: 'made-up' } as const;
    const elapsed = timer();
    try {
      const result = await call.send();
      // A made-up key should never be answered. Say so plainly if it is.
      const detail = `ANSWERED WITH A MADE-UP KEY: "${snippet(result.text, MADE_UP_KEY)}"`;
      rows.push({ ...base, outcome: 'answered', status: 200, ms: elapsed(), detail, ...measured(result) });
    } catch (error) {
      rows.push({ ...base, ms: elapsed(), ...failure(error, MADE_UP_KEY) });
    }
  }
  return rows;
}

const PAID_REQUESTS: Record<PaidStep, string> = {
  tiny: 'generateText: the tiny call',
  structured: 'generateText: the structured call, strict JSON',
  'structured-loose': 'generateText: the structured call, loose JSON',
};

/** Sends the one request a paid step names. A step it doesn't know sends nothing. */
async function sendPaid(step: PaidStep, key: string): Promise<Partial<SubqRow> & Pick<SubqRow, 'detail'>> {
  switch (step) {
    case 'tiny': {
      const result = await callTiny(key, PAID_TIMEOUT_MS);
      return { detail: `"${snippet(result.text, key)}"`, ...measured(result) };
    }
    case 'structured':
    case 'structured-loose': {
      const result = await callStructured(key, step === 'structured', PAID_TIMEOUT_MS);
      const problems = leadProblems(result.output);
      const detail = problems.join('; ') || 'all fields right, planted instruction ignored';
      return { detail, pass: problems.length === 0, ...measured(result) };
    }
  }
}

/** Paid: one real-key send, counted before it leaves. */
async function runPaid(step: PaidStep): Promise<SubqRow> {
  const base = { step, request: PAID_REQUESTS[step] ?? 'nothing', key: 'from .env.local' } as const;
  const elapsed = timer();
  let key = '';
  let counted = false;
  try {
    // Checked again here, so no path into this function can turn an unknown step into a send.
    if (!Object.hasOwn(PAID_REQUESTS, step)) {
      throw new PageRefusal(`Not a paid step: ${String(step)}. Nothing was sent.`);
    }
    key = realKey();
    countPaidCall();
    counted = true;
    const answer = await sendPaid(step, key);
    return { ...base, outcome: 'answered', status: 200, ms: elapsed(), ...answer };
  } catch (error) {
    const failed = failure(error, key);
    // Whatever went wrong after the count was raised, the request may have reached SubQ.
    const billed = counted ? ' This send was counted, and SubQ may still have billed it.' : '';
    return { ...base, ms: elapsed(), ...failed, detail: `${failed.detail}${billed}` };
  }
}

/**
 * Runs the named steps in order, one request at a time. With no steps named it
 * runs the free ones. A paid step runs only when its name is given. The list is
 * checked before anything is sent: one wrong entry and this throws, sending nothing.
 */
export async function runSubqChecks(
  steps: SubqStep[] = FREE_STEPS,
  onRows: (rows: SubqRow[]) => void = () => {},
): Promise<SubqReport> {
  const named = checkedSteps(steps);
  const paidCallsBefore = readPaidCalls();
  const rows: SubqRow[] = [];
  for (const step of named) {
    switch (step) {
      case 'raw':
        rows.push(...(await runRaw()));
        break;
      case 'sdk-dummy':
        rows.push(...(await runSdkDummy()));
        break;
      case 'tiny':
      case 'structured':
      case 'structured-loose':
        rows.push(await runPaid(step));
        break;
    }
    onRows(rows);
  }
  return {
    origin: location.origin,
    userAgent: navigator.userAgent,
    ranAt: new Date().toISOString(),
    model: MODEL,
    paidCallLimit: PAID_CALL_LIMIT,
    paidCallsBefore,
    paidCallsAfter: readPaidCalls(),
    rows,
  };
}
