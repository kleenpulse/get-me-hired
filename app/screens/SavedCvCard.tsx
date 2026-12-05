// The Saved CV card of an open application (FR-14.1, FRD D24): the CV version
// the application's record holds, and the one button that saves the proposal.
//
// What it shows and offers is worked out in cv-save.ts (savedCvState), the one
// reader of the record's version. Nothing here says a saved CV is sound: it is
// read against the fact bank every time it is shown, a count above zero asks
// for a check, and zero says nothing.
//
// A save is over the copy of the record on screen (its writtenAt), and what is
// saved is worked out again in the step that saves, from the newest record
// and bank. A Replace asks first, and an answer given for one copy of the
// record never writes over another: a record that moved is asked about again.
//
// Edit mode (E2b1 and E2b2, FR-14.4, FR-14.5, FR-14.11, FR-16.3, FR-16.5):
// lines, roles, projects, the headline, the summary, sections and skills. Each
// change is made by editToSave in the step that saves, from the newest record
// and bank, and saved at once as an 'edit'; Undo (an 'undo', only while the
// record is still at the edit's own write: undoToSave) shows in the card for 10
// seconds. One change at a time; no button is ever disabled; Replace is offered
// only outside edit mode.

import { Check, Pencil, TriangleAlert } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { CvEditLists, cvEditSlots, CvSectionsBlock, editIds, type FocusAfter } from '@/components/CvEditor';
import { CvSections } from '@/components/CvSections';
import { UndoToast } from '@/components/UndoToast';
import { StrengthMark } from '@/components/StrengthMark';
import { Banner, Button, Card, Reason } from '@/components/ui';
import { askConfirm, askThenAct } from '../confirm';
import { doneSentence, editSentence, editToSave, entryKey, offers, outcomeOfSave, readOf, undoToSave, type CvEdit, type UndoTicket } from '../cv-edit-screen';
import { refusalOf, savedCvState, versionForClick } from '../cv-save';
import { dayOfTime } from '../format';
import { useApp } from '../state';
import type { ApplicationRecord } from '../storage';
import { strings } from '../strings';

const t = strings.applications;
const p = t.proposal;
const s = t.savedCv;
const e = s.edit;

export function SavedCvCard({
  record,
  role,
  onRecord,
  onReload,
}: {
  record: ApplicationRecord;
  role: string;
  onRecord: (record: ApplicationRecord) => void;
  onReload: () => void;
}) {
  const { data, savingOff, actions } = useApp();
  const id = useId();
  const bank = data.bank ?? null;
  const state = useMemo(() => savedCvState(record, bank, role), [record, bank, role]);
  // The newest record and bank, for the step that saves: a confirm can stay open while they change.
  const latest = useRef({ record, bank, role });
  latest.current = { record, bank, role };

  // One save at a time: a second click while the first runs does nothing. The buttons are never disabled for
  // it: a disabled button drops the focus, and the confirm gives the focus back to the button that asked.
  const working = useRef(false);
  const [done, setDone] = useState<{ text: string; count: number } | null>(null);
  const [problem, setProblem] = useState<{ text: string; attempt: number } | null>(null);
  const refuse = (text: string) => {
    setDone(null);
    setProblem((current) => ({ text, attempt: (current?.attempt ?? 0) + 1 }));
  };
  // After a save the button that was pressed is gone, so the card's heading takes the focus.
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (done) title.current?.focus();
  }, [done]);

  /** Saves what the card offers now, over the copy of the record read. True when it was saved. */
  const write = async (offer: 'save' | 'replace'): Promise<boolean> => {
    const now = latest.current;
    const version = versionForClick(offer, now.record, now.bank, now.role, new Date().toISOString());
    if (!version) {
      refuse(s.changed);
      return false;
    }
    const result = await actions.saveCv(now.record.folder, readOf(now.record), version, 'button');
    if (result.outcome === 'saved') {
      onRecord({ ...now.record, cv: version, writtenAt: result.writtenAt });
      // A Replace ends any Undo: it was for the version that is gone.
      setTicket(null);
      setProblem(null);
      const text = offer === 'save' ? (savingOff ? s.savedForNow : s.saved) : savingOff ? s.replacedForNow : s.replaced;
      setDone((current) => ({ text, count: (current?.count ?? 0) + 1 }));
      return true;
    }
    // The record moved since it was read: read it again, so the next click is over the copy that is there.
    if (result.outcome === 'stale') onReload();
    refuse(s[refusalOf(result)]);
    return false;
  };

  const run = async (act: () => Promise<void>) => {
    if (working.current) return;
    working.current = true;
    try {
      await act();
    } finally {
      working.current = false;
    }
  };

  const save = () => run(async () => void (await write('save')));

  const replace = (origin: Element) =>
    run(async () => {
      // The sentence, and the copy of the record it was worked out from.
      const asked = () => {
        const now = latest.current;
        const held = savedCvState(now.record, now.bank, now.role);
        return held.kind === 'ok' && held.offer === 'replace' ? { body: s.replaceBody(dayOfTime(held.view.madeAt)), readAt: now.record.writtenAt } : null;
      };
      const first = asked();
      if (!first) return refuse(s.changed);
      let shownFor = first.readAt;
      const outcome = await askThenAct(
        (body) => askConfirm({ title: s.replaceTitle, body, confirm: s.replaceConfirm, keep: s.replaceKeep, tone: 'destructive', origin }),
        first.body,
        async (shown) => {
          const now = asked();
          if (!now) {
            refuse(s.changed);
            return { kind: 'refused' };
          }
          // Another copy of the record, or another sentence: the yes was for the old one, so ask again.
          if (now.body !== shown || now.readAt !== shownFor) {
            shownFor = now.readAt;
            return { kind: 'changed', body: now.body };
          }
          return (await write('replace')) ? { kind: 'done' } : { kind: 'refused' };
        },
      );
      if (outcome === 'too-often') refuse(strings.confirm.tooOften);
    });

  // --- Edit mode ---
  const [editing, setEditing] = useState(false);
  const [ticket, setTicket] = useState<{ ticket: UndoTicket; text: string; count: number; focusUndo: boolean; returnTo: FocusAfter } | null>(null);
  const [focusAfter, setFocusAfter] = useState<FocusAfter | null>(null);
  const ids = editIds(id);
  const allowed = useMemo(() => {
    const cv = editing && bank ? readOf(record).cv : null;
    return cv && bank ? offers(cv, bank) : null;
  }, [editing, record, bank]);

  // The focus an edit asked for, once the record it saved is drawn: the target, else its fallback.
  useEffect(() => {
    if (!focusAfter) return;
    const target = document.getElementById(focusAfter.id) ?? (focusAfter.fallback ? document.getElementById(focusAfter.fallback) : null);
    target?.focus();
    setFocusAfter(null);
  }, [focusAfter, record]);

  /**
   * Where the focus goes when the Undo row is closed by hand: the part the edit changed, or its section; the
   * Sections block for a section hidden or moved (its own heading may be gone), and the card's title last.
   */
  const returnOf = (edit: CvEdit, now: { bank: typeof bank }): FocusAfter => {
    const title = `${id}-title`;
    switch (edit.edit) {
      case 'hideLine':
      case 'swapLine':
      case 'oneLineOnly':
      case 'moveLine':
        return { id: ids.entry(entryKey(edit.at)), fallback: title };
      case 'takeOff':
      case 'moveProject':
        return { id: ids.section(edit.at.entry === 'role' ? 'experience' : 'projects'), fallback: title };
      case 'putOn':
        return { id: ids.section('experience'), fallback: title };
      case 'showFact':
        return {
          id: ids.section(now.bank?.projects.some((project) => project.id === now.bank?.facts.find((fact) => fact.id === edit.factId)?.parent) ? 'projects' : 'experience'),
          fallback: title,
        };
      case 'setHeadline':
        return { id: ids.section('headline'), fallback: title };
      case 'setSummary':
        return { id: ids.section('summary'), fallback: title };
      case 'showSection':
        // Education and awards draw a sentence, not a heading: the Sections block then.
        return edit.section === 'summary' || edit.section === 'experience' || edit.section === 'projects' || edit.section === 'skills'
          ? { id: ids.section(edit.section), fallback: ids.sections }
          : { id: ids.sections, fallback: title };
      case 'hideSection':
      case 'moveSection':
        return { id: ids.sections, fallback: title };
      case 'showSkill':
      case 'hideSkill':
      case 'moveSkill':
      case 'spellSkill':
        return { id: ids.section('skills'), fallback: title };
    }
  };

  const press = (edit: CvEdit, focus: FocusAfter | 'undo') =>
    void run(async () => {
      const now = latest.current;
      const read = readOf(now.record);
      const made = editToSave(read, now.bank, now.record.brief, edit, new Date().toISOString());
      if (made.kind === 'refused') return refuse(editSentence(made.code, edit.edit));
      const result = await actions.saveCv(now.record.folder, read, made.cv, 'edit');
      if (result.outcome !== 'saved') {
        if (result.outcome === 'stale') onReload();
        return refuse(editSentence(outcomeOfSave(result), edit.edit));
      }
      onRecord({ ...now.record, cv: made.cv, writtenAt: result.writtenAt });
      setProblem(null);
      setDone(null);
      // A newer edit takes the Undo row: the one before can no longer be undone.
      setTicket((current) => ({
        ticket: { folder: now.record.folder, before: made.before, madeAt: result.writtenAt },
        text: doneSentence(edit, made.before, made.cv),
        count: (current?.count ?? 0) + 1,
        focusUndo: focus === 'undo',
        returnTo: returnOf(edit, now),
      }));
      if (focus !== 'undo') setFocusAfter(focus);
    });

  const undo = () =>
    void run(async () => {
      const held = ticket;
      if (!held) return;
      const now = latest.current;
      const toSave = undoToSave(held.ticket, now.record);
      setTicket(null);
      // The row that held the focus is gone, whatever comes of the Undo: the card's title takes it.
      setFocusAfter({ id: `${id}-title` });
      if (!toSave) return refuse(e.undoChanged);
      const result = await actions.saveCv(now.record.folder, toSave.read, toSave.cv, 'undo');
      if (result.outcome !== 'saved') {
        if (result.outcome === 'stale') onReload();
        return refuse(editSentence(outcomeOfSave(result)));
      }
      onRecord({ ...now.record, cv: toSave.cv, writtenAt: result.writtenAt });
      setProblem(null);
      setDone((current) => ({ text: e.undone, count: (current?.count ?? 0) + 1 }));
    });

  const view = state.kind === 'ok' ? state.view : null;
  return (
    <Card as="section" aria-labelledby={`${id}-title`} className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 id={`${id}-title`} ref={title} tabIndex={-1} className="type-card-title">
          {s.title}
        </h2>
        <p className="max-w-[68ch] text-ink-2 type-body">{s.intro}</p>
      </div>
      {state.kind === 'none' && <p className="text-ink-2 type-body">{s.none}</p>}
      {state.kind === 'unreadable' && (
        <Banner tone="warning" icon={TriangleAlert}>
          {s.unreadable}
        </Banner>
      )}
      {state.kind === 'ok' && view && (
        <>
          <div className="flex flex-col gap-2">
            <p className="type-readout tabular">{p.readout(view.counts)}</p>
            {/* FR-14.10: always shown on a saved CV, while the bank holds a fact a CV may use. */}
            {view.changes.masterLines > 0 && (
              <>
                <p className="type-readout tabular">{s.changes(view.changes)}</p>
                <p className="max-w-[68ch] text-ink-2 type-small">{s.master}</p>
              </>
            )}
            <p className="max-w-[68ch] text-ink-2 type-small">{s.made(dayOfTime(view.madeAt))}</p>
            {view.offCv.map(({ section, count }) => (
              <p key={section} className="max-w-[68ch] text-ink-2 type-small">
                {s.offCv(section === 'summary' ? p.summary : p.sections[section], section === 'summary' ? null : s.offCvCounts[section](count))}
              </p>
            ))}
            {view.counts.undecided > 0 && (
              <p className="flex max-w-[68ch] items-start gap-2 type-small">
                <span aria-hidden="true" className="flex">
                  <StrengthMark strength={null} compact />
                </span>
                <span>{p.undecided(view.counts.undecided)}</span>
              </p>
            )}
            {view.counts.cantShow > 0 && <p className="max-w-[68ch] type-small">{s.cantShow(view.counts.cantShow)}</p>}
            {view.counts.gone > 0 && <p className="max-w-[68ch] type-small">{s.gone(view.counts.gone)}</p>}
          </div>
          {view.problems > 0 && (
            <Banner tone="warning" icon={TriangleAlert}>
              {s.problems(view.problems)}
            </Banner>
          )}
          <div className="flex flex-wrap items-center gap-3">
            {editing ? (
              <Button
                icon={Check}
                onClick={() => {
                  setEditing(false);
                  setTicket(null);
                }}
              >
                {e.close}
              </Button>
            ) : (
              <Button icon={Pencil} onClick={() => setEditing(true)}>
                {e.open}
              </Button>
            )}
          </div>
          {editing && ticket && (
            <UndoToast
              key={ticket.count}
              placement="inline"
              focusUndo={ticket.focusUndo}
              message={ticket.text}
              undoLabel={e.undo}
              dismissLabel={e.dismiss}
              onUndo={undo}
              onClose={() => setTicket(null)}
              onDismiss={() => {
                const back = ticket.returnTo;
                setTicket(null);
                setFocusAfter(back);
              }}
            />
          )}
          {editing && allowed && <CvSectionsBlock allowed={allowed} base={id} press={press} />}
          <CvSections cv={view.cv} words={s} edit={editing && allowed ? cvEditSlots(view, allowed, id, press) : undefined} />
          {editing && allowed && <CvEditLists view={view} allowed={allowed} base={id} press={press} />}
          {state.beyond.length > 0 && <p className="max-w-[68ch] type-small">{s.beyond(state.beyond.map((kind) => s.beyondKinds[kind]))}</p>}
          {state.same !== null && <p className="max-w-[68ch] type-small">{state.same ? s.same : s.different}</p>}
        </>
      )}
      {state.kind === 'none' && state.offer === 'save' && (
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="primary" onClick={() => void save()}>
            {s.save}
          </Button>
        </div>
      )}
      {state.kind === 'ok' && state.offer === 'replace' && !editing && (
        <div className="flex flex-wrap items-center gap-3">
          <Button onClick={(event) => void replace(event.currentTarget)}>{s.replace}</Button>
        </div>
      )}
      <div role="status">
        {done && (
          <Banner key={done.count} icon={Check}>
            {done.text}
          </Banner>
        )}
      </div>
      {problem && (
        <Reason key={problem.attempt} alert>
          {problem.text}
        </Reason>
      )}
    </Card>
  );
}
