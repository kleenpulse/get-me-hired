// The Saved CV card of an open application (FR-14.1, FRD D24): the CV version
// the application's record holds, and the three buttons that save one: Save
// (the proposal, over none), Start again from the proposal, and Back to the
// master CV (FR-16.3).
//
// What it shows and offers is worked out in cv-save.ts (savedCvState), the one
// reader of the record's version. Nothing here says a saved CV is sound: it is
// read against the fact bank every time it is shown, a count above zero asks
// for a check, and zero says nothing.
//
// A save is over the copy of the record on screen (its writtenAt), and what is
// saved is worked out again in the step that saves, from the newest record
// and bank (versionForClick, the one maker of a 'button' save). Start again and
// Back to the master CV ask first, and an answer given for one copy of the
// record never writes over another: a record that moved, or a sentence that
// changed, is asked about again. Both are offered in both modes, and both come
// with an Undo for 10 seconds that puts back the version of the read they were
// saved over; the first Save has none (there is nothing to put back). Closing
// that Undo by hand sends the focus to the card's title.
//
// Edit mode (E2b1 and E2b2, FR-14.4, FR-14.5, FR-14.11, FR-16.3, FR-16.5):
// lines, roles, projects, the headline, the summary, sections and skills. Each
// change is made by editToSave in the step that saves, from the newest record
// and bank, and saved at once as an 'edit'; Undo (an 'undo', only while the
// record is still at the edit's own write: undoToSave) shows in the card for 10
// seconds. One change at a time; no button is ever disabled. A newer change,
// an edit or a button's, takes the Undo row.
//
// A change that wrote nothing says why where it was pressed: an edit in its row
// (cv-edit-rows.ts), a button at the card's end right under it, an Undo under the
// card's title, since its own row has gone. Every answer asks first where the user
// is by now (said.ts): a slow save never takes the focus from a note being typed.

import { Check, Pencil, TriangleAlert } from 'lucide-react';
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { CvEditLists, cvEditSlots, CvSectionsBlock, editIds, type FocusAfter } from '@/components/CvEditor';
import { CvSections } from '@/components/CvSections';
import { UndoToast } from '@/components/UndoToast';
import { StrengthMark } from '@/components/StrengthMark';
import { Banner, Button, Card, Reason } from '@/components/ui';
import { askConfirm, askThenAct } from '../confirm';
import { editRows, holdsOf, rowSaying, type EditRow } from '../cv-edit-rows';
import { doneSentence, editSentence, editToSave, entryKey, offers, outcomeOfSave, readOf, undoToSave, type CvEdit, type UndoTicket } from '../cv-edit-screen';
import { differencesFor, refusalOf, savedCvState, versionForClick, type ButtonOffer } from '../cv-save';
import { dayOfTime } from '../format';
import { useKeptFocus } from '../kept-focus';
import { focusAndShow, SAID_ROOM, showBoth } from '../said';
import { useApp } from '../state';
import type { ApplicationRecord } from '../storage';
import { strings } from '../strings';

const t = strings.applications;
const p = t.proposal;
const s = t.savedCv;
const e = s.edit;

/** Where a refusal belongs: the row an edit was pressed in, the title, or the button at the card's end. */
type PressedAt = { row: EditRow } | 'title' | { button: Element };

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
  const [problem, setProblem] = useState<{ text: string; attempt: number; at: PressedAt; stale: boolean; reads: number } | null>(null);
  const attempts = useRef(0);
  /** `stale`: the record moved since it was read. It is read again, so the next press is over the copy that is there. */
  const refuse = (text: string, at: PressedAt, stale = false) => {
    if (stale) onReload();
    setDone(null);
    setProblem({ text, attempt: ++attempts.current, at, stale, reads: 0 });
  };
  // How old a refusal is, in records that came since. The one its own reading brings is still part of the answer. Any
  // later one is another change, in this tab or another, and an old refusal moves nothing then.
  const [seen, setSeen] = useState(record);
  if (record !== seen) {
    setSeen(record);
    setProblem((current) => current && { ...current, reads: current.reads + 1 });
  }
  const answering = problem !== null && problem.reads <= (problem.stale ? 1 : 0);
  // After a save the button that was pressed is gone, so the card's heading takes the focus. What was done is said right
  // under it: at the card's end it would stand below the whole CV, off the screen.
  const title = useRef<HTMLHeadingElement>(null);
  const doneBox = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (done) focusAndShow(title.current, doneBox.current);
  }, [done]);

  /** Saves what the card offers now, over the copy of the record read. True when it was saved. */
  const write = async (offer: ButtonOffer, button: Element): Promise<boolean> => {
    const now = latest.current;
    const made = versionForClick(offer, now.record, now.bank, now.role, new Date().toISOString());
    if (!made) {
      refuse(s.changed, { button });
      return false;
    }
    const result = await actions.saveCv(now.record.folder, made.read, made.cv, 'button');
    if (result.outcome === 'saved') {
      onRecord({ ...now.record, cv: made.cv, writtenAt: result.writtenAt });
      setProblem(null);
      const before = made.read.cv;
      if (offer === 'save' || !before) {
        // The first save has no Undo: there is no version to put back.
        setTicket(null);
        setDone((current) => ({ text: savingOff ? s.savedForNow : s.saved, count: (current?.count ?? 0) + 1 }));
        return true;
      }
      // Undo puts back the version of the very read this save was over, while the record is still at this write.
      setDone(null);
      setTicket((current) => ({
        ticket: { folder: now.record.folder, before, madeAt: result.writtenAt },
        text: offer === 'replace' ? s.startedAgain : s.toMasterDone,
        count: (current?.count ?? 0) + 1,
        focusUndo: true,
        pressedIn: button,
        returnTo: { id: `${id}-title` },
      }));
      return true;
    }
    refuse(s[refusalOf(result)], { button }, result.outcome === 'stale');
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

  const save = (button: Element) => run(async () => void (await write('save', button)));

  /** Start again from the proposal, or Back to the master CV: asked first, then saved with an Undo. */
  const restart = (offer: 'replace' | 'master', origin: Element) =>
    run(async () => {
      // The sentence, and the copy of the record it was worked out from: the card's own change line and what the
      // click would change, both from the newest record and bank.
      const asked = () => {
        const now = latest.current;
        const held = savedCvState(now.record, now.bank, now.role);
        const differences = differencesFor(offer, now.record, now.bank, now.role);
        if (held.kind !== 'ok' || !differences) return null;
        const changes = s.differences(differences);
        const body = offer === 'replace' ? s.startAgainBody(dayOfTime(held.view.madeAt), changes) : s.toMasterBody(s.changes(held.view.changes), changes);
        return { body, readAt: now.record.writtenAt };
      };
      const first = asked();
      if (!first) return refuse(s.changed, { button: origin });
      let shownFor = first.readAt;
      const outcome = await askThenAct(
        (body) =>
          askConfirm(
            offer === 'replace'
              ? { title: s.startAgainTitle, body, confirm: s.startAgainConfirm, keep: s.keepMine, origin }
              : { title: s.toMasterTitle, body, confirm: s.toMasterConfirm, keep: s.keepMine, origin },
          ),
        first.body,
        async (shown) => {
          const now = asked();
          if (!now) {
            refuse(s.changed, { button: origin });
            return { kind: 'refused' };
          }
          // Another copy of the record, or another sentence: the yes was for the old one, so ask again.
          if (now.body !== shown || now.readAt !== shownFor) {
            shownFor = now.readAt;
            return { kind: 'changed', body: now.body };
          }
          return (await write(offer, origin)) ? { kind: 'done' } : { kind: 'refused' };
        },
      );
      if (outcome === 'too-often') refuse(strings.confirm.tooOften, { button: origin });
    });

  // --- Edit mode ---
  const [editing, setEditing] = useState(false);
  const [ticket, setTicket] = useState<{ ticket: UndoTicket; text: string; count: number; focusUndo: boolean; pressedIn: Element | null; returnTo: FocusAfter } | null>(null);
  const [focusAfter, setFocusAfter] = useState<(FocusAfter & { pressedIn?: Element | null }) | null>(null);
  const ids = editIds(id);
  const allowed = useMemo(() => {
    const cv = editing && bank ? readOf(record).cv : null;
    return cv && bank ? offers(cv, bank) : null;
  }, [editing, record, bank]);

  // The focus an edit asked for, once the record it saved is drawn: the target, else its fallback.
  useEffect(() => {
    if (!focusAfter) return;
    const target = document.getElementById(focusAfter.id) ?? (focusAfter.fallback ? document.getElementById(focusAfter.fallback) : null);
    focusAndShow(target, null, focusAfter.pressedIn);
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

  const press = (edit: CvEdit, focus: FocusAfter | 'undo', row: string) =>
    void run(async () => {
      // Taken before the save: after it the row can stand elsewhere, or be gone. It holds the control that was pressed; a
      // Select's option closes its list and is gone, and the focus is on the Select, in the same row.
      const pressedIn = document.getElementById(ids.row(row));
      const at = { row: { key: row, holds: holdsOf(edit) } };
      const now = latest.current;
      const read = readOf(now.record);
      const made = editToSave(read, now.bank, now.record.brief, edit, new Date().toISOString());
      if (made.kind === 'refused') return refuse(editSentence(made.code, edit.edit), at);
      const result = await actions.saveCv(now.record.folder, read, made.cv, 'edit');
      if (result.outcome !== 'saved') return refuse(editSentence(outcomeOfSave(result), edit.edit), at, result.outcome === 'stale');
      onRecord({ ...now.record, cv: made.cv, writtenAt: result.writtenAt });
      setProblem(null);
      setDone(null);
      // A newer edit takes the Undo row: the one before can no longer be undone.
      setTicket((current) => ({
        ticket: { folder: now.record.folder, before: made.before, madeAt: result.writtenAt },
        text: doneSentence(edit, made.before, made.cv),
        count: (current?.count ?? 0) + 1,
        focusUndo: focus === 'undo',
        pressedIn,
        returnTo: returnOf(edit, now),
      }));
      if (focus !== 'undo') setFocusAfter({ ...focus, pressedIn });
    });

  const undo = () =>
    void run(async () => {
      const held = ticket;
      if (!held) return;
      const now = latest.current;
      const toSave = undoToSave(held.ticket, now.record);
      setTicket(null);
      setProblem(null);
      // The row that held the focus is gone, whatever comes of the Undo: the card's title takes it.
      setFocusAfter({ id: `${id}-title` });
      if (!toSave) return refuse(e.undoChanged, 'title');
      const result = await actions.saveCv(now.record.folder, toSave.read, toSave.cv, 'undo');
      if (result.outcome !== 'saved') return refuse(editSentence(outcomeOfSave(result)), 'title', result.outcome === 'stale');
      onRecord({ ...now.record, cv: toSave.cv, writtenAt: result.writtenAt });
      setProblem(null);
      setDone((current) => ({ text: e.undone, count: (current?.count ?? 0) + 1 }));
    });

  const view = state.kind === 'ok' ? state.view : null;

  // Where the refusal stands: in one place, worked out from what is drawn now. An edit's row can have moved or gone with
  // the read after it, or much later, when another tab changes the CV again. Drawn elsewhere by then, it is no alert: it
  // would be read out as if something had just been refused.
  const pressedRow = problem && typeof problem.at === 'object' && 'row' in problem.at ? problem.at.row : null;
  const saying = pressedRow && editing && view && allowed ? rowSaying(pressedRow, editRows(view, allowed)) : null;
  const button = problem && typeof problem.at === 'object' && 'button' in problem.at ? problem.at.button : null;
  const refusal = problem && (
    <div key={problem.attempt} className="w-full">
      <Reason id={`${id}-refused`} alert={answering} focusable>
        {problem.text}
      </Reason>
    </div>
  );
  const say = (row: string) => (row === saying ? refusal : null);
  useLayoutEffect(() => {
    if (!problem) return;
    const line = document.getElementById(`${id}-refused`);
    const pressedIn = pressedRow && document.getElementById(ids.row(pressedRow.key));
    // An old refusal moves only a focus that still waits in the row that was pressed.
    if (!answering && !pressedIn?.contains(document.activeElement)) return;
    // What was pressed stands for something else now, or its row is gone: the focus would be on a control nobody chose.
    if (pressedRow && saying !== pressedRow.key) return focusAndShow(line, line, pressedIn);
    const beside = pressedIn ?? button ?? title.current;
    showBoth(beside, line, beside);
    // Once for each answer and each place it stands: another draw moves nothing.
  }, [problem?.attempt, saying]);
  // The read after a refusal can take the control away from under the focus: the refusal takes it. Never one the user
  // let go of: another tab can save much later, and the page would go back to an old refusal.
  const kept = useKeptFocus({ standIn: () => document.getElementById(`${id}-refused`) });

  // What was done, for the ear. Always here and never drawn: a line that comes into the page's flow or leaves it makes
  // Chrome lose the place of a user who scrolled on. The eye has the banner, or the Undo row.
  const spoken = ticket ?? done;
  return (
    <Card as="section" aria-labelledby={`${id}-title`} className="flex flex-col gap-4" {...kept}>
      <div className="flex flex-col gap-1">
        <h2 id={`${id}-title`} ref={title} tabIndex={-1} className="type-card-title">
          {s.title}
        </h2>
        <p className="max-w-[68ch] text-ink-2 type-body">{s.intro}</p>
      </div>
      <p role="status" className="sr-only">
        {spoken && <span key={`${ticket ? 'undo' : 'done'}/${spoken.count}`}>{spoken.text}</span>}
      </p>
      {done && (
        <div key={done.count} ref={doneBox} aria-hidden="true" className={SAID_ROOM}>
          <Banner icon={Check}>{done.text}</Banner>
        </div>
      )}
      {!button && saying === null && refusal}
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
                  setProblem(null);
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
          {ticket && (
            <UndoToast
              key={ticket.count}
              placement="inline"
              focusUndo={ticket.focusUndo}
              pressedIn={ticket.pressedIn}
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
          {editing && allowed && <CvSectionsBlock allowed={allowed} base={id} press={press} say={say} />}
          <CvSections cv={view.cv} words={s} edit={editing && allowed ? cvEditSlots(view, allowed, id, press, say) : undefined} />
          {editing && allowed && <CvEditLists view={view} allowed={allowed} base={id} press={press} say={say} />}
          {state.beyond.length > 0 && <p className="max-w-[68ch] type-small">{s.beyond(state.beyond.map((kind) => s.beyondKinds[kind]))}</p>}
          {state.same !== null && <p className="max-w-[68ch] type-small">{state.same ? s.same : s.different}</p>}
        </>
      )}
      {state.kind === 'none' && state.offer === 'save' && (
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="primary" onClick={(event) => void save(event.currentTarget)}>
            {s.save}
          </Button>
        </div>
      )}
      {state.kind === 'ok' && (state.offer === 'replace' || state.master) && (
        <div className="flex flex-wrap items-center gap-3">
          {state.offer === 'replace' && <Button onClick={(event) => void restart('replace', event.currentTarget)}>{s.startAgain}</Button>}
          {state.master && <Button onClick={(event) => void restart('master', event.currentTarget)}>{s.toMaster}</Button>}
        </div>
      )}
      {button && refusal}
    </Card>
  );
}
