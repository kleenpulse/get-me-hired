// A CV's skills and links on the Bank screen's Import tab (FR-11.5, part 2a,
// FRD D31): one card each per CV, after its role cards. Nothing reaches the
// bank without the user's word: each row is kept or dropped, with nothing
// preselected, and a kept skill needs its group, which a CV's label may have
// filled in and the user can change. Held rows (the bank has them already) are
// shown apart, with no control, and never added.

import { Copy, Plus } from 'lucide-react';
import { useId } from 'react';
import { ChoicePills, TextField } from '@/components/fields';
import { Select } from '@/components/Select';
import { Button, Card, cx, Eyebrow } from '@/components/ui';
import { SKILL_GROUPS, type SkillGroup } from '@/core/bank';
import { addPersonLinks } from '@/core/bank-edit';
import { addSkills } from '@/core/cv-import';
import { linksToAdd, skillsToAdd, type CvExtras, type LinkRow, type RowDecision, type SkillRow } from '../bank-screen';
import { strings } from '../strings';
import { useEdit } from './BankEdit';

const im = strings.bank.import;
const sk = im.cvSkills;
const ln = im.cvLinks;
const groups = strings.bank.edit.groups;

type Done = (message: string, saved: boolean) => void;

/** The rows that would be added once every one is decided: not held and not dropped. */
const toCount = (rows: readonly { held: boolean; decision: RowDecision }[]) => rows.filter((row) => !row.held && row.decision !== 'drop').length;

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

export function CvSkillsCard({ extras, onChange, onDone }: { extras: CvExtras; onChange: (rows: SkillRow[]) => void; onDone: Done }) {
  const id = useId();
  const { run, busy, reason, refuse } = useEdit();
  const rows = extras.skills;
  const open = rows.map((row, index) => ({ row, index })).filter(({ row }) => !row.held);
  const left = open.filter(({ row }) => row.decision === null).length;
  const set = (index: number, change: Partial<SkillRow>) => onChange(rows.map((row, at) => (at === index ? { ...row, ...change } : row)));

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
      <div className="flex flex-col gap-1">
        <Eyebrow>{extras.file}</Eyebrow>
        <h3 id={`${id}-title`} className="type-card-title">
          {sk.title(extras.file)}
        </h3>
        <p className="max-w-[68ch] text-ink-2 type-body">{sk.body}</p>
      </div>
      {left > 0 && (
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-ink-2 type-small">{sk.left(left)}</span>
          <Button variant="quiet" onClick={() => onChange(rows.map((row) => (row.held ? row : { ...row, decision: row.decision ?? 'keep' })))}>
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
        <Button icon={Plus} disabled={busy} onClick={() => void add()}>
          {sk.add(toCount(rows))}
        </Button>
        <Button variant="quiet" onClick={() => onDone(sk.skipped(extras.file), false)}>
          {sk.skip}
        </Button>
      </div>
    </Card>
  );
}

export function CvLinksCard({ extras, onChange, onDone }: { extras: CvExtras; onChange: (rows: LinkRow[]) => void; onDone: Done }) {
  const id = useId();
  const { run, busy, reason, refuse } = useEdit();
  const rows = extras.links;
  const open = rows.map((row, index) => ({ row, index })).filter(({ row }) => !row.held);
  const left = open.filter(({ row }) => row.decision === null).length;
  const set = (index: number, change: Partial<LinkRow>) => onChange(rows.map((row, at) => (at === index ? { ...row, ...change } : row)));

  const add = async () => {
    const ready = linksToAdd(rows);
    if (ready.kind !== 'ok') return refuse(ready.kind === 'undecided' ? ln.left(ready.count) : ln.noneKept);
    const result = await run((current) => addPersonLinks(current, ready.rows));
    if (result?.kind !== 'ok') return;
    onDone(ln.added(ready.rows.length), true);
  };

  return (
    <Card as="article" aria-labelledby={`${id}-title`} className="flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <Eyebrow>{extras.file}</Eyebrow>
        <h3 id={`${id}-title`} className="type-card-title">
          {ln.title(extras.file)}
        </h3>
        <p className="max-w-[68ch] text-ink-2 type-body">{ln.body}</p>
      </div>
      {left > 0 && (
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-ink-2 type-small">{ln.left(left)}</span>
          <Button variant="quiet" onClick={() => onChange(rows.map((row) => (row.held ? row : { ...row, decision: row.decision ?? 'keep' })))}>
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
                <TextField label={ln.label} value={row.label} onChange={(label) => set(index, { label })} />
                <TextField label={ln.show} value={row.show} onChange={(show) => set(index, { show })} />
              </div>
            )}
          </li>
        ))}
      </ol>
      <Held title={ln.held} names={rows.filter((row) => row.held).map((row) => row.show || row.url)} />
      {reason}
      <div className="flex flex-wrap items-center gap-2">
        <Button icon={Plus} disabled={busy} onClick={() => void add()}>
          {ln.add(toCount(rows))}
        </Button>
        <Button variant="quiet" onClick={() => onDone(ln.skipped(extras.file), false)}>
          {ln.skip}
        </Button>
      </div>
    </Card>
  );
}
