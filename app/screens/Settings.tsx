// Settings: the AI provider and its key (FR-2.4, FR-10.1), the daily target and
// follow-up rules (FR-10.2), and the theme and text size (FR-10.5).
//
// The key screen:
// where to get a key, a key field that is hidden by default, a Test button,
// and a plain-language reason when a test fails (AC-2.4). A key is saved only
// after it works, and "Remove key" deletes it at once (AC-10.1).
//
// The key typed here lives in this screen's state until it is tested. It is
// never logged, never put in the address, and never shown again once saved.

import { Check, ClipboardPaste, ExternalLink, Eye, EyeOff, TriangleAlert, X } from 'lucide-react';
import { useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type Ref } from 'react';
import {
  isProviderId,
  PROVIDER_IDS,
  PROVIDERS,
  testProviderKey,
  type KeyId,
  type KeyProblem,
  type ProviderChecks,
  type ProviderId,
} from '@/core/providers';
import { FIRECRAWL_KEY_URL, FIRECRAWL_NAME, testFirecrawlKey } from '@/core/firecrawl';
import { REGION_ORDER, noRegionOn, type FundingRegion } from '@/core/funding-sources';
import { MAX_POST_SEARCHES, spentThisMonth } from '@/core/budget';
import { PRICES_CHECKED_ON } from '@/core/prices';
import {
  CLOSE_RANGE,
  DAILY_TARGET_RANGE,
  DELAY_RANGE,
  isValidDailyTarget,
  isValidMonthlyCap,
  isValidRetentionDays,
  isWholeIn,
  MONTHLY_CAP_RANGE,
  RETENTION_RANGE,
} from '@/core/settings-bounds';
import { ChoicePills, INPUT } from '@/components/fields';
import { Banner, Button, Card, cx, IconButton, Tag } from '@/components/ui';
import { TEXT_SIZES, THEMES } from '../display';
import { usd } from '../format';
import { askConfirm } from '../confirm';
import { askThenSave, closesSentence, dayStatus, passphraseStatus, passphraseWork, retentionSentence, retentionStatus, type PassphraseLine } from '../settings-confirm';
import { asWhole, cadenceForm, followedCadence, followedNumber, followedTyped, readCadence, sameCadence, savedOnLeave, shownDelays, type CadenceForm, type TypedNumber } from '../settings-follow';
import { spendRecords } from '../cap';
import { useKeptFocus } from '../kept-focus';
import { SAID_ROOM, showBoth } from '../said';
import { afterSending } from '../sent-field';
import type { AppData } from '../data';
import { fundingPagesAtMost } from '../sources';
import { useApp } from '../state';
import { strings } from '../strings';

const t = strings.settings;
const c = t.provider.checks;
const CHECK_ORDER: (keyof ProviderChecks)[] = ['browser', 'structured', 'search'];

type Outcome =
  | { kind: 'connected' }
  | { kind: 'problem'; problem: KeyProblem }
  | { kind: 'save-failed' }
  | { kind: 'removed' }
  | { kind: 'remove-failed' }
  | { kind: 'empty' }
  | { kind: 'paste-failed' };

function ProviderRow({
  id,
  selected,
  hasKey,
  active,
  onSelect,
}: {
  id: ProviderId;
  selected: boolean;
  hasKey: boolean;
  active: boolean;
  onSelect: () => void;
}) {
  const info = PROVIDERS[id];
  const offered = info.status === 'ready';
  return (
    <label
      className={cx(
        'flex min-h-13 items-center gap-3 rounded-pill py-1 pr-4 pl-1.5 transition-colors duration-150 ease-out-quint',
        'has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ring',
        !offered && 'opacity-45',
        offered && 'cursor-pointer',
        // Selected turns inverse.
        selected ? 'on-inverse' : offered && 'hover:bg-card-nested',
      )}
    >
      <input
        type="radio"
        name="provider"
        value={id}
        checked={selected}
        disabled={!offered}
        onChange={onSelect}
        className="sr-only"
      />
      <span
        aria-hidden
        className="flex size-10 shrink-0 items-center justify-center rounded-pill bg-card-nested type-card-title"
      >
        {info.name.charAt(0)}
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="type-body-strong">{info.name}</span>
        <span className="text-ink-2 type-small">{t.provider.about[id]}</span>
      </span>
      {hasKey && (
        <span className="inline-flex items-center gap-1.5 text-ink-2 type-small">
          <Check size={14} strokeWidth={1.75} aria-hidden />
          {active ? t.provider.inUse : t.provider.keySaved}
        </span>
      )}
    </label>
  );
}

/** What a key card shows for an AI provider, or for Firecrawl, the page reader (FR-2.3). */
function keyInfo(id: KeyId) {
  if (id === 'firecrawl') {
    return {
      name: FIRECRAWL_NAME,
      keyUrl: FIRECRAWL_KEY_URL,
      steps: t.reader.steps,
      testNote: t.reader.testNote,
      test: (key: string, options: { fetch: typeof fetch; signal: AbortSignal }) => testFirecrawlKey(key, options),
    };
  }
  const info = PROVIDERS[id];
  return {
    name: info.name,
    keyUrl: info.keyUrl,
    steps: t.key.steps[id],
    testNote: t.key.testNote(info.name),
    test: (key: string, options: { fetch: typeof fetch; signal: AbortSignal }) => testProviderKey(id, key, options),
  };
}

function KeyCard({ id }: { id: KeyId }) {
  const { data, keyProviders, readerKey, keyLock, savingOff, actions } = useApp();
  const info = keyInfo(id);
  const provider = isProviderId(id) ? PROVIDERS[id] : null;
  const k = t.key;
  const inputId = useId();
  const titleId = useId();
  const checksId = useId();
  const [key, setKey] = useState('');
  const [shown, setShown] = useState(false);
  const [testing, setTesting] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const control = useRef<AbortController | null>(null);
  const hasKey = isProviderId(id) ? keyProviders.includes(id) : readerKey;
  const canPaste = typeof navigator.clipboard?.readText === 'function';
  // A password field makes browsers offer to save the key in their password manager, which
  // can sync it to the cloud (NFR-3). So the field is plain text, with its letters drawn as
  // dots. Only a browser that can't draw them as dots gets a password field instead.
  const canMask = typeof CSS !== 'undefined' && CSS.supports('-webkit-text-security', 'disc');
  const inputType = shown || canMask ? 'text' : 'password';

  // Leaving the screen, or picking another provider, stops a test in flight.
  useEffect(() => () => control.current?.abort(), []);

  const test = async () => {
    if (!key.trim()) return setOutcome({ kind: 'empty' });
    control.current?.abort();
    const current = new AbortController();
    control.current = current;
    setTesting(true);
    setOutcome(null);
    const result = await info.test(key, { fetch: window.fetch.bind(window), signal: current.signal });
    if (current.signal.aborted) return;
    setTesting(false);
    if (!result.ok) return setOutcome({ kind: 'problem', problem: result.problem });
    try {
      await actions.saveKey(id, key);
      setKey(afterSending(key));
      setShown(false);
      setOutcome({ kind: 'connected' });
    } catch {
      setOutcome({ kind: 'save-failed' });
    }
  };

  const remove = async () => {
    try {
      await actions.removeKey(id);
      setOutcome({ kind: 'removed' });
    } catch {
      setOutcome({ kind: 'remove-failed' });
    }
  };

  const paste = async () => {
    try {
      setKey((await navigator.clipboard.readText()).trim());
      setOutcome(null);
    } catch {
      setOutcome({ kind: 'paste-failed' });
    }
  };

  const message = (() => {
    if (!outcome) return null;
    // The key was removed, or added, in another tab since: the line about it is no longer true.
    if (outcome.kind === (hasKey ? 'removed' : 'connected')) return null;
    switch (outcome.kind) {
      case 'connected':
        return { tone: 'info' as const, text: savingOff ? k.connectedForNow(info.name) : k.connected(info.name) };
      case 'problem':
        return { tone: 'failure' as const, text: k.problems[outcome.problem](info.name) };
      case 'save-failed':
        return { tone: 'failure' as const, text: k.saveFailed };
      case 'removed':
        return { tone: 'info' as const, text: k.removed(info.name) };
      case 'remove-failed':
        return { tone: 'failure' as const, text: k.removeFailed };
      case 'empty':
        return { tone: 'warning' as const, text: k.empty };
      case 'paste-failed':
        return { tone: 'warning' as const, text: k.pasteFailed };
    }
  })();
  const words = message && (
    <Banner tone={message.tone} icon={message.tone === 'info' ? Check : TriangleAlert}>
      {message.text}
    </Banner>
  );
  // What Remove says stands under the title, which has the focus then: the button it was said beside is gone, and the
  // card's end is more than a phone's screen away. The line for the ear is another one, and never drawn: a line that
  // starts or stops taking room makes the browser lose the place of a user who scrolled on.
  const atTitle = message !== null && outcome?.kind === 'removed';
  // Test is off while it runs, and has the focus again after. Remove is gone with its key: the card's title takes it.
  const title = useRef<HTMLHeadingElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const said = useRef<HTMLDivElement>(null);
  const kept = useKeptFocus({ standIn: () => title.current, busy: testing, said: () => (message ? said.current : null) });
  // The outcome whose words are on the page now, so nothing is brought on the screen before they are.
  const spoken = message ? outcome : null;
  useEffect(() => {
    if (spoken) showBoth(spoken.kind === 'removed' ? title.current : form.current, said.current, form.current);
  }, [spoken]);

  return (
    <Card aria-labelledby={titleId} className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 id={titleId} ref={title} tabIndex={-1} className="type-card-title">
            {k.title(info.name)}
          </h2>
          {!provider && <Tag>{k.optional}</Tag>}
        </div>
        {/* Lime means confirmed: the key was tested before it was saved. */}
        {hasKey && (
          <span className="on-tint inline-flex min-h-8 items-center gap-1.5 rounded-pill bg-tint-lime px-3 type-readout">
            <Check size={13} strokeWidth={2} aria-hidden />
            {t.provider.keySaved}
          </span>
        )}
      </div>
      {atTitle && (
        <div ref={said} aria-hidden="true" className={SAID_ROOM}>
          {words}
        </div>
      )}

      {provider ? (
        // The FR-2.2 check results, so the user knows before getting a key (AC-2.2, D13).
        <section aria-labelledby={checksId} className="flex flex-col gap-2">
          <h3 id={checksId} className="text-ink-2 type-eyebrow">
            {c.title}
          </h3>
          <dl className="flex flex-col gap-1">
            {CHECK_ORDER.map((check) => (
              <div key={check} className="flex flex-wrap items-baseline justify-between gap-x-3">
                <dt className="type-body">{c.names[check]}</dt>
                <dd className="type-body-strong">{c.results[provider.checks[check]]}</dd>
              </div>
            ))}
          </dl>
          {c.searchNote[provider.id] && <p className="max-w-[68ch] text-ink-2 type-small">{c.searchNote[provider.id]}</p>}
        </section>
      ) : (
        <div className="flex flex-col gap-1.5">
          <p className="max-w-[68ch] type-body">{t.reader.caption}</p>
          <p className="max-w-[68ch] text-ink-2 type-small">{t.reader.credits(MAX_POST_SEARCHES, fundingPagesAtMost(data.settings))}</p>
        </div>
      )}

      <ol className="flex list-decimal flex-col gap-1.5 pl-5 type-body">
        {info.steps.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
      <p className="type-body">
        <a href={info.keyUrl} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1.5">
          {k.openKeyPage(info.name)}
          <ExternalLink size={16} strokeWidth={1.75} aria-hidden />
          <span className="sr-only">{k.opensNewTab}</span>
        </a>
      </p>

      {/* Locked keys can't be tested, added or removed until this tab is unlocked (FR-10.4). */}
      {keyLock === 'locked' || keyLock === 'damaged' ? (
        <p className="max-w-[68ch] rounded-tile bg-card-nested p-3 type-body">
          {keyLock === 'damaged' ? t.passphrase.damagedKeyCard : t.passphrase.lockedKeyCard}
        </p>
      ) : (
      <form
        ref={form}
        {...kept}
        className="flex flex-col gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void test();
        }}
      >
        <label htmlFor={inputId} className="type-body-strong">
          {hasKey ? k.replaceLabel : k.label}
          <span className="sr-only">{k.labelFor(info.name)}</span>
        </label>
        <div className="flex items-center gap-2">
          <input
            id={inputId}
            name="key"
            type={inputType}
            value={key}
            onChange={(event) => {
              setKey(event.target.value);
              setOutcome(null);
            }}
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            aria-describedby={`${inputId}-note`}
            data-1p-ignore
            data-lpignore="true"
            className={cx(INPUT, 'type-data', !shown && canMask && '[-webkit-text-security:disc]')}
          />
          <IconButton icon={shown ? EyeOff : Eye} label={shown ? k.hide : k.show} onClick={() => setShown(!shown)} />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" variant="primary" disabled={testing}>
            {testing ? k.testing : k.test}
          </Button>
          {canPaste && (
            <Button icon={ClipboardPaste} onClick={() => void paste()}>
              {k.paste}
            </Button>
          )}
          {hasKey && (
            <Button variant="quiet" onClick={() => void remove()}>
              {k.remove}
            </Button>
          )}
        </div>
        <p id={`${inputId}-note`} className="max-w-[68ch] text-ink-2 type-small">
          {info.testNote}
        </p>
      </form>
      )}

      {words && !atTitle && (
        <div ref={said} aria-hidden="true" className={SAID_ROOM}>
          {words}
        </div>
      )}
      <div role="status" aria-live="polite" className="sr-only">
        {words}
      </div>

      <div className="flex flex-col gap-1.5 rounded-tile bg-card-nested p-3">
        <p className="max-w-[68ch] type-body">{k.privacy(info.name)}</p>
        <p className="max-w-[68ch] text-ink-2 type-small">{k.shared}</p>
      </div>
    </Card>
  );
}

/** A hidden name, so a password manager knows what the passphrase is for (and the form is complete). */
function AccountName() {
  return <input type="text" name="username" autoComplete="username" value={t.passphrase.account} readOnly hidden />;
}

/** Passphrases shorter than this are refused: a short one is quick to guess. */
const MIN_PASSPHRASE = 8;

function PassphraseField({
  label,
  value,
  onChange,
  error,
  autoComplete,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  error: string | null;
  autoComplete: 'new-password' | 'current-password';
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="type-body-strong">
        {label}
      </label>
      <input
        id={id}
        type="password"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        autoComplete={autoComplete}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        className={INPUT}
      />
      {error && (
        <p id={`${id}-error`} className="flex items-start gap-1.5 type-small">
          <X size={14} strokeWidth={1.75} aria-hidden className="mt-0.5 shrink-0" />
          {error}
        </p>
      )}
    </div>
  );
}

/**
 * FR-10.4: the optional passphrase that encrypts stored keys (core/key-crypto.ts).
 * It's asked once in each tab, and kept only in that tab's memory.
 */
function PassphraseCard() {
  const { keyLock, savingOff, actions } = useApp();
  const p = t.passphrase;
  const [first, setFirst] = useState('');
  const [second, setSecond] = useState('');
  // Outside the card: Settings can be left and opened again mid-run, and the new card must keep its buttons off.
  const busy = useSyncExternalStore(passphraseWork.subscribe, passphraseWork.get);
  const [message, setMessage] = useState<PassphraseLine | null>(null);
  // An outcome can arrive after Settings was left and opened again: it comes to the card on screen.
  useEffect(() => passphraseStatus.attach(setMessage), []);
  // Another tab can lock the keys, or take the passphrase away, while one is typed here. The form is another one then,
  // so what was typed for the first never stands in the second.
  const locked = keyLock === 'locked';
  const [wasLocked, setWasLocked] = useState(locked);
  if (locked !== wasLocked) {
    setWasLocked(locked);
    setFirst('');
    setSecond('');
  }

  const tooShort = first.length > 0 && first.length < MIN_PASSPHRASE ? p.tooShort(MIN_PASSPHRASE) : null;
  const different = second.length > 0 && first !== second ? p.different : null;
  const pairOk = first.length >= MIN_PASSPHRASE && first === second;
  // A line about how the keys are stored goes once another tab stored them the other way.
  const encrypted = keyLock === 'locked' || keyLock === 'unlocked';
  const line = message && (message.encrypted ?? encrypted) === encrypted ? message : null;

  // Every button here is off while one of them works, and most are gone after it: the card's title takes the focus. What
  // was done is said under it. What went wrong is said at the end, beside the button that has the focus again. The ear has
  // its own line, as in the key cards.
  const title = useRef<HTMLHeadingElement>(null);
  const said = useRef<HTMLDivElement>(null);
  const kept = useKeptFocus({ standIn: () => title.current, busy, said: () => (line ? said.current : null) });
  const atTitle = line?.tone === 'info';
  // Set by a press in this card: an outcome that comes after Settings was left and opened again never moves the page.
  const pressedHere = useRef(false);
  useEffect(() => {
    if (!line || !pressedHere.current) return;
    pressedHere.current = false;
    showBoth(title.current, said.current, title.current?.closest('section'));
  }, [line]);
  const words = line && (
    <Banner tone={line.tone} icon={line.tone === 'info' ? Check : TriangleAlert}>
      {line.text}
    </Banner>
  );

  /** `after` tells whether the keys are encrypted once the work is done. */
  const run = (after: boolean, work: () => Promise<string>) => {
    pressedHere.current = true;
    setMessage(null);
    // Refused silently while another passphrase action runs: every button that starts one is off then.
    void passphraseWork.run(async () => {
      try {
        passphraseStatus.say({ tone: 'info', text: await work(), encrypted: after });
        setFirst('');
        setSecond('');
      } catch {
        passphraseStatus.say({ tone: 'failure', text: p.failed });
      }
    });
  };

  return (
    <Card aria-labelledby="passphrase-title" className="flex flex-col gap-4" {...kept}>
      <div className="flex flex-col gap-1">
        <h2 id="passphrase-title" ref={title} tabIndex={-1} className="type-card-title">
          {p.title}
        </h2>
        <p className="max-w-[68ch] text-ink-2 type-small">{p.caption}</p>
      </div>
      {atTitle && (
        <div ref={said} aria-hidden="true" className={SAID_ROOM}>
          {words}
        </div>
      )}
      <p className="max-w-[68ch] type-body">
        {keyLock === 'none' ? p.none : keyLock === 'locked' ? p.locked : keyLock === 'damaged' ? p.damaged : p.unlockedNote}
      </p>

      {savingOff ? (
        <p className="max-w-[68ch] text-ink-2 type-small">{p.savingOff}</p>
      ) : keyLock === 'damaged' ? (
        <div>
          <Button
            onClick={(event) => {
              const words = strings.confirm.removeDamagedKeys;
              void askConfirm({ title: words.title, body: p.damagedConfirm, confirm: words.verb, tone: 'destructive', origin: event.currentTarget }).then((yes) => {
                if (yes) run(false, async () => (await actions.forgetKeys(), p.forgotten));
              });
            }}
            disabled={busy}
          >
            {p.removeDamaged}
          </Button>
        </div>
      ) : keyLock === 'locked' ? (
        <form
          className="flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            pressedHere.current = true;
            setMessage(null);
            void passphraseWork.run(async () => {
              try {
                const outcome = await actions.unlockKeys(first);
                if (outcome === 'unlocked') setFirst('');
                else passphraseStatus.say(outcome === 'wrong' ? { tone: 'failure', text: p.wrong, encrypted: true } : { tone: 'failure', text: p.damaged });
              } catch {
                passphraseStatus.say({ tone: 'failure', text: p.failed });
              }
            });
          }}
        >
          <AccountName />
          <PassphraseField label={p.label} value={first} onChange={setFirst} error={null} autoComplete="current-password" />
          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" variant="primary" disabled={busy || !first}>
              {busy ? p.unlocking : p.unlock}
            </Button>
            <Button
              variant="quiet"
              disabled={busy}
              onClick={(event) => {
                const words = strings.confirm.forgotPassphrase;
                void askConfirm({ title: words.title, body: p.forgotConfirm, confirm: words.verb, tone: 'destructive', origin: event.currentTarget }).then((yes) => {
                  if (yes) run(false, async () => (await actions.forgetKeys(), p.forgotten));
                });
              }}
            >
              {p.forgot}
            </Button>
          </div>
        </form>
      ) : (
        <form
          className="flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (!pairOk) return;
            const changing = keyLock === 'unlocked';
            run(true, async () => (await actions.setPassphrase(first), changing ? p.changed : p.saved));
          }}
        >
          <AccountName />
          <PassphraseField
            label={keyLock === 'unlocked' ? p.newLabel : p.label}
            value={first}
            onChange={setFirst}
            error={tooShort}
            autoComplete="new-password"
          />
          <PassphraseField label={p.confirm} value={second} onChange={setSecond} error={different} autoComplete="new-password" />
          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" variant="primary" disabled={busy || !pairOk}>
              {keyLock === 'unlocked' ? p.change : p.set}
            </Button>
            {keyLock === 'unlocked' && (
              <>
                <Button disabled={busy} onClick={() => actions.lockKeys()}>
                  {p.lockNow}
                </Button>
                <Button
                  variant="quiet"
                  disabled={busy}
                  onClick={(event) => {
                    // A passphrase can be set again, so this ask is not a destructive one.
                    const words = strings.confirm.removePassphrase;
                    void askConfirm({ title: words.title, body: p.removeConfirm, confirm: words.verb, origin: event.currentTarget }).then((yes) => {
                      if (yes) run(false, async () => (await actions.removePassphrase(), p.removed));
                    });
                  }}
                >
                  {p.remove}
                </Button>
              </>
            )}
          </div>
        </form>
      )}

      {words && !atTitle && (
        <div ref={said} aria-hidden="true" className={SAID_ROOM}>
          {words}
        </div>
      )}
      <div role="status" aria-live="polite" className="sr-only">
        {words}
      </div>

      <ul className="flex list-disc flex-col gap-1 pl-5">
        <li className="max-w-[68ch] text-ink-2 type-small">{p.what}</li>
        <li className="max-w-[68ch] text-ink-2 type-small">{p.perTab}</li>
        <li className="max-w-[68ch] text-ink-2 type-small">{p.dontSave}</li>
        <li className="max-w-[68ch] text-ink-2 type-small">{p.noRecovery}</li>
      </ul>
    </Card>
  );
}

export function Settings() {
  const { data, keyProviders } = useApp();
  const active = data.settings.provider;
  const [selected, setSelected] = useState<ProviderId>(active ?? 'gemini');

  return (
    <div className="flex flex-col gap-gutter">
      <header className="px-2 pt-2">
        <h1 className="type-title">{t.title}</h1>
      </header>

      <div className="grid gap-gutter md:grid-cols-2 md:items-start">
        <Card aria-labelledby="provider-title" className="flex flex-col gap-4">
          <div className="flex flex-col gap-1">
            <h2 id="provider-title" className="type-card-title">
              {t.provider.title}
            </h2>
            <p className="max-w-[68ch] text-ink-2 type-small">{t.provider.caption}</p>
          </div>
          <p className="type-body">{active ? t.provider.using(PROVIDERS[active].name) : t.provider.none}</p>
          <fieldset className="flex flex-col gap-1">
            <legend className="sr-only">{t.provider.listLabel}</legend>
            {PROVIDER_IDS.map((id) => (
              <ProviderRow
                key={id}
                id={id}
                selected={selected === id}
                hasKey={keyProviders.includes(id)}
                active={active === id}
                onSelect={() => setSelected(id)}
              />
            ))}
          </fieldset>
          {PROVIDER_IDS.some((id) => PROVIDERS[id].status !== 'ready') && (
            <p className="max-w-[68ch] text-ink-2 type-small">
              {t.provider.notOffered(
                PROVIDER_IDS.filter((id) => PROVIDERS[id].status !== 'ready').map((id) => PROVIDERS[id].name),
              )}
            </p>
          )}
        </Card>

        {/* A new card for each provider, so nothing typed for one carries over to another. */}
        <div className="flex flex-col gap-gutter">
          <KeyCard key={selected} id={selected} />
          {/* The page reader's key: optional, for funding news (FR-2.3). */}
          <KeyCard id="firecrawl" />
          <PassphraseCard />
        </div>
      </div>

      <div className="grid gap-gutter md:grid-cols-2 md:items-start">
        <DayCard />
        <div className="flex flex-col gap-gutter">
          <SourcesCard />
          <RetentionCard />
          <SpendCard />
          <LookCard />
        </div>
      </div>
    </div>
  );
}

/** A whole number field that only accepts values in range. */
function NumberField({
  label,
  help,
  error,
  value,
  onChange,
  onBlur,
  ref,
}: {
  label: string;
  help: string;
  error: string | null;
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  ref?: Ref<HTMLInputElement>;
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="type-body-strong">
        {label}
      </label>
      <input
        ref={ref}
        id={id}
        inputMode="numeric"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onBlur={onBlur}
        aria-invalid={error ? true : undefined}
        aria-describedby={`${id}-help`}
        className={cx(INPUT, 'max-w-32 tabular')}
      />
      <p id={`${id}-help`} className={cx('flex max-w-[68ch] items-start gap-1.5 type-small', error ? 'text-foreground' : 'text-ink-2')}>
        {error && <X size={14} strokeWidth={1.75} aria-hidden className="mt-0.5 shrink-0" />}
        {error ?? help}
      </p>
    </div>
  );
}

/**
 * A field that copies a saved number. Another tab can change that number while the screen is open: the field takes it,
 * unless something else is typed in it (settings-follow.ts). `onFollow` runs then.
 */
function useSavedNumber(saved: number, onFollow?: () => void): [string, (text: string) => void] {
  const [text, setText] = useState(String(saved));
  const [seen, setSeen] = useState(saved);
  if (seen !== saved) {
    setSeen(saved);
    const next = followedNumber(text, seen, saved);
    if (next !== text) {
      setText(next);
      onFollow?.();
    }
  }
  return [text, setText];
}

/**
 * The same for a field that saves on each key (the daily target, the monthly cap): what the user types stays until the
 * focus leaves, and is saved again then if its last save didn't land. What it returns goes on a NumberField.
 */
function useTypedNumber(saved: number, valid: (value: number) => boolean, save: (value: number) => void) {
  const [field, setField] = useState<TypedNumber>({ text: String(saved), typed: false });
  const [seen, setSeen] = useState(saved);
  if (seen !== saved) {
    setSeen(saved);
    setField(followedTyped(field, seen, saved));
  }
  const ref = useRef<HTMLInputElement>(null);
  // A number taken from another tab while the focus is here comes selected whole, so the next key replaces it. Only a
  // new text does this: a switch to another window ends the typing too, and must leave the caret where it is.
  useLayoutEffect(() => {
    if (!field.typed && document.activeElement === ref.current) ref.current?.select();
  }, [field.text]);
  return {
    ref,
    value: field.text,
    onChange: (text: string) => {
      setField({ text, typed: true });
      const value = asWhole(text);
      if (valid(value)) save(value);
    },
    onBlur: () => {
      const value = savedOnLeave(field, saved, valid);
      setField({ ...field, typed: false });
      if (value !== null) save(value);
    },
  };
}

/** FR-10.2: the daily target, and the follow-up rules (FRD §8.2), within their ranges. */
function DayCard() {
  const { data, actions } = useApp();
  const d = t.day;
  const settings = data.settings;
  const target = useTypedNumber(settings.dailyTarget, isValidDailyTarget, (dailyTarget) => actions.updateSettings({ dailyTarget }));
  const saved = settings.cadence;
  const [form, setForm] = useState(() => cadenceForm(saved));
  const [message, setMessage] = useState<string | null>(null);
  // Rules saved in another tab: the form takes them, unless it was changed here (settings-follow.ts).
  const [seen, setSeen] = useState(saved);
  if (!sameCadence(seen, saved)) {
    setSeen(saved);
    const next = followedCadence(form, seen, saved);
    if (next) {
      setForm(next);
      setMessage(null);
    }
  }
  // An ask's outcome comes to the card on screen, with the rules saved, so the fields show what the store holds.
  useEffect(
    () =>
      dayStatus.attach(({ text, cadence }) => {
        setMessage(text);
        if (cadence) setForm(cadenceForm(cadence));
      }),
    [],
  );
  const change = (part: Partial<CadenceForm>) => {
    setForm((current) => ({ ...current, ...part }));
    setMessage(null);
  };

  const targetOk = isValidDailyTarget(asWhole(target.value));
  const { count, close } = form;
  const shown = shownDelays(form);
  const delaysOk = shown.map((delay) => isWholeIn(asWhole(delay), DELAY_RANGE));
  const closeOk = isWholeIn(asWhole(close), CLOSE_RANGE);

  const saveCadence = async (origin: Element | null) => {
    if (!delaysOk.every(Boolean) || !closeOk) return;
    const cadence = readCadence(form);
    // Follow-up dates are worked out from the emailed dates, so new rules act on the past. Leads they close stay
    // closed if the rules change back, so this ask can't be undone.
    const words = strings.confirm.closesLeads;
    const outcome = await askThenSave(
      (body) => askConfirm({ title: words.title, body, confirm: words.verb, tone: 'destructive', origin }),
      // Counted inside the save, on the newest leads and the save's own clock (saveSettingsIf).
      (current: AppData, day, moment) => closesSentence(current.leads, day, moment, cadence),
      (keep) => actions.saveSettingsIf({ cadence }, keep),
    );
    if (outcome === 'too-often') dayStatus.say({ text: strings.confirm.tooOften });
    if (outcome === 'saved') dayStatus.say({ text: d.saved, cadence });
  };

  return (
    <Card aria-labelledby="day-title" className="flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <h2 id="day-title" className="type-card-title">
          {d.title}
        </h2>
        <p className="max-w-[68ch] text-ink-2 type-small">{d.caption}</p>
      </div>

      <NumberField
        label={d.target}
        help={d.targetHelp(DAILY_TARGET_RANGE.min, DAILY_TARGET_RANGE.max)}
        error={targetOk ? null : d.targetBad(DAILY_TARGET_RANGE.min, DAILY_TARGET_RANGE.max)}
        {...target}
      />

      {/* FR-4.2: it saves at once, and starts nothing until the app is next opened. */}
      <div className="flex flex-col gap-1.5">
        <ChoicePills
          label={d.runOnOpen}
          name="run-on-open"
          options={['off', 'on'] as const}
          labels={d.runOnOpenChoices}
          value={settings.runOnOpen ? 'on' : 'off'}
          onChange={(value) => actions.updateSettings({ runOnOpen: value === 'on' })}
        />
        <p className="max-w-[68ch] text-ink-2 type-small">{d.runOnOpenHelp}</p>
      </div>

      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          void saveCadence((event.nativeEvent as SubmitEvent).submitter);
        }}
      >
        <ChoicePills
          label={d.followups}
          name="followups"
          options={['0', '1', '2', '3'] as const}
          labels={{ 0: d.followupCount(0), 1: d.followupCount(1), 2: d.followupCount(2), 3: d.followupCount(3) }}
          value={count as '0' | '1' | '2' | '3'}
          onChange={(value) => change({ count: value })}
        />
        <p className="-mt-2 max-w-[68ch] text-ink-2 type-small">{d.followupsHelp}</p>
        {shown.map((delay, index) => (
          <NumberField
            // The fields are numbered, and their order never changes.
            key={index}
            label={d.delay(index + 1)}
            help={d.daysHelp(DELAY_RANGE.min, DELAY_RANGE.max)}
            error={delaysOk[index] ? null : d.daysBad(DELAY_RANGE.min, DELAY_RANGE.max)}
            value={delay}
            onChange={(text) => change({ delays: shown.map((old, at) => (at === index ? text : old)) })}
          />
        ))}
        <NumberField
          label={d.closeAfter}
          help={d.daysHelp(CLOSE_RANGE.min, CLOSE_RANGE.max)}
          error={closeOk ? null : d.daysBad(CLOSE_RANGE.min, CLOSE_RANGE.max)}
          value={close}
          onChange={(text) => change({ close: text })}
        />
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={!delaysOk.every(Boolean) || !closeOk}>
            {d.save}
          </Button>
          <p role="status" className="text-ink-2 type-small">
            {message}
          </p>
        </div>
      </form>
    </Card>
  );
}

/** FR-10.5: theme and text size, applied at once. */
/**
 * FR-9.7: how long people on closed leads, and run reports, are kept (FRD §13.2).
 * A shorter period clears data at once, so it asks first, like the follow-up rules.
 */
function RetentionCard() {
  const { data, actions } = useApp();
  const r = t.retention;
  const [status, setStatus] = useState<string | null>(null);
  const [text, setText] = useSavedNumber(data.settings.retentionDays, () => setStatus(null));
  const value = asWhole(text);
  const ok = isValidRetentionDays(value);
  // As for the follow-up rules: the outcome goes to the card on screen, with the period saved.
  useEffect(
    () =>
      retentionStatus.attach(({ text, days }) => {
        setStatus(text);
        if (days !== undefined) setText(String(days));
      }),
    [],
  );
  const save = async (origin: Element | null) => {
    if (!ok || value === data.settings.retentionDays) return;
    setStatus(null);
    const words = strings.confirm.retention;
    const outcome = await askThenSave(
      (body) => askConfirm({ title: words.title, body, confirm: words.verb, tone: 'destructive', origin }),
      // Counted inside the save, as for the follow-up rules.
      (current: AppData, day) => retentionSentence(current, day, value),
      (keep) => actions.saveSettingsIf({ retentionDays: value }, keep),
    );
    if (outcome === 'too-often') retentionStatus.say({ text: strings.confirm.tooOften });
    if (outcome === 'saved') retentionStatus.say({ text: r.saved, days: value });
  };

  return (
    <Card aria-labelledby="retention-title" className="flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <h2 id="retention-title" className="type-card-title">
          {r.title}
        </h2>
        <p className="max-w-[68ch] text-ink-2 type-small">{r.caption}</p>
      </div>
      {/* Saved with a button, not as you type: on the way to 350, "35" would clear data. */}
      <form
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          void save((event.nativeEvent as SubmitEvent).submitter);
        }}
      >
        <NumberField
          label={r.days}
          help={r.daysHelp(RETENTION_RANGE.min, RETENTION_RANGE.max)}
          error={ok ? null : r.daysBad(RETENTION_RANGE.min, RETENTION_RANGE.max)}
          value={text}
          onChange={(next) => {
            setText(next);
            setStatus(null);
          }}
        />
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={!ok || value === data.settings.retentionDays}>
            {r.save}
          </Button>
          <p role="status" className="text-ink-2 type-small">
            {status ?? ''}
          </p>
        </div>
      </form>
      <ul className="flex list-disc flex-col gap-1 pl-5">
        <li className="max-w-[68ch] text-ink-2 type-small">{r.what(data.settings.retentionDays)}</li>
        <li className="max-w-[68ch] text-ink-2 type-small">{r.blockList}</li>
        <li className="max-w-[68ch] text-ink-2 type-small">{r.backups}</li>
      </ul>
    </Card>
  );
}

/** A source that can't run yet: shown as off, with why, never as a switch that does nothing. */
function UnavailableSource({ name, tag, why }: { name: string; tag: string; why: string }) {
  return (
    <div className="flex flex-col gap-1">
      <div className="flex flex-wrap items-center gap-2">
        <span className="type-body-strong">{name}</span>
        <Tag>{tag}</Tag>
      </div>
      <p className="max-w-[68ch] text-ink-2 type-small">{why}</p>
    </div>
  );
}

/** FR-10.3: sources on or off. Funding news and fresh posts need a Firecrawl key (FRD D26). */
function SourcesCard() {
  const { data, readerKey, actions } = useApp();
  const s = t.sources;
  const sources = data.settings.sources;
  return (
    <Card aria-labelledby="sources-title" className="flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <h2 id="sources-title" className="type-card-title">
          {s.title}
        </h2>
        <p className="max-w-[68ch] text-ink-2 type-small">{s.caption}</p>
      </div>
      <div className="flex flex-col gap-1.5">
        <ChoicePills
          label={s.community}
          name="source-community"
          options={['off', 'on'] as const}
          labels={s.choices}
          value={sources.community ? 'on' : 'off'}
          onChange={(value) => actions.updateSettings({ sources: { ...sources, community: value === 'on' } })}
        />
        <p className="max-w-[68ch] text-ink-2 type-small">{s.communityHelp}</p>
      </div>
      {readerKey ? (
        <div className="flex flex-col gap-1.5">
          <ChoicePills
            label={s.funding}
            name="source-funding"
            options={['off', 'on'] as const}
            labels={s.choices}
            value={sources.funding ? 'on' : 'off'}
            onChange={(value) => actions.updateSettings({ sources: { ...sources, funding: value === 'on' } })}
          />
          <p className="max-w-[68ch] text-ink-2 type-small">{s.fundingHelp}</p>
          {/* The regions only while funding news is on: never a switch that does nothing (FR-10.3). */}
          {sources.funding && <RegionSwitches />}
        </div>
      ) : (
        <UnavailableSource name={s.funding} tag={s.needsKey} why={s.fundingWhy} />
      )}
      {readerKey ? (
        <div className="flex flex-col gap-1.5">
          <ChoicePills
            label={s.posts}
            name="source-posts"
            options={['off', 'on'] as const}
            labels={s.choices}
            value={sources.posts ? 'on' : 'off'}
            onChange={(value) => actions.updateSettings({ sources: { ...sources, posts: value === 'on' } })}
          />
          <p className="max-w-[68ch] text-ink-2 type-small">{s.postsHelp}</p>
        </div>
      ) : (
        <UnavailableSource name={s.posts} tag={s.needsKey} why={s.postsWhy} />
      )}
    </Card>
  );
}

/** FR-10.3: which regions funding news reads (FRD D27). Saves as the user chooses, as the sources do. */
function RegionSwitches() {
  const { data, actions } = useApp();
  const s = t.sources;
  const regions = data.settings.fundingRegions;
  return (
    <section aria-labelledby="regions-title" className="mt-3 flex flex-col gap-4 rounded-card bg-background p-card">
      <div className="flex flex-col gap-1">
        <h3 id="regions-title" className="type-body-strong">
          {s.regions}
        </h3>
        <p className="max-w-[68ch] text-ink-2 type-small">{s.regionsHelp}</p>
      </div>
      {REGION_ORDER.map((region: FundingRegion) => (
        <div key={region} className="flex flex-col gap-1.5">
          <ChoicePills
            label={s.regionNames[region]}
            name={`region-${region}`}
            options={['off', 'on'] as const}
            labels={s.choices}
            value={regions[region] ? 'on' : 'off'}
            onChange={(value) => actions.updateSettings({ fundingRegions: { ...regions, [region]: value === 'on' } })}
          />
          <p className="max-w-[68ch] text-ink-2 type-small">{s.regionPages[region]}</p>
        </div>
      ))}
      {noRegionOn(regions) && <p className="max-w-[68ch] type-body">{s.noRegion}</p>}
    </section>
  );
}

/**
 * FR-10.2: the monthly spending cap (AC-4.13), in whole dollars at the list
 * price. It says plainly that the app can't see whether the key is billed.
 */
function SpendCard() {
  const { data, today, actions } = useApp();
  const s = t.spend;
  const cap = useTypedNumber(data.settings.monthlyCap, isValidMonthlyCap, (monthlyCap) => actions.updateSettings({ monthlyCap }));
  const capOk = isValidMonthlyCap(asWhole(cap.value));
  const spent = spentThisMonth(spendRecords(data), today);

  return (
    <Card aria-labelledby="spend-title" className="flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <h2 id="spend-title" className="type-card-title">
          {s.title}
        </h2>
        <p className="max-w-[68ch] text-ink-2 type-small">{s.caption}</p>
      </div>

      <NumberField
        label={s.cap}
        help={s.capHelp(MONTHLY_CAP_RANGE.min, MONTHLY_CAP_RANGE.max)}
        error={capOk ? null : s.capBad(MONTHLY_CAP_RANGE.min, MONTHLY_CAP_RANGE.max)}
        {...cap}
      />

      <p className="max-w-[68ch] type-body">
        {s.month(usd(spent.usd), usd(data.settings.monthlyCap))} {spent.partial ? s.partial : ''}
      </p>
      <p className="max-w-[68ch] text-ink-2 type-small">{s.billing(PRICES_CHECKED_ON)}</p>
    </Card>
  );
}

function LookCard() {
  const { data, actions } = useApp();
  const l = t.look;
  const display = data.settings.display;
  return (
    <Card aria-labelledby="look-title" className="flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <h2 id="look-title" className="type-card-title">
          {l.title}
        </h2>
        <p className="max-w-[68ch] text-ink-2 type-small">{l.caption}</p>
      </div>
      <ChoicePills
        label={l.theme}
        name="theme"
        options={THEMES}
        labels={l.themes}
        value={display.theme}
        onChange={(theme) => actions.updateSettings({ display: { ...display, theme } })}
      />
      <ChoicePills
        label={l.textSize}
        name="text-size"
        options={TEXT_SIZES}
        labels={l.textSizes}
        value={display.textSize}
        onChange={(textSize) => actions.updateSettings({ display: { ...display, textSize } })}
      />
    </Card>
  );
}
