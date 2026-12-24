// Today, the home screen (FR-6.1). It answers one question: "who do I write to
// now?" The ranked list is one column, with the Day card beside it.

import {
  Banknote,
  BellRing,
  Check,
  Circle,
  FlaskConical,
  HardDrive,
  Info,
  Megaphone,
  MessagesSquare,
  Minus,
  Reply,
  TriangleAlert,
  Users,
  X,
} from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { daysBetween } from '@/core/dates';
import { missingFields } from '@/core/profile';
import { buildToday, type TodayGroup } from '@/core/ranking';
import { useClearOffer } from '@/components/ClearOffer';
import { LeadCard, type CardOutcome } from '@/components/LeadCard';
import { focusAfterLeave, outcomeForToday } from '../card-leave';
import { focusFell, focusLeft } from '../focus';
import { keyAfterLeave, SAID_ROOM, showBoth } from '../said';
import { Banner, Button, Card, cx, EmptyState, SignalDot, StatusPill, type Icon } from '@/components/ui';
import { capAllowsStart, capState, type CapState } from '../cap';
import { clockTime, usd } from '../format';
import { anySourceOn, huntListings, huntSources } from '../sources';
import { useOnline } from '../online';
import { Link } from '../router';
import { useApp, type HuntState } from '../state';
import { strings } from '../strings';

const t = strings.today;

type Filter = TodayGroup | 'all';

const GROUP_ICONS: Record<Filter, Icon> = {
  all: Users,
  followup: Reply,
  attention: BellRing,
  post: Megaphone,
  funding: Banknote,
  community: MessagesSquare,
};

const GROUP_ORDER: TodayGroup[] = ['followup', 'attention', 'post', 'funding', 'community'];

/**
 * The daily counter (FR-6.11): a count, with one small square for each person
 * in the day's target. Counts, never a ring or a percent (DESIGN.md).
 */
function Counter({ done, target }: { done: number; target: number }) {
  return (
    <div className="flex flex-col gap-3">
      <p className="flex flex-col">
        <span className="type-numeral">{t.counter(done, target)}</span>
        <span className="text-ink-2 type-small">{t.counterCaption}</span>
      </p>
      <div aria-hidden className="flex flex-wrap gap-1">
        {Array.from({ length: target }, (_, slot) => (
          <span key={slot} className={cx('size-2.5 rounded-[3px]', slot < done ? 'bg-foreground' : 'bg-card-nested')} />
        ))}
      </div>
    </div>
  );
}

function GroupRow({
  filter,
  label,
  people,
  selected,
  onSelect,
}: {
  filter: Filter;
  label: string;
  people: number;
  selected: boolean;
  onSelect: () => void;
}) {
  const Glyph = GROUP_ICONS[filter];
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onSelect}
      className={cx(
        'flex min-h-13 shrink-0 cursor-pointer items-center gap-3 rounded-pill py-1 pr-4 pl-1.5 text-left transition-colors duration-150 ease-out-quint lg:w-full',
        // Selected turns inverse. Inside the Day card that is the ground colour again.
        selected ? 'on-inverse' : 'hover:bg-card-nested',
      )}
    >
      {/* Peach means "check before you act": a follow-up is due. No other group is tinted. */}
      <span
        className={cx(
          'flex size-10 shrink-0 items-center justify-center rounded-pill',
          filter === 'followup' ? 'on-tint bg-tint-peach-deep' : 'bg-card-nested',
        )}
      >
        <Glyph size={18} strokeWidth={1.75} aria-hidden />
      </span>
      <span className="flex min-w-0 flex-col">
        <span className="type-body-strong">{label}</span>
        <span className="text-ink-2 type-readout">{t.people(people)}</span>
      </span>
    </button>
  );
}

function HuntCard({ hunt, onCancel }: { hunt: HuntState; onCancel: () => void }) {
  const h = strings.hunt;
  const progress = hunt.progress;
  return (
    <Card aria-labelledby="hunt-title" className="flex flex-col gap-4">
      <h2 id="hunt-title" className="flex items-center gap-2 type-card-title">
        <SignalDot pulsing />
        {hunt.sample ? h.sampleTitle : h.title}
      </h2>

      {/* A live region, so screen readers hear each step as it changes (FR-4.10). */}
      <ol aria-live="polite" className="flex flex-col gap-2">
        {(progress?.steps ?? []).map((step) => (
          <li key={step.id} className="flex items-center gap-3">
            <span
              className={cx(
                'flex size-8 shrink-0 items-center justify-center rounded-pill',
                step.state === 'done' && 'on-tint bg-tint-lime-deep',
                step.state === 'failed' && 'on-tint bg-tint-rose-deep',
                step.state !== 'done' && step.state !== 'failed' && 'bg-card-nested',
              )}
            >
              {step.state === 'done' && <Check size={16} strokeWidth={1.75} aria-hidden />}
              {step.state === 'failed' && <X size={16} strokeWidth={1.75} aria-hidden />}
              {step.state === 'running' && <SignalDot pulsing />}
              {step.state === 'waiting' && <Circle size={14} strokeWidth={1.75} aria-hidden className="text-ink-3" />}
              {step.state === 'skipped' && <Minus size={16} strokeWidth={1.75} aria-hidden />}
            </span>
            <span className="min-w-0 flex-1 type-body-strong">
              {h.steps[step.id]}
              <span className="sr-only">. {h.stepStates[step.state]}</span>
            </span>
            {step.state === 'skipped' && step.skipReason && (
              <span className="rounded-pill bg-card-nested px-2.5 py-1 text-ink-2 type-readout">{h.skipReasons[step.skipReason]}</span>
            )}
            {step.count !== null && (
              <span className="rounded-pill bg-card-nested px-2.5 py-1 type-readout">{h.stepCount(step.count)}</span>
            )}
          </li>
        ))}
      </ol>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="type-readout">{h.tally(progress?.kept ?? 0, progress?.dropped ?? 0)}</p>
        <Button onClick={onCancel}>{h.cancel}</Button>
      </div>
    </Card>
  );
}

/** The line under the hunt button about cost and the monthly cap. */
function capNote(cap: CapState): string {
  switch (cap.kind) {
    case 'free':
      return t.huntCostFree;
    case 'no-price':
      return t.noPrice;
    case 'cap-reached':
      return t.capReached(usd(cap.cap));
    case 'over-cap':
      return t.overCap(usd(cap.cap));
    case 'ok':
      return t.huntCost(usd(cap.estimate), usd(cap.spent.usd), usd(cap.cap));
  }
}

export function Today() {
  const { data, today, now, hunt, keyProviders, readerKey, keyLock, interruptedHunt, actions } = useApp();
  const online = useOnline();
  const [filter, setFilter] = useState<Filter>('all');
  const { sampleMode, dailyTarget, cadence } = data.settings;

  const list = useMemo(
    () => buildToday(data.leads, { today, nowMs: now.getTime(), dailyTarget, cadence }),
    [data.leads, today, now, dailyTarget, cadence],
  );

  const shown = filter === 'all' ? list.entries : list.entries.filter((entry) => entry.group === filter);

  // A card can leave the list while focus is in it, and what it shows goes with it (app/card-leave.ts).
  const cards = useRef<HTMLOListElement>(null);
  const focusedCard = useRef<string | null>(null);
  // The keys as last drawn: a card's outcome arrives after the commit that decided whether the card stays.
  const drawnKeys = useRef<ReadonlySet<string>>(new Set());
  // The list as each card that left was last drawn in it: its place is worked out from that.
  const lists = useRef(new Map<string, readonly string[]>());
  // The outcome of a card that left: its sentence and notes, shown until the next one or until Today is left.
  const [gone, setGone] = useState<{ outcome: CardOutcome; key: string; before: readonly string[] } | null>(null);
  const show = (key: string, outcome: CardOutcome) => {
    // Emptied first, so the same sentence twice is still read out.
    setGone(null);
    requestAnimationFrame(() => setGone({ outcome, key, before: lists.current.get(key) ?? [] }));
  };
  // Where those words stand now: above the card at the place of the one that left, or in the line at the top. One value,
  // so they are never in both and never in neither.
  const goneAbove = keyAfterLeave(gone, shown.map((entry) => entry.lead.key));
  const goneBox = useRef<HTMLDivElement>(null);
  // The words come a frame after the focus and push the card under them down, its title with it.
  useEffect(() => {
    if (gone) showBoth(goneBox.current?.closest('li')?.querySelector('[data-lead-title]'), goneBox.current);
  }, [gone]);
  const goneWords = gone && (
    <>
      <Banner icon={Check}>{gone.outcome.done ? `${gone.outcome.said} ${gone.outcome.done}` : gone.outcome.said}</Banner>
      {gone.outcome.left && (
        <Banner tone="warning" icon={Info}>
          {gone.outcome.left}
        </Banner>
      )}
    </>
  );
  const clearing = useClearOffer();
  useLayoutEffect(() => {
    const keys = shown.map((entry) => entry.lead.key);
    const before = [...drawnKeys.current];
    drawnKeys.current = new Set(keys);
    for (const key of before) if (!keys.includes(key)) lists.current.set(key, before);
    const fell = focusFell(document.activeElement, document.body);
    const target = focusAfterLeave(focusedCard.current, before, keys, fell);
    // Its card is gone, or a change made elsewhere replaced the button that held the focus: no blur tells of either.
    if (fell || !keys.includes(focusedCard.current ?? '')) focusedCard.current = null;
    if (target === null) return;
    if (target === 'main') document.getElementById('main')?.focus();
    else cards.current?.querySelectorAll<HTMLElement>('[data-lead-title]')[target]?.focus();
  }, [shown]);
  const totalPeople = GROUP_ORDER.reduce((sum, group) => sum + list.people[group], 0);
  // A hunt that stopped with a problem doesn't count as today's hunt.
  const lastRun = data.runs.findLast((run) => run.date === today && run.status !== 'failed');
  const doneToday = list.done.emailed + list.done.followups;

  const missing = missingFields(data.profile);
  // A gentle reminder after 7 days without a backup, once there are real leads to lose (FR-9.2).
  const realLeads = data.leads.some((lead) => !lead.sample);
  const lastBackup = data.settings.lastBackupOn;
  const daysSinceBackup = lastBackup ? daysBetween(lastBackup, today) : null;
  const backupDue: number | 'never' | null =
    !realLeads ? null : daysSinceBackup === null ? 'never' : daysSinceBackup >= 7 ? daysSinceBackup : null;
  const provider = data.settings.provider;
  const hasKey = provider !== null && keyProviders.includes(provider);
  // A real hunt needs a complete profile and a saved key (FR-3.6). A sample hunt needs neither.
  // Every source off: a real hunt would search nothing (FR-10.3).
  const sourcesOff = !sampleMode && !anySourceOn(data.settings, readerKey);
  const running = huntSources(data.settings, readerKey);
  // Encrypted keys this tab hasn't unlocked: saved, but not usable here (FR-10.4).
  const keysLocked = !sampleMode && keyLock === 'locked';
  // A real hunt needs a connection (FRD §10.2). A sample hunt calls nothing.
  const offline = !sampleMode && !online;
  const canHunt = sampleMode || (missing.length === 0 && hasKey && !sourcesOff && !keysLocked);
  // The estimate before every real hunt, and the monthly cap (FR-4.13, AC-4.13).
  const cap = !sampleMode && provider && hasKey && missing.length === 0 && !sourcesOff && !keysLocked ? capState(data, provider, today, huntListings(data.settings, readerKey), running.posts) : null;
  const capOk = cap === null || capAllowsStart(cap);

  const empty =
    list.entries.length > 0
      ? null
      : !sampleMode && data.leads.length === 0
        ? !data.profile
          ? 'noProfile'
          : canHunt
            ? data.runs.some((run) => !run.sample && run.status === 'completed')
              ? 'nothingYet'
              : 'readyToHunt'
            : 'first'
        : sampleMode && data.runs.length === 0
          ? 'sampleReady'
          : 'done';

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-gutter lg:grid-cols-4 lg:items-start">
      <h1 className="sr-only">{t.title}</h1>

      {/* The Day card: the one inverse card on the screen. */}
      <Card tone="inverse" as="aside" aria-label={t.title} className="flex min-w-0 flex-col gap-5 lg:sticky lg:top-6 lg:order-last">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="type-card-title">{t.title}</h2>
          {hunt.running ? (
            <StatusPill dot pulsing>
              {t.hunting}
            </StatusPill>
          ) : (
            <StatusPill>{lastRun ? t.hunted(clockTime(lastRun.at)) : t.notRun}</StatusPill>
          )}
        </div>

        <Counter done={list.done.emailed} target={dailyTarget} />

        <div role="group" aria-label={t.groupsLabel} className="-mx-1.5 flex gap-2 overflow-x-auto px-1.5 py-1 [scrollbar-width:none] lg:flex-col lg:overflow-visible [&::-webkit-scrollbar]:hidden">
          <GroupRow filter="all" label={t.all} people={totalPeople} selected={filter === 'all'} onSelect={() => setFilter('all')} />
          {GROUP_ORDER.filter((group) => list.people[group] > 0 || group === filter).map((group) => (
            <GroupRow
              key={group}
              filter={group}
              label={t.groups[group]}
              people={list.people[group]}
              selected={filter === group}
              onSelect={() => setFilter(group)}
            />
          ))}
        </div>

        <div className="flex flex-col gap-2">
          <Button
            variant="primary"
            icon={sampleMode ? FlaskConical : undefined}
            disabled={!canHunt || offline || !capOk || hunt.running}
            onClick={actions.runHunt}
            aria-describedby={cap ? 'hunt-note hunt-cost' : 'hunt-note'}
            className="w-full"
          >
            {sampleMode ? t.runSampleHunt : t.runHunt}
          </Button>
          <p id="hunt-note" className="text-ink-2 type-small">
            {sampleMode
              ? t.sampleHuntNote
              : missing.length > 0
                ? t.huntNeedsProfile(missing)
                : !hasKey
                  ? t.huntNeedsKey
                  : keysLocked
                    ? t.keysLocked
                    : offline
                      ? t.offline
                      : sourcesOff
                    ? t.sourcesOff(readerKey && data.settings.sources.funding && !running.funding)
                    : t.huntReady(running, data.settings.sources, readerKey)}
          </p>
          {cap && (
            <p id="hunt-cost" className={cx('type-small', capOk ? 'text-ink-2' : 'text-foreground')}>
              {capNote(cap)}
            </p>
          )}
        </div>
      </Card>

      <div className="flex min-w-0 flex-col gap-gutter lg:col-span-3">
        {hunt.running && <HuntCard hunt={hunt} onCancel={actions.cancelHunt} />}

        {/* Always present, so screen readers announce the outcome when it arrives. */}
        <p role="status" className="sr-only">
          {hunt.running ? '' : (hunt.message ?? '')}
        </p>
        {/* A card that left Today's list: what it would have shown. Always present, so it is read out when it arrives.
            For the ear only while the same words stand in the list, where the card was. */}
        <div role="status" ref={goneAbove === null ? goneBox : undefined} className={gone && goneAbove === null ? cx('flex flex-col gap-3', SAID_ROOM) : 'sr-only'}>
          {goneWords}
        </div>
        {clearing.dialog}
        {!hunt.running && hunt.message && (
          <div>
            <Banner
              tone={hunt.failed ? 'failure' : 'info'}
              icon={hunt.failed ? TriangleAlert : Check}
              action={
                <Link
                  to="history"
                  className="inline-flex min-h-10 items-center rounded-pill bg-card-nested px-5 no-underline type-button hover:brightness-95"
                >
                  {strings.hunt.seeReport}
                </Link>
              }
            >
              {hunt.message}
            </Banner>
          </div>
        )}

        {/* FRD §10.2: a hunt that stopped partway, found on open (FR-4.15). */}
        {interruptedHunt && !hunt.running && (
          <div role="status">
            <Banner
              tone="warning"
              icon={TriangleAlert}
              action={
                <div className="flex flex-wrap gap-2">
                  <Button variant="primary" onClick={() => actions.settleInterrupted(true)} disabled={!canHunt || offline || !capOk}>
                    {t.interrupted.runAgain}
                  </Button>
                  <Button onClick={() => actions.settleInterrupted(false)}>{t.interrupted.dismiss}</Button>
                </div>
              }
            >
              <span className="flex flex-col gap-1">
                <span>{t.interrupted.body(interruptedHunt.leads.length, interruptedHunt.chargedUsd === null ? null : usd(interruptedHunt.chargedUsd))}</span>
                <span className="text-ink-2 type-small">{t.interrupted.note}</span>
              </span>
            </Banner>
          </div>
        )}

        {backupDue !== null && (
          <Banner
            icon={HardDrive}
            action={
              <Link
                to="data"
                className="inline-flex min-h-10 items-center rounded-pill bg-card-nested px-5 no-underline type-button hover:brightness-95"
              >
                {strings.data.backup.reminderAction}
              </Link>
            }
          >
            {backupDue === 'never' ? strings.data.backup.reminderNever : strings.data.backup.reminder(backupDue)}
          </Banner>
        )}

        {sampleMode && (
          <Banner icon={FlaskConical} action={<Button onClick={actions.clearSampleData}>{t.clearSample}</Button>}>
            {t.sampleBanner}
          </Banner>
        )}

        {empty === 'noProfile' && (
          <EmptyState
            title={t.empty.noProfile.title}
            body={t.empty.noProfile.body}
            action={
              <div className="flex flex-wrap justify-center gap-2">
                <Link
                  to="profile"
                  className="inline-flex min-h-10 items-center rounded-pill bg-card-nested px-5 no-underline type-button hover:brightness-95"
                >
                  {t.empty.noProfile.action}
                </Link>
                <Button variant="quiet" onClick={actions.startSampleMode}>
                  {t.empty.noProfile.sample}
                </Button>
              </div>
            }
          />
        )}
        {empty === 'first' && (
          <EmptyState
            title={t.empty.first.title}
            body={t.empty.first.body}
            action={
              <div className="flex flex-wrap justify-center gap-2">
                <Link
                  to="settings"
                  className="inline-flex min-h-10 items-center rounded-pill bg-card-nested px-5 no-underline type-button hover:brightness-95"
                >
                  {t.empty.first.settings}
                </Link>
                <Button variant="quiet" onClick={actions.startSampleMode}>
                  {t.empty.first.action}
                </Button>
              </div>
            }
          />
        )}
        {empty === 'nothingYet' && !hunt.running && (
          <EmptyState
            title={t.empty.nothingYet.title}
            body={t.empty.nothingYet.body}
            action={
              <Link
                to="profile"
                className="inline-flex min-h-10 items-center rounded-pill bg-card-nested px-5 no-underline type-button hover:brightness-95"
              >
                {t.empty.nothingYet.action}
              </Link>
            }
          />
        )}
        {empty === 'readyToHunt' && !hunt.running && (
          <EmptyState title={t.empty.readyToHunt.title} body={t.empty.readyToHunt.body} />
        )}
        {empty === 'sampleReady' && !hunt.running && (
          <EmptyState title={t.empty.sampleReady.title} body={t.empty.sampleReady.body} />
        )}
        {empty === 'done' && !hunt.running && (
          <EmptyState
            title={t.empty.done.title}
            body={doneToday > 0 ? t.empty.done.body(list.done.emailed, list.done.followups) : undefined}
            action={
              <Link
                to="board"
                className="inline-flex min-h-10 items-center rounded-pill bg-card-nested px-5 no-underline type-button hover:brightness-95"
              >
                {t.empty.done.action}
              </Link>
            }
          />
        )}

        {list.entries.length > 0 && shown.length === 0 && (
          <EmptyState
            title={t.empty.filtered.title}
            action={<Button onClick={() => setFilter('all')}>{t.empty.filtered.action}</Button>}
          />
        )}

        {shown.length > 0 && (
          <ol ref={cards} className="flex flex-col gap-gutter">
            {shown.map((entry) => (
              <li
                key={entry.lead.key}
                onFocus={() => (focusedCard.current = entry.lead.key)}
                onBlur={(event) => {
                  if (focusLeft(event.target, document.activeElement)) focusedCard.current = null;
                }}
                className="flex flex-col gap-gutter"
              >
                {/* Inside the next card's own item, so the list keeps its count and that card is never made again. */}
                {goneAbove === entry.lead.key && (
                  <div ref={goneBox} aria-hidden="true" className={cx('flex flex-col gap-3', SAID_ROOM)}>
                    {goneWords}
                  </div>
                )}
                <LeadCard
                  lead={entry.lead}
                  reason={entry.reason}
                  onOutcome={(outcome) => {
                    const taken = outcomeForToday(entry.lead.key, outcome, drawnKeys.current);
                    if (taken) show(entry.lead.key, taken);
                  }}
                  onOffer={clearing.offer}
                />
              </li>
            ))}
          </ol>
        )}

        {list.leftOut > 0 && filter === 'all' && <p className="px-2 text-ink-2 type-small">{t.leftOut(list.leftOut)}</p>}
      </div>
    </div>
  );
}
