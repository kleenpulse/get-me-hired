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
import { INPUT, TextField } from '@/components/fields';
import { Button, Card, cx, IconButton, IconTile } from '@/components/ui';
import { Checkbox } from '@/components/Checkbox';
import type { Bank as FactBank, Education, Summary } from '@/core/bank';
import {
  addAward,
  addEducation,
  addHeadline,
  addSummary,
  editAward,
  editEducation,
  editHeadline,
  editSummary,
  moveHeadline,
  removeAward,
  removeEducation,
  removeHeadline,
  removeSummary,
  summaryProblems,
  type AwardInput,
  type EditResult,
  type EducationInput,
} from '@/core/bank-edit';
import { beforeRowChange, linkableFacts, startingLinks, summaryMarks } from '../bank-screen';
import { askConfirm, askLeave } from '../confirm';
import { strings } from '../strings';
import { useEdit, useLeaveGuard } from './BankEdit';

const w = strings.bank.edit;
const p = strings.bank.parts;

type Section = 'headlines' | 'summaries' | 'education' | 'awards';

/** The one form open on the panel: a new row, or a row as it was shown when its form opened. */
type Open =
  | { [S in Section]: { section: S; kind: 'new' } }[Section]
  | { section: 'headlines'; kind: 'edit'; index: number; expected: string }
  | { section: 'summaries'; kind: 'edit'; summary: Summary }
  | { section: 'education'; kind: 'edit'; index: number; expected: EducationInput }
  | { section: 'awards'; kind: 'edit'; index: number; expected: AwardInput };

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

/** A form's frame: its title takes the focus when it opens, Cancel asks before dropping typed words. */
function FormCard({ title, dirty, busy, reason, onSave, onCancel, children }: { title: string; dirty: boolean; busy: boolean; reason: ReactNode; onSave: () => void; onCancel: () => void; children: ReactNode }) {
  const id = useId();
  useLeaveGuard(dirty);
  useEffect(() => document.getElementById(`${id}-title`)?.focus(), [id]);
  return (
    <Card as="section" aria-labelledby={`${id}-title`} className="flex flex-col gap-4">
      <h3 id={`${id}-title`} tabIndex={-1} className="type-card-title">
        {title}
      </h3>
      {children}
      {reason}
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" disabled={busy} onClick={onSave}>
          {w.save}
        </Button>
        <Button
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
    </Card>
  );
}

/** A form's values, with whether the user has typed since it opened, told to the panel for its switch guard. */
function useDraft<T extends object>(start: T, onDirty: (dirty: boolean) => void) {
  const [value, setValue] = useState(start);
  const [dirty, setDirty] = useState(false);
  useEffect(() => onDirty(dirty), [dirty, onDirty]);
  const set = (change: Partial<T>) => {
    setValue((current) => ({ ...current, ...change }));
    setDirty(true);
  };
  return { value, set, dirty, clean: () => setDirty(false) };
}

interface FormProps {
  onDone: (said: string) => void;
  onCancel: () => void;
  onDirty: (dirty: boolean) => void;
}

function HeadlineForm({ open, onDone, onCancel, onDirty }: FormProps & { open: Extract<Open, { section: 'headlines' }> }) {
  const editing = open.kind === 'edit' ? open : null;
  const { run, busy, reason } = useEdit();
  const draft = useDraft({ text: editing?.expected ?? '' }, onDirty);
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
  const { run, busy, reason } = useEdit();
  // A fact marked not for CVs since it was linked can't stay linked: the form starts without it, and says so.
  const [start] = useState(() => startingLinks(bank, editing?.factIds ?? []));
  const draft = useDraft({ text: editing?.text ?? '', factIds: start.kept }, onDirty);
  const groups = linkableFacts(bank);
  // The marks as the summary would be saved now, so a number with no fact behind it shows before Save.
  const marks = draft.value.text.trim() ? summaryMarks(summaryProblems(bank, draft.value)) : [];
  const toggle = (factId: string, on: boolean) => draft.set({ factIds: on ? [...draft.value.factIds, factId] : draft.value.factIds.filter((known) => known !== factId) });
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
  const { run, busy, reason } = useEdit();
  const draft = useDraft<EducationInput>(editing?.expected ?? { school: '', field: '', degree: '', start: '', end: '' }, onDirty);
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
  const { run, busy, reason } = useEdit();
  const draft = useDraft<AwardInput>(editing?.expected ?? { text: '', year: '' }, onDirty);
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

/** The CV parts tab: four sections, one form open at a time, a status line for what was saved or deleted. */
export function PartsPanel({ bank }: { bank: FactBank }) {
  const base = useId();
  const statusId = `${base}-status`;
  const heading = (section: Section) => `${base}-${section}`;
  const { run, busy, reason } = useEdit();
  const [open, setOpen] = useState<Open | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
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
  };
  // A closed form gives the focus to its section's heading, never to the page.
  const close = (section: Section, said?: string) => {
    formDirty.current = false;
    setOpen(null);
    setNotice(said ?? null);
    requestAnimationFrame(() => document.getElementById(heading(section))?.focus());
  };
  const formProps = (section: Section): FormProps => ({ onDone: (said) => close(section, said), onCancel: () => close(section), onDirty });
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
  const remove = async (what: string, section: Section, change: (current: FactBank) => EditResult, origin: Element) => {
    if (!(await clearPlaces(section))) return;
    const words = strings.confirm.removePart;
    if (!(await askConfirm({ title: words.title, body: p.removeConfirm(what), confirm: words.verb, tone: 'destructive', origin }))) return;
    const result = await run(change);
    if (result?.kind !== 'ok') return;
    setNotice(p.removed[section]);
    requestAnimationFrame(() => document.getElementById(statusId)?.focus());
  };
  const move = async (index: number, text: string, way: 'up' | 'down') => {
    if (!(await clearPlaces('headlines'))) return;
    const result = await run((current) => moveHeadline(current, index, text, way));
    if (result?.kind !== 'ok') return;
    setNotice(null);
    // The row is drawn again in its new place: the focus follows it.
    const to = way === 'up' ? index - 1 : index + 1;
    requestAnimationFrame(() => document.getElementById(`${base}-headline-${to}`)?.focus());
  };
  const editing = (section: Section, index: number) => open?.section === section && open.kind === 'edit' && 'index' in open && open.index === index;

  const sectionHead = (section: Section, title: string, help?: string) => (
    <header className="px-2">
      <h2 id={heading(section)} tabIndex={-1} className="type-card-title">
        {title}
      </h2>
      {help && <p className="mt-1 max-w-[68ch] text-ink-2 type-body">{help}</p>}
    </header>
  );
  const addButton = (section: Section, label: string) =>
    open?.section === section && open.kind === 'new' ? null : (
      <div>
        <Button icon={Plus} onClick={() => switchTo({ section, kind: 'new' })}>
          {label}
        </Button>
      </div>
    );
  const empty = (text: string) => <p className="px-2 text-ink-2 type-body">{text}</p>;

  return (
    <div className="flex flex-col gap-gutter">
      <p className="max-w-[68ch] text-ink-2 type-body">{p.intro}</p>
      <p id={statusId} role="status" tabIndex={-1} className="type-small outline-none empty:hidden">
        {notice}
      </p>
      {reason}

      <section aria-labelledby={heading('headlines')} className="flex flex-col gap-3">
        {sectionHead('headlines', p.headlines, p.headlinesHelp)}
        {bank.headlines.length === 0 && empty(p.noHeadlines)}
        <ol className="flex flex-col gap-2">
          {bank.headlines.map((text, index) => (
            <li key={`${index}-${text}`}>
              {open?.section === 'headlines' && editing('headlines', index) ? (
                <HeadlineForm open={open} {...formProps('headlines')} />
              ) : (
                <Card as="article" className="flex flex-wrap items-center justify-between gap-2">
                  <span className="min-w-0 break-words type-body-strong">{text}</span>
                  <div className="flex flex-wrap gap-1">
                    <IconButton id={`${base}-headline-${index}`} icon={Pencil} label={p.editLabel(text)} onClick={() => switchTo({ section: 'headlines', kind: 'edit', index, expected: text })} />
                    <IconButton icon={ArrowUp} label={p.moveUp(text)} disabled={busy || index === 0} onClick={() => void move(index, text, 'up')} />
                    <IconButton icon={ArrowDown} label={p.moveDown(text)} disabled={busy || index === bank.headlines.length - 1} onClick={() => void move(index, text, 'down')} />
                    <IconButton icon={X} label={p.removeLabel(text)} disabled={busy} onClick={(event) => void remove(text, 'headlines', (current) => removeHeadline(current, index, text), event.currentTarget)} />
                  </div>
                </Card>
              )}
            </li>
          ))}
        </ol>
        {open?.section === 'headlines' && open.kind === 'new' && <HeadlineForm open={open} {...formProps('headlines')} />}
        {addButton('headlines', p.addHeadline)}
      </section>

      <section aria-labelledby={heading('summaries')} className="flex flex-col gap-3">
        {sectionHead('summaries', p.summaries, p.summariesHelp)}
        {bank.summaries.length === 0 && empty(p.noSummaries)}
        <ul className="flex flex-col gap-3">
          {bank.summaries.map((summary) => {
            const facts = summary.factIds.map((id) => bank.facts.find((fact) => fact.id === id)).filter((fact) => fact !== undefined);
            const marks = summaryMarks(summaryProblems(bank, summary));
            return (
              <li key={summary.id}>
                {open?.section === 'summaries' && open.kind === 'edit' && open.summary.id === summary.id ? (
                  <SummaryForm bank={bank} open={open} {...formProps('summaries')} />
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
        {open?.section === 'summaries' && open.kind === 'new' && <SummaryForm bank={bank} open={open} {...formProps('summaries')} />}
        {addButton('summaries', p.addSummary)}
      </section>

      <section aria-labelledby={heading('education')} className="flex flex-col gap-3">
        {sectionHead('education', p.education)}
        {bank.education.length === 0 && empty(p.noEducation)}
        <ul className="flex flex-col gap-2">
          {bank.education.map((row, index) => {
            const name = p.educationName(row);
            const shown = educationInput(row);
            return (
              <li key={`${index}-${row.school}`}>
                {open?.section === 'education' && editing('education', index) ? (
                  <EducationForm open={open} {...formProps('education')} />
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
        {open?.section === 'education' && open.kind === 'new' && <EducationForm open={open} {...formProps('education')} />}
        {addButton('education', p.addEducation)}
      </section>

      <section aria-labelledby={heading('awards')} className="flex flex-col gap-3">
        {sectionHead('awards', p.awards)}
        {bank.awards.length === 0 && empty(p.noAwards)}
        <ul className="flex flex-col gap-2">
          {bank.awards.map((row, index) => {
            const shown = awardInput(row);
            return (
              <li key={`${index}-${row.text}`}>
                {open?.section === 'awards' && editing('awards', index) ? (
                  <AwardForm open={open} {...formProps('awards')} />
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
        {open?.section === 'awards' && open.kind === 'new' && <AwardForm open={open} {...formProps('awards')} />}
        {addButton('awards', p.addAward)}
      </section>
    </div>
  );
}
