// Skills, links and details on the Bank screen's Import tab, from a CV (FR-11.5,
// part 2a, FRD D31) or the saved profile (part 2b, FRD D32): one card each per
// source, after a CV's role cards. Nothing reaches the bank without the user's
// word: each row is kept or dropped, with nothing preselected, and a kept skill
// needs its group, which a CV's label may have filled in and the user can
// change. Held rows (the bank has them already) are shown apart, with no
// control, and never added. When an add is refused because another card or tab
// added one of its rows since, the rows are marked held again against the
// newest bank and the user adds the rest. A card's refusal is kept by the
// screen (`held`), so one that lands while another tab shows is there on the way
// back; it goes at the user's next change to a row, as a suggestion card's does.
// The rows' own updates leave it, since an add may change them as it refuses.

import { Copy, Plus } from 'lucide-react';
import { useId } from 'react';
import { ChoicePills, TextField } from '@/components/fields';
import { Select } from '@/components/Select';
import { Button, Card, cx, Eyebrow } from '@/components/ui';
import { SKILL_GROUPS, type Bank, type SkillGroup } from '@/core/bank';
import { addPersonLinks, setPersonDetails, type EditResult } from '@/core/bank-edit';
import { addSkills } from '@/core/cv-import';
import {
  addOrRemark,
  detailsToSet,
  linksToAdd,
  remadeDetails,
  skillsToAdd,
  type CardAdd,
  type DetailRow,
  type ImportExtras,
  type ImportSource,
  type LinkRow,
  type RowDecision,
  type SkillRow,
} from '../bank-screen';
import { strings } from '../strings';
import { useEdit, type ProblemStore } from './BankEdit';

const im = strings.bank.import;
const sk = im.cvSkills;
const ln = im.cvLinks;
const pr = im.profile;
const dt = pr.details;
const groups = strings.bank.edit.groups;

type Done = (message: string, saved: boolean) => void;
/**
 * A card's rows changed by an update of the rows held then. The controls change nothing while the card's add runs: the
 * card goes with it, and so would a choice made meanwhile.
 */
type Update<Row> = (update: (rows: Row[]) => Row[]) => void;

/** The rows that would be added once every one is decided: not held and not dropped. */
const toCount = (rows: readonly { held: boolean; decision: RowDecision }[]) => rows.filter((row) => !row.held && row.decision !== 'drop').length;

/** A card's eyebrow: the CV's file name, or "Your profile". */
const sourceName = (source: ImportSource) => (source.kind === 'cv' ? source.file : dt.profile);

function Held({ title, names }: { title: string; names: string[] }) {
  if (names.length === 0) return null;
  return (
    <div className="flex flex-col gap-2">
      <h4 className="flex items-center gap-1.5 text-ink-2 type-small">
        <Copy size={14} strokeWidth={1.75} aria-hidden className="shrink-0" />
        {title}
      </h4>
      <ul className="flex flex-wrap gap-2">
        {names.map((name) => (
          <li key={name} className="rounded-pill bg-background px-3 py-1 type-data">
            {name}
          </li>
        ))}
      </ul>
    </div>
  );
}

function CardHead({ id, source, title, body }: { id: string; source: ImportSource; title: string; body: string }) {
  return (
    <div className="flex flex-col gap-1">
      <Eyebrow>{sourceName(source)}</Eyebrow>
      <h3 id={`${id}-title`} className="type-card-title">
        {title}
      </h3>
      <p className="max-w-[68ch] text-ink-2 type-body">{body}</p>
    </div>
  );
}

interface CardProps {
  extras: ImportExtras;
  adding: CardAdd;
  /** This card's refusal, kept by the screen: the card goes when the tab is left, and an add may be refused then. */
  held: ProblemStore;
  onDone: Done;
}

/**
 * An add on the newest bank, by `addOrRemark` (app/bank-screen.ts): a row taken since is marked held. Whether one runs
 * is read from `adding`, which Bank holds, since useEdit's own flag goes with the card when the tab is left.
 */
function useAdd<Row extends SkillRow | LinkRow>(
  rows: readonly Row[],
  adding: CardAdd,
  held: ProblemStore,
  onChange: Update<Row>,
  onDone: Done,
  taken: 'skill-taken' | 'link-taken',
) {
  const { run, reason, refuse } = useEdit(held);
  const add = (change: (bank: Bank) => EditResult) => adding.run(() => addOrRemark({ run, rows, change, taken, onChange, onDone, refuse }));
  return { add, reason, refuse };
}

export function CvSkillsCard({ extras, adding, held, onChange, onDone }: CardProps & { onChange: Update<SkillRow> }) {
  const id = useId();
  const rows = extras.skills;
  const { add: run, reason, refuse } = useAdd(rows, adding, held, onChange, onDone, 'skill-taken');
  const open = rows.map((row, index) => ({ row, index })).filter(({ row }) => !row.held);
  const left = open.filter(({ row }) => row.decision === null).length;
  const changeRows: Update<SkillRow> = (update) => {
    if (adding.busy) return;
    held.clear();
    onChange(update);
  };
  const set = (index: number, change: Partial<SkillRow>) => changeRows((current) => current.map((row, at) => (at === index ? { ...row, ...change } : row)));
  const fromCv = extras.source.kind === 'cv';

  const add = async () => {
    const ready = skillsToAdd(rows);
    if (ready.kind !== 'ok') return refuse(ready.kind === 'undecided' ? sk.left(ready.count) : ready.kind === 'no-group' ? sk.noGroup(ready.count) : sk.noneKept);
    const result = await run((current) => addSkills(current, ready.rows));
    if (result?.kind !== 'ok') return;
    const changed = (result as { applicationsChanged?: number }).applicationsChanged ?? 0;
    onDone([sk.added(ready.rows.length), changed > 0 ? strings.bank.skills.requirementsChanged(changed) : ''].filter(Boolean).join(' '), true);
  };

  return (
    <Card as="article" aria-labelledby={`${id}-title`} className="flex flex-col gap-5">
      <CardHead
        id={id}
        source={extras.source}
        title={extras.source.kind === 'cv' ? sk.title(extras.source.file) : pr.skillsTitle}
        body={fromCv ? sk.body : pr.skillsBody}
      />
      {left > 0 && (
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-ink-2 type-small">{sk.left(left)}</span>
          <Button variant="quiet" onClick={() => changeRows((current) => current.map((row) => (row.held ? row : { ...row, decision: row.decision ?? 'keep' })))}>
            {im.keepRest}
          </Button>
        </div>
      )}
      <ol className="flex flex-col gap-3">
        {open.map(({ row, index }) => (
          <li key={index} className="flex flex-col gap-3 rounded-tile bg-background p-4">
            <p className={cx('type-data', row.decision === 'drop' && 'text-ink-2 line-through')}>{row.name}</p>
            <div className="flex flex-col gap-3">
              <ChoicePills
                label={sk.skillLabel(row.name)}
                name={`${id}-skill-${index}`}
                options={['keep', 'drop'] as const}
                labels={sk.decisions}
                value={row.decision ?? ('' as 'keep')}
                onChange={(decision) => set(index, { decision })}
              />
              {row.decision !== 'drop' && (
                <div className="flex flex-col gap-1.5">
                  <label htmlFor={`${id}-group-${index}`} className="type-body-strong">
                    {strings.bank.edit.group}
                  </label>
                  <Select<SkillGroup | ''>
                    id={`${id}-group-${index}`}
                    label={sk.groupLabel(row.name)}
                    value={row.group ?? ''}
                    options={[{ value: '', label: sk.pickGroup }, ...SKILL_GROUPS.map((value) => ({ value, label: groups[value] }))]}
                    onChange={(group) => set(index, { group: group === '' ? null : group })}
                    className="w-44"
                  />
                </div>
              )}
            </div>
          </li>
        ))}
      </ol>
      <Held title={sk.held} names={rows.filter((row) => row.held).map((row) => row.name)} />
      {reason}
      <div className="flex flex-wrap items-center gap-2">
        <Button icon={Plus} disabled={adding.busy} onClick={() => void add()}>
          {sk.add(toCount(rows))}
        </Button>
        <Button variant="quiet" disabled={adding.busy} onClick={() => onDone(extras.source.kind === 'cv' ? sk.skipped(extras.source.file) : pr.skillsSkipped, false)}>
          {sk.skip}
        </Button>
      </div>
    </Card>
  );
}

export function CvLinksCard({ extras, adding, held, onChange, onDone }: CardProps & { onChange: Update<LinkRow> }) {
  const id = useId();
  const rows = extras.links;
  const { add: run, reason, refuse } = useAdd(rows, adding, held, onChange, onDone, 'link-taken');
  const open = rows.map((row, index) => ({ row, index })).filter(({ row }) => !row.held);
  const left = open.filter(({ row }) => row.decision === null).length;
  const changeRows: Update<LinkRow> = (update) => {
    if (adding.busy) return;
    held.clear();
    onChange(update);
  };
  const set = (index: number, change: Partial<LinkRow>) => changeRows((current) => current.map((row, at) => (at === index ? { ...row, ...change } : row)));
  const fromCv = extras.source.kind === 'cv';

  const add = async () => {
    const ready = linksToAdd(rows);
    if (ready.kind !== 'ok') return refuse(ready.kind === 'undecided' ? ln.left(ready.count) : ln.noneKept);
    const result = await run((current) => addPersonLinks(current, ready.rows));
    if (result?.kind !== 'ok') return;
    onDone(ln.added(ready.rows.length), true);
  };

  return (
    <Card as="article" aria-labelledby={`${id}-title`} className="flex flex-col gap-5">
      <CardHead
        id={id}
        source={extras.source}
        title={extras.source.kind === 'cv' ? ln.title(extras.source.file) : pr.linksTitle}
        body={fromCv ? ln.body : pr.linksBody}
      />
      {left > 0 && (
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-ink-2 type-small">{ln.left(left)}</span>
          <Button variant="quiet" onClick={() => changeRows((current) => current.map((row) => (row.held ? row : { ...row, decision: row.decision ?? 'keep' })))}>
            {im.keepRest}
          </Button>
        </div>
      )}
      <ol className="flex flex-col gap-3">
        {open.map(({ row, index }) => (
          <li key={index} className="flex flex-col gap-3 rounded-tile bg-background p-4">
            {/* The address as text, never a live link: it is the file's data. */}
            <p className={cx('break-all type-data', row.decision === 'drop' && 'text-ink-2 line-through')}>{row.url}</p>
            <ChoicePills
              label={ln.linkLabel(row.show || row.url)}
              name={`${id}-link-${index}`}
              options={['keep', 'drop'] as const}
              labels={ln.decisions}
              value={row.decision ?? ('' as 'keep')}
              onChange={(decision) => set(index, { decision })}
            />
            {row.decision !== 'drop' && (
              <div className="grid gap-4 sm:grid-cols-2">
                <TextField readOnly={adding.busy} label={ln.label} value={row.label} onChange={(label) => set(index, { label })} />
                <TextField readOnly={adding.busy} label={ln.show} value={row.show} onChange={(show) => set(index, { show })} />
              </div>
            )}
          </li>
        ))}
      </ol>
      <Held title={ln.held} names={rows.filter((row) => row.held).map((row) => row.show || row.url)} />
      {reason}
      <div className="flex flex-wrap items-center gap-2">
        <Button icon={Plus} disabled={adding.busy} onClick={() => void add()}>
          {ln.add(toCount(rows))}
        </Button>
        <Button variant="quiet" disabled={adding.busy} onClick={() => onDone(extras.source.kind === 'cv' ? ln.skipped(extras.source.file) : pr.linksSkipped, false)}>
          {ln.skip}
        </Button>
      </div>
    </Card>
  );
}

/**
 * The profile's place and time zone where they differ from the bank's (part 2b, FR-11.7): both values shown, nothing
 * picked. A save sets each over exactly the value its row showed; when the bank's changed since, nothing is saved and
 * the rows are made again from the newest bank, or the card closes when nothing is left to pick.
 */
export function ProfileDetailsCard({ extras, adding, held, onChange, onDone }: CardProps & { onChange: (rows: DetailRow[]) => void }) {
  const id = useId();
  const { run, reason, refuse } = useEdit(held);
  const rows = extras.details;
  const left = rows.filter((row) => row.decision === null).length;

  const save = async () => {
    const ready = detailsToSet(rows);
    if (ready.kind !== 'ok') return refuse(ready.kind === 'undecided' ? dt.left(ready.count) : dt.noneKept);
    let newest = null as Bank | null;
    const result = await adding.run(() =>
      run((current) => {
        const applied = setPersonDetails(current, ready.changes);
        newest = applied.kind === 'invalid' && applied.code === 'moved' ? current : null;
        return applied;
      }),
    );
    if (result === null && newest) {
      const again = remadeDetails(rows, newest);
      if (again.length === 0) return onDone(dt.held, false);
      // useEdit has said why: the rows now show the bank as it is, to decide again.
      onChange(again);
      return;
    }
    if (result?.kind !== 'ok') return;
    onDone(dt.saved(result.count ?? 0), true);
  };

  return (
    <Card as="article" aria-labelledby={`${id}-title`} className="flex flex-col gap-5">
      <CardHead id={id} source={extras.source} title={dt.title} body={dt.body} />
      {left > 0 && <span className="text-ink-2 type-small">{dt.left(left)}</span>}
      <ol className="flex flex-col gap-3">
        {rows.map((row, index) => {
          const labels = row.bank ? dt.replace : dt.add;
          return (
            <li key={row.field} className="flex flex-col gap-3 rounded-tile bg-background p-4">
              <h4 className="type-body-strong">{dt.fields[row.field]}</h4>
              <dl className="grid gap-3 sm:grid-cols-2">
                <div className="flex flex-col gap-1">
                  <dt className="text-ink-2 type-small">{dt.profile}</dt>
                  <dd className="type-data">{row.profile}</dd>
                </div>
                <div className="flex flex-col gap-1">
                  <dt className="text-ink-2 type-small">{dt.bank}</dt>
                  <dd className={cx('type-data', !row.bank && 'text-ink-2')}>{row.bank || dt.notSet}</dd>
                </div>
              </dl>
              <ChoicePills
                label={dt.choiceLabel(dt.fields[row.field])}
                name={`${id}-detail-${row.field}`}
                options={['use', 'keep'] as const}
                labels={labels}
                value={row.decision ?? ('' as 'use')}
                onChange={(decision) => {
                  if (adding.busy) return;
                  held.clear();
                  onChange(rows.map((known, at) => (at === index ? { ...known, decision } : known)));
                }}
              />
            </li>
          );
        })}
      </ol>
      {reason}
      <div className="flex flex-wrap items-center gap-2">
        <Button icon={Plus} disabled={adding.busy} onClick={() => void save()}>
          {dt.save}
        </Button>
        <Button variant="quiet" disabled={adding.busy} onClick={() => onDone(dt.skipped, false)}>
          {dt.skip}
        </Button>
      </div>
    </Card>
  );
}
