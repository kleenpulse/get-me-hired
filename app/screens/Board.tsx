// The Board (FR-6.3): every lead by status. On wide screens the statuses are
// columns side by side. Under 768px they stack into a list grouped by status
// (FR-6.14). Leads move with a "Move to" menu, which works by keyboard and on
// phones. On wide screens a tile can also be dragged to a column, which makes
// the same move. Not now asks for
// a return date (FR-6.12), and every move can be undone for 10 seconds (FR-6.13).

import { Check } from 'lucide-react';
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';
import { addDays } from '@/core/dates';
import { emailedCount, type Lead, type LeadStatus } from '@/core/lead';
import { useClearOffer } from '@/components/ClearOffer';
import { LeadPanel } from '@/components/LeadPanel';
import { TierChip } from '@/components/lead-parts';
import { Button, Card, cx, EmptyState, Tag } from '@/components/ui';
import { INPUT } from '@/components/fields';
import { Select } from '@/components/Select';
import { UndoToast } from '@/components/UndoToast';
import { droppedLead, DRAG_TYPE, leadStillAt, type LeadAt } from '../board-drop';
import { filterLeads, isFiltering, NO_FILTER, type BoardFilter } from '../board-filter';
import { focusFell } from '../focus';
import { roleText } from '../format';
import { isScrubbed } from '../retention';
import { Link } from '../router';
import { focusAndShow, keyAfterLeave } from '../said';
import { useApp, type MoveRecord } from '../state';
import { strings } from '../strings';

const t = strings.board;

/** The columns that are always shown, in pipeline order. */
const MAIN_STATUSES: LeadStatus[] = ['new', 'emailed', 'replied', 'call', 'offer', 'not-now', 'skip'];
/** Shown only when they hold a lead. */
const CLOSED_STATUSES: LeadStatus[] = ['no-reply', 'rejected'];
const ALL_STATUSES: LeadStatus[] = [...MAIN_STATUSES, ...CLOSED_STATUSES];
const STATUS_OPTIONS = ALL_STATUSES.map((status) => ({ value: status, label: strings.statuses[status] }));

/** Dragging needs a pointer and room for columns side by side: wide screens only (FR-6.14). */
const WIDE = '(min-width: 768px)';

function subscribeWide(onChange: () => void): () => void {
  const query = window.matchMedia(WIDE);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
}

function useWide(): boolean {
  return useSyncExternalStore(subscribeWide, () => window.matchMedia(WIDE).matches);
}

function Tile({
  lead,
  onOpen,
  onMove,
  dragging,
  canDrag,
  onDragChange,
}: {
  lead: Lead;
  onOpen: () => void;
  onMove: (status: LeadStatus) => void;
  dragging: boolean;
  /** False under 768px, where the Board is a list and the menu is the way to move. */
  canDrag: boolean;
  onDragChange: (on: boolean) => void;
}) {
  const total = isScrubbed(lead) ? 0 : lead.people.length;
  return (
    // Dragging is a shortcut for a pointer on wide screens. The "Move to" menu below
    // does the same move by keyboard and on phones (AC-6.3, FR-6.14).
    <li
      draggable={canDrag}
      onDragStart={(event) => {
        event.dataTransfer.setData(DRAG_TYPE, lead.key);
        event.dataTransfer.effectAllowed = 'move';
        onDragChange(true);
      }}
      onDragEnd={() => onDragChange(false)}
      className={cx(
        // A tile holds its own menu, so it takes the ground colour inside the column's card.
        'flex flex-col gap-2.5 rounded-tile bg-background p-3.5',
        canDrag && 'cursor-grab active:cursor-grabbing',
        dragging && 'opacity-60',
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 flex-col">
          <button
            type="button"
            data-open-lead={lead.key}
            onClick={onOpen}
            className="cursor-pointer text-left underline-offset-4 type-body-strong hover:underline"
          >
            {lead.company}
          </button>
          <span className="text-ink-2 type-small">{roleText(lead)}</span>
        </div>
        <TierChip tier={lead.tier} />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {total > 0 && (
          <span className="text-ink-2 type-readout">{strings.lead.peopleProgress(emailedCount(lead), total)}</span>
        )}
        {lead.sample && <Tag>{strings.lead.sample}</Tag>}
      </div>

      <div className="flex flex-col gap-1">
        <span aria-hidden className="text-ink-2 type-small">
          {strings.lead.moveTo}
        </span>
        <Select label={strings.lead.moveToFor(lead.company)} value={lead.status} options={STATUS_OPTIONS} onChange={onMove} className="w-full" />
      </div>
    </li>
  );
}

function FilterSelect<T extends string>({
  label,
  value,
  options,
  labels,
  onChange,
  disabledHelp = null,
}: {
  label: string;
  value: T;
  options: readonly T[];
  labels: Record<T, string>;
  onChange: (value: T) => void;
  /** When set, the control is off, and this says why. */
  disabledHelp?: string | null;
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-ink-2 type-small">
        {label}
      </label>
      <Select
        id={id}
        label={label}
        value={value}
        options={options.map((option) => ({ value: option, label: labels[option] }))}
        onChange={onChange}
        disabled={disabledHelp !== null}
        aria-describedby={disabledHelp ? `${id}-why` : undefined}
        className="w-56 max-w-full"
      />
      {disabledHelp && (
        <p id={`${id}-why`} className="max-w-56 text-ink-2 type-small">
          {disabledHelp}
        </p>
      )}
    </div>
  );
}

/** FR-6.6: search and filter. Every control has a label and works by keyboard. */
function FilterBar({ shown, total }: { shown: number; total: number }) {
  const { boardFilter: filter, actions, data } = useApp();
  const hasFields = (data.profile?.domains ?? []).some((field) => field.trim().length > 1);
  const f = t.filter;
  const searchId = useId();
  const moreId = useId();
  // On a phone the controls sit behind a button, so the leads aren't a screen away.
  // They stay open while any of them is set.
  const wide = useWide();
  const [more, setMore] = useState(false);
  const moreSet = filter.type !== 'any' || filter.fields !== 'any' || filter.label !== 'any' || filter.found !== 'any' || filter.statuses !== null;
  const showMore = wide || more || moreSet;
  const set = (change: Partial<BoardFilter>) => actions.setBoardFilter({ ...filter, ...change });
  const toggle = (status: LeadStatus) => {
    const current = filter.statuses ?? ALL_STATUSES;
    const next = current.includes(status) ? current.filter((entry) => entry !== status) : [...current, status];
    set({ statuses: next.length === ALL_STATUSES.length ? null : next });
  };

  return (
    <Card aria-labelledby="filter-title" className="flex flex-col gap-4">
      <h2 id="filter-title" className="sr-only">
        {f.title}
      </h2>
      <div className="flex flex-col gap-1">
        <label htmlFor={searchId} className="text-ink-2 type-small">
          {f.search}
        </label>
        <input
          id={searchId}
          type="search"
          value={filter.text}
          onChange={(event) => set({ text: event.target.value })}
          aria-describedby={`${searchId}-help`}
          autoComplete="off"
          className={cx(INPUT, 'max-w-xl')}
        />
        <p id={`${searchId}-help`} className="text-ink-2 type-small">
          {f.searchHelp}
        </p>
      </div>
      {!wide && !moreSet && (
        <div>
          <Button aria-expanded={more} aria-controls={moreId} onClick={() => setMore(!more)}>
            {more ? f.fewer : f.more}
          </Button>
        </div>
      )}
      <div id={moreId} hidden={!showMore} className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-3">
        <FilterSelect label={f.type} value={filter.type} options={['any', 'post', 'funding', 'community'] as const} labels={f.types} onChange={(type) => set({ type })} />
        <FilterSelect
          label={f.fields}
          value={filter.fields}
          options={['any', 'out'] as const}
          labels={f.fieldChoices}
          onChange={(fields) => set({ fields })}
          // Without fields in the profile, nothing is ever checked against them.
          disabledHelp={hasFields ? null : f.fieldsNeedProfile}
        />
        <FilterSelect
          label={f.label}
          value={filter.label}
          options={['any', 'published', 'pattern', 'guess', 'none'] as const}
          labels={f.labels}
          onChange={(label) => set({ label })}
        />
        <FilterSelect label={f.found} value={filter.found} options={['any', '7', '30'] as const} labels={f.foundChoices} onChange={(found) => set({ found })} />
      </div>
      <fieldset className="flex flex-col gap-1">
        <legend className="text-ink-2 type-small">{f.columns}</legend>
        <div className="flex flex-wrap gap-2">
          {ALL_STATUSES.map((status) => {
            const on = filter.statuses === null || filter.statuses.includes(status);
            return (
              <button
                key={status}
                type="button"
                aria-pressed={on}
                onClick={() => toggle(status)}
                className={cx(
                  'inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-pill px-4 type-button transition-colors duration-150 ease-out-quint',
                  on ? 'bg-card-nested text-foreground hover:brightness-95' : 'text-ink-2 hover:text-foreground',
                )}
              >
                {on && <Check size={16} strokeWidth={1.75} aria-hidden />}
                {strings.statuses[status]}
              </button>
            );
          })}
        </div>
      </fieldset>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <p role="status" className="text-ink-2 type-readout">
          {f.showing(shown, total)}
        </p>
        {isFiltering(filter) && <Button onClick={() => actions.setBoardFilter(NO_FILTER)}>{f.clear}</Button>}
      </div>
    </Card>
  );
}

/** What a moved lead left behind: its column, and the tiles that stood there with it, by key. */
interface Left {
  key: string;
  status: LeadStatus;
  before: readonly string[];
}

export function Board() {
  const { data, today, actions, boardFilter } = useApp();
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const open = data.leads.find((lead) => lead.key === openKey) ?? null;
  // The open lead went: blocked here or in another tab. Its panel goes with it, and so does the key, or the panel would
  // open by itself when the lead is brought back.
  useLayoutEffect(() => {
    if (openKey === null || open) return;
    setOpenKey(null);
    if (focusFell(document.activeElement, document.body)) document.getElementById('main')?.focus();
  }, [openKey, open]);
  const clearing = useClearOffer();

  // The filter (FR-6.6) picks the leads, and which status columns show.
  const shownLeads = filterLeads(data.leads, boardFilter, today);
  const shownStatuses = boardFilter.statuses;
  const columns = ALL_STATUSES.map((status) => ({
    status,
    leads: shownLeads.filter((lead) => lead.status === status),
  })).filter(
    (column) =>
      (shownStatuses === null || shownStatuses.includes(column.status)) &&
      (MAIN_STATUSES.includes(column.status) || data.leads.some((lead) => lead.status === column.status)),
  );

  const [lastMove, setLastMove] = useState<{ record: MoveRecord; company: string; status: LeadStatus; left: Left } | null>(null);
  const [notNowAt, setNotNowAt] = useState<(LeadAt & { byMenu: boolean }) | null>(null);
  const notNowFor = leadStillAt(data.leads, notNowAt);
  const [dragAt, setDragAt] = useState<LeadAt | null>(null);
  const dragged = leadStillAt(data.leads, dragAt);
  const wide = useWide();
  const [dropOn, setDropOn] = useState<LeadStatus | null>(null);
  const [returnOn, setReturnOn] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);
  const columnsBox = useRef<HTMLDivElement>(null);
  // Another tab moved the lead being dragged, or took it out. Its tile is another one now, which never hears that the
  // drag ended, so the drag is over here.
  useEffect(() => {
    if (!dragAt || dragged) return;
    setDragAt(null);
    setDropOn(null);
  }, [dragAt, dragged]);
  // The same for the lead the Not now question is about: a yes would move it from where it no longer stands. The focus
  // goes to its tile, where that is now.
  useLayoutEffect(() => {
    if (!notNowAt || notNowFor) return;
    setNotNowAt(null);
    dialog.current?.close();
    const tiles = [...(columnsBox.current?.querySelectorAll<HTMLElement>('[data-open-lead]') ?? [])];
    (tiles.find((tile) => tile.dataset.openLead === notNowAt.key) ?? document.getElementById('main'))?.focus();
  }, [notNowAt, notNowFor]);
  const dateId = useId();
  const tomorrow = addDays(today, 1);

  const tileOf = (key: string) => [...(columnsBox.current?.querySelectorAll<HTMLElement>('[data-open-lead]') ?? [])].find((tile) => tile.dataset.openLead === key);

  /**
   * A tile that moves takes the focus out of its column with it. The focus stays in the column: on the tile at its place,
   * the one above for the last, else the column's heading. Whoever goes down a column goes on there, and on a phone the
   * other columns stand far below. The applications board follows its tile instead: there one application is moved along.
   */
  const placeOf = (left: Left): HTMLElement | null => {
    const heading = document.getElementById(`column-${left.status}`);
    const keys = [...(heading?.closest('section')?.querySelectorAll<HTMLElement>('[data-open-lead]') ?? [])].map((tile) => tile.dataset.openLead ?? '');
    const next = keyAfterLeave(left, keys);
    return (next && tileOf(next)) || heading || document.getElementById('main');
  };

  /** Moves a lead, and gives what it left behind: its column, and the tiles as they stood there. Null when nothing moved. */
  const moved = (lead: Lead, status: LeadStatus, snoozeUntil?: string): Left | null => {
    const left = { key: lead.key, status: lead.status, before: columns.find((column) => column.status === lead.status)?.leads.map((held) => held.key) ?? [] };
    // Drawn at once, so the focus has somewhere to go.
    return flushSync(() => {
      const record = actions.setStatus(lead.key, status, snoozeUntil ? { snoozeUntil } : undefined);
      if (!record) return null;
      setLastMove({ record, company: lead.company, status, left });
      // A move into a column the filter hides still says where the lead went, and Undo works.
      const hidden = boardFilter.statuses !== null && !boardFilter.statuses.includes(status);
      setAnnouncement([t.moved(lead.company, strings.statuses[status]), hidden ? t.filter.hiddenColumn : '', t.changeBack].filter(Boolean).join(' '));
      return left;
    });
  };

  /** `byMenu`: from the tile's own menu, which leaves with the tile. A drag never had the focus. */
  const move = (lead: Lead, status: LeadStatus, byMenu = false) => {
    if (status === lead.status) return;
    // Not now asks for a return date first. Cancelling changes nothing (FR-6.12).
    if (status === 'not-now') {
      setNotNowAt({ key: lead.key, status: lead.status, byMenu });
      setReturnOn(addDays(today, 30));
      dialog.current?.showModal();
      return;
    }
    // The list the option was picked from still holds the focus.
    const pressed = document.activeElement;
    const left = moved(lead, status);
    if (left && byMenu) focusAndShow(placeOf(left), null, pressed);
  };

  // The Undo row goes with the press that ends it, and the focus with it. After Undo it goes to the tile that came back,
  // else to where the move had left it. When its time runs out it had no focus, since it stands still while it has.
  const undo = () => {
    if (!lastMove) return;
    const { record, company, left } = lastMove;
    const back = flushSync(() => {
      const undone = actions.undoStatus(record);
      setAnnouncement(undone ? t.undone(company, strings.statuses[record.before.status]) : t.cantUndo(company));
      setLastMove(null);
      return undone;
    });
    focusAndShow((back && tileOf(left.key)) || placeOf(left), null);
  };
  // Its X asks for nothing but its going. Pressed with a mouse or a finger, the page stays where it is: whoever scrolled on
  // to see where the lead went is not taken back. By keyboard the place of the focus has to be seen.
  const dismiss = () => {
    if (!lastMove) return;
    const seen = document.activeElement?.matches(':focus-visible') === true;
    flushSync(() => setLastMove(null));
    const place = placeOf(lastMove.left);
    if (seen) focusAndShow(place, null);
    else place?.focus({ preventScroll: true });
  };
  const closeToast = useCallback(() => setLastMove(null), []);
  const dateOk = /^\d{4}-\d{2}-\d{2}$/.test(returnOn) && returnOn >= tomorrow;

  return (
    <div className="flex flex-col gap-gutter">
      <header className="px-2 pt-2">
        <h1 className="type-title">{t.title}</h1>
        <p className="mt-1 text-ink-2 type-body">{t.intro}</p>
      </header>

      {/* Screen readers hear where a lead went (AC-6.3). */}
      <p role="status" className="sr-only">
        {announcement}
      </p>

      {data.leads.length === 0 ? (
        <EmptyState
          title={t.empty.title}
          body={t.empty.body}
          action={
            <Link
              to="today"
              className="inline-flex min-h-10 items-center rounded-pill bg-card-nested px-5 no-underline type-button hover:brightness-95"
            >
              {t.empty.action}
            </Link>
          }
        />
      ) : (
        <>
        <FilterBar shown={shownLeads.length} total={data.leads.length} />
        <div ref={columnsBox} className="flex flex-col gap-gutter md:flex-row md:items-start md:overflow-x-auto md:pb-2">
          {columns.map(({ status, leads }) => (
            <Card
              key={status}
              // Lilac means "selected by you": the column a dragged lead would land in.
              tone={dropOn === status ? 'lilac' : 'plain'}
              aria-labelledby={`column-${status}`}
              onDragOver={(event) => {
                if (!wide || !dragged || !event.dataTransfer.types.includes(DRAG_TYPE)) return;
                event.preventDefault();
                event.dataTransfer.dropEffect = 'move';
                if (dropOn !== status) setDropOn(status);
              }}
              onDragLeave={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropOn(null);
              }}
              onDrop={(event) => {
                event.preventDefault();
                setDropOn(null);
                setDragAt(null);
                const types = [...event.dataTransfer.types];
                const lead = droppedLead(types, types.includes(DRAG_TYPE) ? event.dataTransfer.getData(DRAG_TYPE) : '', data.leads, status);
                // The same move as the menu, so Not now asks for a date and Undo works.
                if (lead) move(lead, status);
              }}
              className="flex flex-col gap-3 transition-colors duration-150 md:w-[300px] md:shrink-0"
            >
              <div className="flex items-baseline justify-between gap-2">
                <h2 id={`column-${status}`} tabIndex={-1} className="type-card-title">
                  {strings.statuses[status]}
                </h2>
                <span className="text-ink-2 type-readout">{t.count(leads.length)}</span>
              </div>
              {leads.length === 0 ? (
                <p className="text-ink-2 type-small">{t.emptyColumn}</p>
              ) : (
                <ul className="flex flex-col gap-2">
                  {leads.map((lead) => (
                    <Tile
                      key={lead.key}
                      lead={lead}
                      onOpen={() => setOpenKey(lead.key)}
                      onMove={(status) => move(lead, status, true)}
                      dragging={dragged?.key === lead.key}
                      canDrag={wide}
                      onDragChange={(on) => setDragAt(on ? { key: lead.key, status: lead.status } : null)}
                    />
                  ))}
                </ul>
              )}
            </Card>
          ))}
        </div>
        </>
      )}

      {open && <LeadPanel key={open.key} lead={open} onClose={() => setOpenKey(null)} onOffer={clearing.offer} />}
      {clearing.dialog}

      {lastMove && (
        <UndoToast
          // A new toast for each move, with its own 10 seconds.
          key={lastMove.record.entry.at}
          message={t.moved(lastMove.company, strings.statuses[lastMove.status])}
          undoLabel={t.undo}
          dismissLabel={t.dismiss}
          onUndo={undo}
          onClose={closeToast}
          onDismiss={dismiss}
        />
      )}

      <dialog
        ref={dialog}
        aria-labelledby="not-now-title"
        onClose={() => {
          setNotNowAt(null);
          // Closed with no answer: the menu it was asked from has the focus again. The browser would give it to the option
          // that was picked, and that is gone.
          if (notNowAt?.byMenu) focusAndShow(tileOf(notNowAt.key)?.closest('li')?.querySelector<HTMLElement>('[role=combobox]'), null, dialog.current);
        }}
        className="on-float m-auto w-[min(440px,calc(100vw-2*var(--gutter)))] rounded-card p-5"
      >
        {notNowFor && (
          <form
            className="flex flex-col gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              if (!dateOk) return;
              // Answered: the move below is no change made elsewhere, which would close the question by itself.
              setNotNowAt(null);
              const left = moved(notNowFor, 'not-now', returnOn);
              dialog.current?.close();
              if (left && notNowAt?.byMenu) focusAndShow(placeOf(left), null, dialog.current);
            }}
          >
            <h2 id="not-now-title" className="type-card-title">
              {t.notNow.title(notNowFor.company)}
            </h2>
            <p className="max-w-[68ch] type-body">{t.notNow.body}</p>
            <div className="flex flex-col gap-1.5">
              <label htmlFor={dateId} className="type-body-strong">
                {t.notNow.date}
              </label>
              <input
                id={dateId}
                type="date"
                min={tomorrow}
                value={returnOn}
                onChange={(event) => setReturnOn(event.target.value)}
                required
                className={INPUT}
              />
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              <Button onClick={() => dialog.current?.close()}>{t.notNow.cancel}</Button>
              <Button type="submit" variant="primary" disabled={!dateOk}>
                {t.notNow.confirm}
              </Button>
            </div>
          </form>
        )}
      </dialog>
    </div>
  );
}
