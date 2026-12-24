// The CV parts of the fact bank, by hand (FR-11.1, FR-11.8, part 2b): headlines,
// stock summaries, education and awards. Every change goes through
// core/bank-edit.ts and actions.editBank, applied to the newest data; no stored
// application record names any of them, so none is written. A summary holding a
// number no linked fact holds is saved as typed and marked check first: a CV
// takes summaries from usableSummaries only (FRD D24).
//
// A headline, an education row or an award has no id, so an edit names its
// place and the row as this screen showed it when the form opened: a row another
// tab changed since is refused, never a different row changed.

import { ArrowDown, ArrowUp, Pencil, Plus, Trash2, TriangleAlert, X } from 'lucide-react';
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { FormSaving, INPUT, TextField } from '@/components/fields';
import { Button, Card, cx, IconButton, IconTile } from '@/components/ui';
import { Checkbox } from '@/components/Checkbox';
import { oneLine, type Bank as FactBank, type Education, type Summary } from '@/core/bank';
import {
  addAvoid,
  addAward,
  addEducation,
  addHeadline,
  addSample,
  addSummary,
  charLimit,
  editAward,
  editEducation,
  editHeadline,
  editSample,
  editSummary,
  MAX_SAMPLES,
  moveHeadline,
  removeAvoid,
  removeAward,
  removeEducation,
  removeHeadline,
  removeSample,
  removeSummary,
  setCharLimit,
  summaryProblems,
  type AwardInput,
  type EditResult,
  type EducationInput,
} from '@/core/bank-edit';
import { arrowAfterMove, beforeRowChange, linkableFacts, readLimitField, startingLinks, summaryMarks, type HeldProblem } from '../bank-screen';
import { askConfirm, askLeave } from '../confirm';
import { focusLost } from '../focus';
import { useDraft } from '../form-draft';
import { focusAndShow, SAID_ROOM, showBoth } from '../said';
import { afterSending } from '../sent-field';
import { strings } from '../strings';
import { useEdit, useLeaveGuard } from './BankEdit';

const w = strings.bank.edit;
const p = strings.bank.parts;

const v = p.voice;

/** The panel's lists that hold rows: each has a new form and a delete. */
type ListSection = 'headlines' | 'summaries' | 'education' | 'awards' | 'samples';
/** The character limit has only an edit form: there is never a new one. */
type Section = ListSection | 'limit';

/** The one form open on the panel: a new row, or a row as it was shown when its form opened. */
type Open =
  | { [S in ListSection]: { section: S; kind: 'new' } }[ListSection]
  | { section: 'headlines'; kind: 'edit'; index: number; expected: string }
  | { section: 'summaries'; kind: 'edit'; summary: Summary }
  | { section: 'education'; kind: 'edit'; index: number; expected: EducationInput }
  | { section: 'awards'; kind: 'edit'; index: number; expected: AwardInput }
  | { section: 'samples'; kind: 'edit'; index: number; expected: string }
  | { section: 'limit'; kind: 'edit'; expected: number };

const educationInput = (row: Education): EducationInput => ({ school: row.school, field: row.field, degree: row.degree, start: row.start, end: row.end });
const awardInput = (row: { text: string; year: string }): AwardInput => ({ text: row.text, year: row.year });

/** The check-first mark: peach, the warning triangle in a deeper tile, its word, and one line per problem. */
function CheckFirst({ lines }: { lines: readonly string[] }) {
  return (
    <div className="on-tint flex flex-col gap-2 rounded-tile bg-tint-peach p-3">
      <p className="flex items-center gap-3 type-body-strong">
        <IconTile icon={TriangleAlert} className="bg-tint-peach-deep" />
        {p.checkFirst}
      </p>
      <p className="type-small">{p.notUsed}</p>
      <ul className="flex list-disc flex-col gap-1 pl-5 type-small">
        {lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </div>
  );
}

/**
 * A form's frame: its title takes the focus when it opens, Cancel asks before dropping typed words. Its title is an
 * h3 under a section's h2, and an h4 under one of the voice's h3 parts. Enter in a one-line field saves, as Save
 * does: the submit is the one path for Enter and the click alike, and a disabled Save stops Enter too.
 *
 * Every form here closes once it is saved, so it stands still while it is (app/form-draft.ts), Cancel included: what is
 * being saved can't be taken back.
 */
function FormCard({ title, level = 'h3', dirty, busy, reason, onSave, onCancel, children }: { title: string; level?: 'h3' | 'h4'; dirty: boolean; busy: boolean; reason: ReactNode; onSave: () => void; onCancel: () => void; children: ReactNode }) {
  const id = useId();
  const Title = level;
  useLeaveGuard(dirty);
  useEffect(() => document.getElementById(`${id}-title`)?.focus(), [id]);
  return (
    <Card as="section" aria-labelledby={`${id}-title`} className="flex flex-col gap-4">
      <Title id={`${id}-title`} tabIndex={-1} className="type-card-title">
        {title}
      </Title>
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          onSave();
        }}
        className="flex flex-col gap-4"
      >
        <FormSaving value={busy}>{children}</FormSaving>
        {reason}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" variant="primary" disabled={busy}>
            {w.save}
          </Button>
          <Button
            disabled={busy}
            onClick={async (event) => {
              // Read before the ask: the event's target is gone once the handler has awaited.
              const origin = event.currentTarget;
              if (dirty && !(await askLeave(w.leave, origin, 'discard'))) return;
              onCancel();
            }}
          >
            {w.cancel}
          </Button>
        </div>
      </form>
    </Card>
  );
}

interface FormProps {
  onDone: (said: string) => void;
  onCancel: () => void;
  onDirty: (dirty: boolean) => void;
}

function HeadlineForm({ open, onDone, onCancel, onDirty }: FormProps & { open: Extract<Open, { section: 'headlines' }> }) {
  const editing = open.kind === 'edit' ? open : null;
  const { run, busy, saving, reason } = useEdit();
  const draft = useDraft({ text: editing?.expected ?? '' }, saving, onDirty);
  const save = async () => {
    const result = await run((current) => (editing ? editHeadline(current, editing.index, editing.expected, draft.value.text) : addHeadline(current, draft.value.text)));
    if (result?.kind !== 'ok') return;
    draft.clean();
    onDone(editing ? p.saved.headlines : p.added.headlines);
  };
  return (
    <FormCard title={editing ? p.editHeadline : p.addHeadline} dirty={draft.dirty} busy={busy} reason={reason} onSave={() => void save()} onCancel={onCancel}>
      <TextField label={p.headline} value={draft.value.text} onChange={(text) => draft.set({ text })} help={p.headlinesHelp} />
    </FormCard>
  );
}

function SummaryForm({ bank, open, onDone, onCancel, onDirty }: FormProps & { bank: FactBank; open: Extract<Open, { section: 'summaries' }> }) {
  const id = useId();
  const editing = open.kind === 'edit' ? open.summary : null;
  const { run, busy, saving, reason } = useEdit();
  // A fact marked not for CVs since it was linked can't stay linked: the form starts without it, and says so.
  const [start] = useState(() => startingLinks(bank, editing?.factIds ?? []));
  const draft = useDraft({ text: editing?.text ?? '', factIds: start.kept }, saving, onDirty);
  const groups = linkableFacts(bank);
  // The marks as the summary would be saved now, so a number with no fact behind it shows before Save.
  const marks = draft.value.text.trim() ? summaryMarks(summaryProblems(bank, draft.value)) : [];
  const toggle = (factId: string, on: boolean) => draft.set((held) => ({ factIds: on ? [...held.factIds, factId] : held.factIds.filter((known) => known !== factId) }));
  const save = async () => {
    const input = { text: draft.value.text, factIds: draft.value.factIds };
    const result = await run((current): EditResult => (editing ? editSummary(current, editing.id, editing, input) : addSummary(current, input)));
    if (result?.kind !== 'ok') return;
    draft.clean();
    onDone(editing ? p.saved.summaries : p.added.summaries);
  };
  return (
    <FormCard title={editing ? p.editSummary : p.addSummary} dirty={draft.dirty} busy={busy} reason={reason} onSave={() => void save()} onCancel={onCancel}>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${id}-text`} className="type-body-strong">
          {p.summary}
        </label>
        <textarea
          id={`${id}-text`}
          value={draft.value.text}
          rows={4}
          readOnly={busy}
          onChange={(event) => draft.set({ text: event.target.value })}
          aria-describedby={`${id}-help`}
          className={cx(INPUT, 'min-h-24 rounded-tile py-2')}
        />
        <p id={`${id}-help`} className="max-w-[68ch] text-ink-2 type-small">
          {p.summariesHelp}
        </p>
      </div>
      <fieldset className="flex flex-col gap-3">
        <legend className="mb-1 type-body-strong">{p.factsBehind}</legend>
        <p className="max-w-[68ch] text-ink-2 type-small">{p.factsBehindHelp}</p>
        {start.unlinked > 0 && <p className="max-w-[68ch] type-small">{p.unlinkOnSave(start.unlinked)}</p>}
        {groups.length === 0 ? (
          <p className="text-ink-2 type-small">{p.noFactsToLink}</p>
        ) : (
          groups.map((group) => (
            <fieldset key={group.id} className="flex flex-col gap-1 rounded-tile bg-background p-3">
              <legend className="text-ink-2 type-eyebrow">{group.label}</legend>
              {group.facts.map((fact) => (
                <label key={fact.id} className="flex min-h-11 cursor-pointer items-start gap-3 py-2 type-body">
                  <Checkbox
                    checked={draft.value.factIds.includes(fact.id)}
                    onChange={(event) => toggle(fact.id, event.target.checked)}
                    top
                  />
                  <span className="min-w-0 break-words">{fact.text}</span>
                </label>
              ))}
            </fieldset>
          ))
        )}
      </fieldset>
      {marks.length > 0 && <CheckFirst lines={marks} />}
    </FormCard>
  );
}

function EducationForm({ open, onDone, onCancel, onDirty }: FormProps & { open: Extract<Open, { section: 'education' }> }) {
  const editing = open.kind === 'edit' ? open : null;
  const { run, busy, saving, reason } = useEdit();
  const draft = useDraft<EducationInput>(editing?.expected ?? { school: '', field: '', degree: '', start: '', end: '' }, saving, onDirty);
  const save = async () => {
    const result = await run((current) => (editing ? editEducation(current, editing.index, editing.expected, draft.value) : addEducation(current, draft.value)));
    if (result?.kind !== 'ok') return;
    draft.clean();
    onDone(editing ? p.saved.education : p.added.education);
  };
  const field = (key: keyof EducationInput, label: string, help?: string, className?: string) => (
    <TextField label={label} value={draft.value[key]} onChange={(value) => draft.set({ [key]: value } as Partial<EducationInput>)} help={help} className={className} />
  );
  return (
    <FormCard title={editing ? p.editEducation : p.addEducation} dirty={draft.dirty} busy={busy} reason={reason} onSave={() => void save()} onCancel={onCancel}>
      <div className="grid gap-4 sm:grid-cols-2">
        {field('school', p.school, undefined, 'sm:col-span-2')}
        {field('degree', p.degree, p.degreeHelp)}
        {field('field', p.field, p.fieldHelp)}
        {field('start', p.start, p.startHelp)}
        {field('end', p.end, p.endHelp)}
      </div>
    </FormCard>
  );
}

function AwardForm({ open, onDone, onCancel, onDirty }: FormProps & { open: Extract<Open, { section: 'awards' }> }) {
  const editing = open.kind === 'edit' ? open : null;
  const { run, busy, saving, reason } = useEdit();
  const draft = useDraft<AwardInput>(editing?.expected ?? { text: '', year: '' }, saving, onDirty);
  const save = async () => {
    const result = await run((current) => (editing ? editAward(current, editing.index, editing.expected, draft.value) : addAward(current, draft.value)));
    if (result?.kind !== 'ok') return;
    draft.clean();
    onDone(editing ? p.saved.awards : p.added.awards);
  };
  return (
    <FormCard title={editing ? p.editAward : p.addAward} dirty={draft.dirty} busy={busy} reason={reason} onSave={() => void save()} onCancel={onCancel}>
      <div className="grid gap-4 sm:grid-cols-[minmax(0,3fr)_minmax(0,1fr)]">
        <TextField label={p.award} value={draft.value.text} onChange={(text) => draft.set({ text })} />
        <TextField label={p.year} inputMode="numeric" value={draft.value.year} onChange={(year) => draft.set({ year })} help={p.yearHelp} />
      </div>
    </FormCard>
  );
}

function SampleForm({ open, onDone, onCancel, onDirty }: FormProps & { open: Extract<Open, { section: 'samples' }> }) {
  const editing = open.kind === 'edit' ? open : null;
  const { run, busy, saving, reason } = useEdit();
  const draft = useDraft({ text: editing?.expected ?? '' }, saving, onDirty);
  const save = async () => {
    const result = await run((current) => (editing ? editSample(current, editing.index, editing.expected, draft.value.text) : addSample(current, draft.value.text)));
    if (result?.kind !== 'ok') return;
    draft.clean();
    onDone(editing ? p.saved.samples : p.added.samples);
  };
  return (
    <FormCard title={editing ? v.editSample : v.addSample} level="h4" dirty={draft.dirty} busy={busy} reason={reason} onSave={() => void save()} onCancel={onCancel}>
      <TextField label={v.sample} value={draft.value.text} onChange={(text) => draft.set({ text })} help={v.samplesHelp} />
    </FormCard>
  );
}

/** The character limit, saved over the value this form opened on: empty is the default (readLimitField). */
function LimitForm({ open, onDone, onCancel, onDirty }: FormProps & { open: Extract<Open, { section: 'limit' }> }) {
  const { run, busy, saving, reason, refuse } = useEdit();
  // A limit the app would never save (from a file) starts the field empty, so Save puts back the default.
  const draft = useDraft({ text: charLimit({ maxChars: open.expected }).kind === 'set' ? String(open.expected) : '' }, saving, onDirty);
  const save = async () => {
    const typed = readLimitField(draft.value.text);
    if (typed.kind !== 'ok') {
      refuse(typed.kind === 'zero' ? v.limitZero : v.limitNotDigits);
      return;
    }
    const result = await run((current) => setCharLimit(current, open.expected, typed.value));
    if (result?.kind !== 'ok') return;
    draft.clean();
    onDone(v.limitSaved);
  };
  return (
    <FormCard title={v.editLimit} level="h4" dirty={draft.dirty} busy={busy} reason={reason} onSave={() => void save()} onCancel={onCancel}>
      <TextField label={v.limitField} inputMode="numeric" value={draft.value.text} onChange={(text) => draft.set({ text })} help={v.limitFieldHelp} className="max-w-64" />
    </FormCard>
  );
}

/**
 * The words to avoid: plain pills, each removed with one click of its X (a word is typed again in a moment, as a
 * skill's other name is), and one field to add the next. The field's typed words are guarded like a form's.
 */
function AvoidWords({ bank, headingId, said, saidId, onNotice }: { bank: FactBank; headingId: string; said: ReactNode; saidId: string; onNotice: (text: string) => void }) {
  const id = useId();
  const { run, busy, reason } = useEdit();
  const [word, setWord] = useState('');
  useLeaveGuard(word.trim() !== '');
  // After an add the Add button is disabled, and after a removal its X is gone: the focus goes to the field, where the
  // next word is typed, as a skill's other names do. What was said stands right above it.
  const say = (text: string, change?: () => void) => {
    flushSync(() => {
      change?.();
      onNotice(text);
    });
    focusAndShow(document.getElementById(`${id}-add`)?.querySelector('input'), document.getElementById(saidId));
  };
  const add = async () => {
    const result = await run((current) => addAvoid(current, word));
    if (result?.kind !== 'ok') return;
    say(v.avoidAdded(oneLine(word)), () => setWord(afterSending(word)));
  };
  const remove = async (index: number, held: string) => {
    const result = await run((current) => removeAvoid(current, index, held));
    if (result?.kind !== 'ok') return;
    say(v.avoidRemoved(held));
  };
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-3">
      <header className="px-2">
        <h3 id={headingId} tabIndex={-1} className="type-card-title">
          {v.avoid}
        </h3>
        <p className="mt-1 max-w-[68ch] text-ink-2 type-body">{v.avoidHelp}</p>
      </header>
      <Card className="flex flex-col gap-4">
        {bank.voice.avoid.length === 0 ? (
          <p className="text-ink-2 type-body">{v.noAvoid}</p>
        ) : (
          <ul className="flex flex-wrap gap-2">
            {bank.voice.avoid.map((held, index) => (
              <li key={`${index}-${held}`} className="inline-flex min-h-9 max-w-full items-center gap-1 rounded-pill bg-card-nested pl-3">
                <span className="min-w-0 break-words type-small">{held.trim() ? held : v.emptyWord}</span>
                <IconButton icon={X} label={v.removeAvoid(held)} data-one-of={bank.voice.avoid.length} disabled={busy} onClick={() => void remove(index, held)} />
              </li>
            ))}
          </ul>
        )}
        {/* The help sits under the row, so the Add button lines up with the field, not with the help. */}
        <div className="flex flex-col gap-1.5">
          {said}
          {/* A form, so Enter in the field adds, as a chip field's does. The submit is the one path for Enter and
              the click alike; a disabled Add button stops Enter too. */}
          <form
            id={`${id}-add`}
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              if (word.trim()) void add();
            }}
            className="flex flex-wrap items-end gap-2"
          >
            <TextField label={v.avoidField} value={word} onChange={setWord} aria-describedby={`${id}-help`} className="min-w-0 flex-1 basis-48" />
            <Button type="submit" icon={Plus} disabled={busy || !word.trim()}>
              {v.addAvoid}
            </Button>
          </form>
          <p id={`${id}-help`} className="max-w-[68ch] text-ink-2 type-small">
            {v.avoidFieldHelp}
          </p>
        </div>
        {reason}
      </Card>
    </section>
  );
}

/** The part a line is about: a section with a form, or the words to avoid, which have only a field. */
type Part = Section | 'avoid';

/** The CV parts tab: five sections, one form open at a time, and in each part a status line for what was saved or deleted there. */
export function PartsPanel({ bank }: { bank: FactBank }) {
  const base = useId();
  const lineId = (part: Part) => `${base}-${part}-said`;
  const heading = (section: Section | 'voice' | 'avoid') => `${base}-${section}`;
  // A delete or a move refused is said in the part it was pressed in, with the part kept beside the words: another
  // part's next try never carries an old line over to it. The control that was pressed may still hold the focus.
  const trying = useRef<{ part: Part; pressed: Element | null }>({ part: 'headlines', pressed: null });
  const [refused, setRefused] = useState<(HeldProblem & { part: Part }) | null>(null);
  const { run, busy, reason } = useEdit({
    problem: refused,
    start: () => {},
    refuse: (text) => {
      const { part } = trying.current;
      setRefused((current) => ({ part, text, attempt: (current?.attempt ?? 0) + 1 }));
    },
    clear: () => setRefused(null),
    end: () => {},
  });
  const reasonBox = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (refused) showBoth(trying.current.pressed, reasonBox.current);
  }, [refused]);
  const [open, setOpen] = useState<Open | null>(null);
  // Each opening of a form has its number, so a form opened anew starts anew, and a save that lands after its own form was
  // replaced (a switch asks about the words, and can't stop the save) closes no other one.
  const [opening, setOpening] = useState(0);
  const shownOpening = useRef(opening);
  shownOpening.current = opening;
  const [notice, setNotice] = useState<{ part: Part; text: string } | null>(null);
  // Whether the open form holds words not yet saved: opening another asks first.
  const formDirty = useRef(false);
  const onDirty = useCallback((dirty: boolean) => {
    formDirty.current = dirty;
  }, []);
  const switchTo = async (next: Open) => {
    if (formDirty.current && !(await askLeave(w.leave))) return;
    formDirty.current = false;
    setNotice(null);
    setOpen(next);
    setOpening((count) => count + 1);
  };
  // Each part's own line, right under its heading, where the focus goes: on one line for the whole tab it would stand
  // screens away. Always present, so it is read out when the words arrive.
  const said = (part: Part) => (
    <>
      {/* In line with the part's heading. The words to avoid have theirs inside the card, in line with its field. */}
      <p id={lineId(part)} role="status" tabIndex={-1} className={cx('break-words type-small outline-none empty:hidden', part !== 'avoid' && 'px-2', SAID_ROOM)}>
        {notice?.part === part && notice.text}
      </p>
      {refused?.part === part && (
        <div ref={reasonBox} className={cx('px-2', SAID_ROOM)}>
          {reason}
        </div>
      )}
    </>
  );
  // A closed form gives the focus to its section's heading, never to the page.
  const close = (section: Section, words?: string) => {
    const line = words ? { part: section, text: words } : null;
    // `opening` is the one this was drawn with. With another form open by now, only the words are said.
    if (opening !== shownOpening.current) return setNotice(line);
    formDirty.current = false;
    flushSync(() => {
      setOpen(null);
      setNotice(line);
    });
    focusAndShow(document.getElementById(heading(section)), document.getElementById(lineId(section)));
  };
  const formProps = (section: Section): FormProps => ({ onDone: (words) => close(section, words), onCancel: () => close(section), onDirty });
  // A delete or a move shifts the places an open edit form on that list names: close it first, asking if it holds words.
  const clearPlaces = async (section: Section): Promise<boolean> => {
    // beforeRowChange reads `open` before it asks; after the ask only setters run.
    const step = await beforeRowChange(open, section, formDirty.current, () => askLeave(w.leave));
    if (step === 'stay') return false;
    if (step === 'close-and-go') {
      formDirty.current = false;
      setOpen(null);
    }
    return true;
  };
  // A deleted row is gone, so the focus goes to the line that says so.
  const remove = async (what: string, section: ListSection, change: (current: FactBank) => EditResult, origin: Element) => {
    if (!(await clearPlaces(section))) return;
    const words = strings.confirm.removePart;
    if (!(await askConfirm({ title: words.title, body: p.removeConfirm(what), confirm: words.verb, tone: 'destructive', origin }))) return;
    trying.current = { part: section, pressed: origin };
    const result = await run(change);
    if (result?.kind !== 'ok') return;
    // Drawn before it is focused: an empty line is hidden, and can't take the focus.
    flushSync(() => setNotice({ part: section, text: p.removed[section] }));
    const line = document.getElementById(lineId(section));
    // Rows of the same words (one school twice) are told apart by their place alone, so the button that was pressed can
    // still stand there, for the next one.
    focusAndShow(line, line, origin);
  };
  // A moved headline keeps the focus on the arrow that was pressed, as a moved fact does (EditableEntries): the move
  // disables the arrows while it is saved, so it only asks here, and the effect gives the focus once they work again.
  const arrowId = (index: number, way: 'up' | 'down') => `${base}-headline-${index}-${way}`;
  const [moved, setMoved] = useState<{ index: number; text: string; way: 'up' | 'down' } | null>(null);
  const move = async (index: number, text: string, way: 'up' | 'down', origin: Element) => {
    if (!(await clearPlaces('headlines'))) return;
    trying.current = { part: 'headlines', pressed: origin };
    const result = await run((current) => moveHeadline(current, index, text, way));
    if (result?.kind !== 'ok') return;
    setNotice(null);
    setMoved({ index: way === 'up' ? index - 1 : index + 1, text, way });
  };
  // No list of deps, as for the facts: with nothing asked it returns at once.
  useEffect(() => {
    if (!moved || busy) return;
    // Used once: a later render never moves the focus.
    setMoved(null);
    // The focus stays wherever the user put it while the move was saved.
    if (!focusLost(document.activeElement, document.body)) return;
    // A headline has no id, so its words are checked at its new place: another tab's change may have been read in since,
    // and an arrow there would move a different headline. The section's heading takes the focus then.
    const arrow = bank.headlines[moved.index] === moved.text ? arrowAfterMove(moved.index, bank.headlines.length, moved.way) : null;
    const target = (arrow ? document.getElementById(arrowId(moved.index, arrow)) : null) ?? document.getElementById(heading('headlines'));
    target?.focus();
  });
  const editing = (section: Section, index: number) => open?.section === section && open.kind === 'edit' && 'index' in open && open.index === index;

  const sectionHead = (section: Section | 'voice', title: string, help?: string) => (
    <header className="px-2">
      <h2 id={heading(section)} tabIndex={-1} className="type-card-title">
        {title}
      </h2>
      {help && <p className="mt-1 max-w-[68ch] text-ink-2 type-body">{help}</p>}
    </header>
  );
  const addButton = (section: ListSection, label: string) =>
    open?.section === section && open.kind === 'new' ? null : (
      <div>
        <Button icon={Plus} onClick={() => switchTo({ section, kind: 'new' })}>
          {label}
        </Button>
      </div>
    );
  const partHead = (section: Section, title: string, help: string) => (
    <header className="px-2">
      <h3 id={heading(section)} tabIndex={-1} className="type-card-title">
        {title}
      </h3>
      <p className="mt-1 max-w-[68ch] text-ink-2 type-body">{help}</p>
    </header>
  );
  const limit = charLimit(bank.voice);
  const empty = (text: string) => <p className="px-2 text-ink-2 type-body">{text}</p>;

  return (
    <div className="flex flex-col gap-gutter">
      <p className="max-w-[68ch] text-ink-2 type-body">{p.intro}</p>

      <section aria-labelledby={heading('headlines')} className="flex flex-col gap-3">
        {sectionHead('headlines', p.headlines, p.headlinesHelp)}
        {said('headlines')}
        {bank.headlines.length === 0 && empty(p.noHeadlines)}
        <ol className="flex flex-col gap-2">
          {bank.headlines.map((text, index) => (
            <li key={`${index}-${text}`}>
              {open?.section === 'headlines' && editing('headlines', index) ? (
                <HeadlineForm key={opening} open={open} {...formProps('headlines')} />
              ) : (
                <Card as="article" className="flex flex-wrap items-center justify-between gap-2">
                  <span className="min-w-0 break-words type-body-strong">{text}</span>
                  <div className="flex flex-wrap gap-1">
                    <IconButton icon={Pencil} label={p.editLabel(text)} onClick={() => switchTo({ section: 'headlines', kind: 'edit', index, expected: text })} />
                    <IconButton id={arrowId(index, 'up')} icon={ArrowUp} label={p.moveUp(text)} disabled={busy || index === 0} onClick={(event) => void move(index, text, 'up', event.currentTarget)} />
                    <IconButton id={arrowId(index, 'down')} icon={ArrowDown} label={p.moveDown(text)} disabled={busy || index === bank.headlines.length - 1} onClick={(event) => void move(index, text, 'down', event.currentTarget)} />
                    <IconButton icon={X} label={p.removeLabel(text)} disabled={busy} onClick={(event) => void remove(text, 'headlines', (current) => removeHeadline(current, index, text), event.currentTarget)} />
                  </div>
                </Card>
              )}
            </li>
          ))}
        </ol>
        {open?.section === 'headlines' && open.kind === 'new' && <HeadlineForm key={opening} open={open} {...formProps('headlines')} />}
        {addButton('headlines', p.addHeadline)}
      </section>

      <section aria-labelledby={heading('summaries')} className="flex flex-col gap-3">
        {sectionHead('summaries', p.summaries, p.summariesHelp)}
        {said('summaries')}
        {bank.summaries.length === 0 && empty(p.noSummaries)}
        <ul className="flex flex-col gap-3">
          {bank.summaries.map((summary) => {
            const facts = summary.factIds.map((id) => bank.facts.find((fact) => fact.id === id)).filter((fact) => fact !== undefined);
            const marks = summaryMarks(summaryProblems(bank, summary));
            return (
              <li key={summary.id}>
                {open?.section === 'summaries' && open.kind === 'edit' && open.summary.id === summary.id ? (
                  <SummaryForm key={opening} bank={bank} open={open} {...formProps('summaries')} />
                ) : (
                  <Card as="article" className="flex flex-col gap-3">
                    <p id={`${base}-summary-${summary.id}`} className="max-w-[68ch] break-words type-body">
                      {summary.text}
                    </p>
                    <p className="text-ink-2 type-readout tabular">{p.linked(facts.length)}</p>
                    {facts.length > 0 && (
                      <ul className="flex list-disc flex-col gap-1 pl-5 text-ink-2 type-small">
                        {facts.map((fact) => (
                          <li key={fact.id} className="break-words">
                            {fact.text}
                          </li>
                        ))}
                      </ul>
                    )}
                    {marks.length > 0 && <CheckFirst lines={marks} />}
                    <div className="flex flex-wrap gap-2">
                      {/* Each summary's buttons are told apart by its words. */}
                      <Button icon={Pencil} aria-describedby={`${base}-summary-${summary.id}`} onClick={() => switchTo({ section: 'summaries', kind: 'edit', summary })}>
                        {w.edit}
                      </Button>
                      <Button icon={Trash2} variant="destructive" aria-describedby={`${base}-summary-${summary.id}`} disabled={busy} onClick={(event) => void remove(p.thisSummary, 'summaries', (current) => removeSummary(current, summary.id), event.currentTarget)}>
                        {w.remove}
                      </Button>
                    </div>
                  </Card>
                )}
              </li>
            );
          })}
        </ul>
        {open?.section === 'summaries' && open.kind === 'new' && <SummaryForm key={opening} bank={bank} open={open} {...formProps('summaries')} />}
        {addButton('summaries', p.addSummary)}
      </section>

      <section aria-labelledby={heading('education')} className="flex flex-col gap-3">
        {sectionHead('education', p.education)}
        {said('education')}
        {bank.education.length === 0 && empty(p.noEducation)}
        <ul className="flex flex-col gap-2">
          {bank.education.map((row, index) => {
            const name = p.educationName(row);
            const shown = educationInput(row);
            return (
              <li key={`${index}-${row.school}`}>
                {open?.section === 'education' && editing('education', index) ? (
                  <EducationForm key={opening} open={open} {...formProps('education')} />
                ) : (
                  <Card as="article" className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex min-w-0 flex-col gap-1">
                      <span className="break-words type-body-strong">{name}</span>
                      {name !== row.school && <span className="break-words type-body">{row.school}</span>}
                      {(row.start || row.end) && <span className="text-ink-2 type-readout tabular">{p.dates(row.start, row.end)}</span>}
                    </div>
                    <div className="flex flex-wrap gap-1">
                      <IconButton icon={Pencil} label={p.editLabel(row.school)} onClick={() => switchTo({ section: 'education', kind: 'edit', index, expected: shown })} />
                      <IconButton icon={X} label={p.removeLabel(row.school)} disabled={busy} onClick={(event) => void remove(row.school, 'education', (current) => removeEducation(current, index, shown), event.currentTarget)} />
                    </div>
                  </Card>
                )}
              </li>
            );
          })}
        </ul>
        {open?.section === 'education' && open.kind === 'new' && <EducationForm key={opening} open={open} {...formProps('education')} />}
        {addButton('education', p.addEducation)}
      </section>

      <section aria-labelledby={heading('awards')} className="flex flex-col gap-3">
        {sectionHead('awards', p.awards)}
        {said('awards')}
        {bank.awards.length === 0 && empty(p.noAwards)}
        <ul className="flex flex-col gap-2">
          {bank.awards.map((row, index) => {
            const shown = awardInput(row);
            return (
              <li key={`${index}-${row.text}`}>
                {open?.section === 'awards' && editing('awards', index) ? (
                  <AwardForm key={opening} open={open} {...formProps('awards')} />
                ) : (
                  <Card as="article" className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex min-w-0 flex-col gap-1">
                      <span className="break-words type-body-strong">{row.text}</span>
                      {row.year && <span className="text-ink-2 type-readout tabular">{row.year}</span>}
                    </div>
                    <div className="flex flex-wrap gap-1">
                      <IconButton icon={Pencil} label={p.editLabel(row.text)} onClick={() => switchTo({ section: 'awards', kind: 'edit', index, expected: shown })} />
                      <IconButton icon={X} label={p.removeLabel(row.text)} disabled={busy} onClick={(event) => void remove(row.text, 'awards', (current) => removeAward(current, index, shown), event.currentTarget)} />
                    </div>
                  </Card>
                )}
              </li>
            );
          })}
        </ul>
        {open?.section === 'awards' && open.kind === 'new' && <AwardForm key={opening} open={open} {...formProps('awards')} />}
        {addButton('awards', p.addAward)}
      </section>

      <section aria-labelledby={heading('voice')} className="flex flex-col gap-gutter">
        {sectionHead('voice', v.title, v.help)}

        <AvoidWords
          bank={bank}
          headingId={heading('avoid')}
          said={said('avoid')}
          saidId={lineId('avoid')}
          onNotice={(text) => setNotice({ part: 'avoid', text })}
        />

        <section aria-labelledby={heading('limit')} className="flex flex-col gap-3">
          {partHead('limit', v.limit, v.limitHelp)}
          {said('limit')}
          {open?.section === 'limit' ? (
            <LimitForm key={opening} open={open} {...formProps('limit')} />
          ) : (
            <Card className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex min-w-0 flex-col gap-1">
                <span className="type-body-strong tabular">{v.limitIs(limit.chars, limit.kind !== 'set')}</span>
                {limit.kind === 'unusable' && <span className="break-words text-ink-2 type-small">{v.limitUnusable(bank.voice.maxChars)}</span>}
              </div>
              <Button icon={Pencil} onClick={() => switchTo({ section: 'limit', kind: 'edit', expected: bank.voice.maxChars })}>
                {v.changeLimit}
              </Button>
            </Card>
          )}
        </section>

        <section aria-labelledby={heading('samples')} className="flex flex-col gap-3">
          {partHead('samples', v.samples, v.samplesHelp)}
          {said('samples')}
          {bank.voice.samples.length === 0 && empty(v.noSamples)}
          <ol className="flex flex-col gap-2">
            {bank.voice.samples.map((text, index) => (
              <li key={`${index}-${text}`}>
                {open?.section === 'samples' && editing('samples', index) ? (
                  <SampleForm key={opening} open={open} {...formProps('samples')} />
                ) : (
                  <Card as="article" className="flex flex-wrap items-center justify-between gap-2">
                    <span className="min-w-0 break-words type-body">{text}</span>
                    <div className="flex flex-wrap gap-1">
                      <IconButton icon={Pencil} label={v.editSampleLabel(text)} onClick={() => switchTo({ section: 'samples', kind: 'edit', index, expected: text })} />
                      <IconButton icon={X} label={v.removeSampleLabel(text)} disabled={busy} onClick={(event) => void remove(v.theSample(text), 'samples', (current) => removeSample(current, index, text), event.currentTarget)} />
                    </div>
                  </Card>
                )}
              </li>
            ))}
          </ol>
          {open?.section === 'samples' && open.kind === 'new' && <SampleForm key={opening} open={open} {...formProps('samples')} />}
          {bank.voice.samples.length >= MAX_SAMPLES ? <p className="px-2 text-ink-2 type-body">{v.samplesFull(bank.voice.samples.length)}</p> : addButton('samples', v.addSample)}
        </section>
      </section>
    </div>
  );
}
