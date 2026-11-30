// Clearing the copies in a linked folder that still hold a deleted person (FR-9.5, FRD D24): only the approved
// copied files, inside our complete day folders, one file at a time, never recursive; the folder's own files named.

import { describe, expect, it } from 'vitest';
import { memFolder } from '@/fixtures/mem-folder';
import { writeCsv } from '@/core/csv';
import { LEADS_CSV_HEADER } from '@/core/leads-csv';
import { buildSampleFinds } from '@/core/sample-leads';
import type { PersonToFind } from '@/core/person-in-files';
import { emptyData, type AppData } from './data';
import { deletePerson } from './erase';
import { backupFiles, mergeBackup } from './backup';
import { clearCopies, heldByThisBrowser, scanForPerson, type PersonScan } from './folder-clear';
import { pruneBackups, writeFolder } from './folder-write';

const enc = (text: string) => new TextEncoder().encode(text);
const ana: PersonToFind = { name: 'Ana Okoro', addresses: ['ana@okoro.example'], byName: true };
const B = '.get-me-hired/backups';

/** Every removeEntry this flow makes must name one file and never ask for recursive: the test fails otherwise (P5). */
const strictFolder = (files: Map<string, Uint8Array>) => {
  const removed: string[] = [];
  const made = memFolder(files, {
    onRemove: (path, recursive, isDirectory) => {
      if (recursive || isDirectory) throw new Error(`removeEntry on ${path}: recursive ${recursive}, folder ${isDirectory}`);
      removed.push(path);
    },
  });
  return { ...made, removed };
};

const seeded = () =>
  new Map<string, Uint8Array>([
    // The folder's own files: an old report and a row kept as written still name her.
    ['leads.csv', enc(writeCsv([['company', 'person'], ['Kettle', 'Ana Okoro']]))],
    ['runs/2026-11-27.md', enc('# Run\n- Contact: Ana Okoro, founder\n')],
    ['profile.md', enc('# Profile\n')],
    // A complete day folder that holds her in several kinds of file.
    [`${B}/2026-11-28/.complete`, enc('')],
    [`${B}/2026-11-28/leads.csv`, enc(writeCsv([['company', 'person'], ['Kettle', 'Ana Okoro']]))],
    [`${B}/2026-11-28/leads-a1b2c3d4.csv`, enc(writeCsv([['email'], ['ana@okoro.example']]))],
    [`${B}/2026-11-28/get-me-hired.json`, enc('{"format_version":2}')],
    [`${B}/2026-11-28/profile.md`, enc('Met Ana Okoro at a meetup.')],
    [`${B}/2026-11-28/bank.json`, enc('{"version":1}')],
    [`${B}/2026-11-28/runs/2026-11-27.md`, enc('- Contact: Ana Okoro')],
    [`${B}/2026-11-28/applications/2026-11-20-kettle-engineer/posting.md`, enc('Write to ana@okoro.example')],
    // A file the user put in a day folder: never touched, even though it names her.
    [`${B}/2026-11-28/notes.txt`, enc('Ana Okoro')],
    // A complete day without her.
    [`${B}/2026-11-29/.complete`, enc('')],
    [`${B}/2026-11-29/leads.csv`, enc(writeCsv([['company'], ['Kettle']]))],
    // An incomplete day, an oddly named folder, a loose file in backups/, and a folder outside backups/.
    [`${B}/2026-11-30/leads.csv`, enc('Ana Okoro')],
    [`${B}/old-stuff/.complete`, enc('')],
    [`${B}/old-stuff/leads.csv`, enc('Ana Okoro')],
    [`${B}/loose.csv`, enc('Ana Okoro')],
    ['.get-me-hired/other/leads.csv', enc('Ana Okoro')],
  ]);

const pathsOf = (scan: PersonScan) => scan.copies.map((copy) => `${copy.day}/${copy.path}`);

describe('looking for a deleted person (scanForPerson)', () => {
  it('names the folder\'s own files that hold them, the copies it may delete, and the copies kept by choice', async () => {
    const { folder } = strictFolder(seeded());
    const scan = await scanForPerson(folder, ana);
    if ('problem' in scan) throw new Error('unreadable');
    expect(scan.live.sort()).toEqual(['leads.csv', 'runs/2026-11-27.md']);
    expect(pathsOf(scan)).toEqual([
      '2026-11-28/applications/2026-11-20-kettle-engineer/posting.md',
      '2026-11-28/leads-a1b2c3d4.csv',
      '2026-11-28/leads.csv',
      '2026-11-28/runs/2026-11-27.md',
    ]);
    expect(scan.kept).toEqual(['2026-11-28/profile.md']);
    expect(scan.unreadable).toEqual([]);
  });

  it('names a copy that isn\'t UTF-8 as not checked, and never offers it', async () => {
    const files = seeded();
    files.set(`${B}/2026-11-29/get-me-hired.json`, new Uint8Array([0xff, 0xfe, 0x41, 0x00]));
    const scan = await scanForPerson(strictFolder(files).folder, ana);
    if ('problem' in scan) throw new Error('unreadable');
    expect(scan.unreadable).toEqual(['2026-11-29/get-me-hired.json']);
    expect(pathsOf(scan)).not.toContain('2026-11-29/get-me-hired.json');
  });
});

describe('deleting the confirmed copies (clearCopies)', () => {
  it('deletes only those, one file at a time, and leaves everything else as it was', async () => {
    const files = seeded();
    const before = new Map(files);
    const { folder, removed } = strictFolder(files);
    const scan = await scanForPerson(folder, ana);
    if ('problem' in scan) throw new Error('unreadable');
    const result = await clearCopies(folder, scan.copies);
    expect(result).toEqual({ deleted: pathsOf(scan), changed: [], failed: [] });
    expect(removed.sort()).toEqual(pathsOf(scan).map((path) => `${B}/${path}`).sort());
    for (const [path, bytes] of before) {
      if (removed.includes(path)) expect(files.has(path), path).toBe(false);
      else expect(files.get(path), path).toEqual(bytes);
    }
    // The day folder is still complete, so pruneBackups still counts it and removes it on schedule.
    expect(files.has(`${B}/2026-11-28/.complete`)).toBe(true);
    // pruneBackups removes whole day folders (recursive), so it runs on a plain folder over the same files.
    expect(await pruneBackups(memFolder(files).folder, 1)).toEqual(['2026-11-28']);
  });

  it('leaves a file whose bytes changed since the check, and a day folder that lost .complete (R4)', async () => {
    const files = seeded();
    const { folder } = strictFolder(files);
    const scan = await scanForPerson(folder, ana);
    if ('problem' in scan) throw new Error('unreadable');
    files.set(`${B}/2026-11-28/leads.csv`, enc('Ana Okoro, edited by hand since'));
    const changed = await clearCopies(folder, scan.copies.filter((copy) => copy.path === 'leads.csv'));
    expect(changed).toEqual({ deleted: [], changed: ['2026-11-28/leads.csv'], failed: [] });
    files.delete(`${B}/2026-11-28/.complete`);
    const incomplete = await clearCopies(folder, scan.copies);
    expect(incomplete.deleted).toEqual([]);
    expect(incomplete.changed).toHaveLength(scan.copies.length);
  });

  it('refuses a path the approved list doesn\'t name, even when asked', async () => {
    const files = seeded();
    const { folder } = strictFolder(files);
    const result = await clearCopies(folder, [{ day: '2026-11-28', path: 'profile.md', hash: '' }, { day: '2026-11-28', path: 'notes.txt', hash: '' }]);
    expect(result.deleted).toEqual([]);
    expect(files.has(`${B}/2026-11-28/profile.md`) && files.has(`${B}/2026-11-28/notes.txt`)).toBe(true);
  });
});

describe('the whole flow after a real delete: Save first, then scan, clear, and Save again the same day (R1, R6, P4)', () => {
  const NOW = new Date('2026-11-15T12:00:00Z');
  const lead = { ...buildSampleFinds(NOW).community[0]!, sample: false };
  const gus = lead.people[0]!;
  const person: PersonToFind = { name: gus.name, addresses: gus.contacts.filter((contact) => contact.method === 'email').map((contact) => contact.value), byName: true };
  const withLead: AppData = { ...emptyData(), leads: [lead] };
  const without = deletePerson(withLead, lead.key, 0, gus.name)!;

  it('clean live files: after the flow, a Save the same day leaves no copy holding the person', async () => {
    const files = new Map<string, Uint8Array>();
    const { folder } = strictFolder(files);
    expect((await writeFolder(folder, withLead, '2026-11-14')).ok).toBe(true);
    // The delete, then the flow's own Save: today's first copy takes the old files, which name him.
    expect((await writeFolder(folder, without, '2026-11-15')).ok).toBe(true);
    const scan = await scanForPerson(folder, person);
    if ('problem' in scan) throw new Error('unreadable');
    expect(scan.live).toEqual([]);
    expect(pathsOf(scan).some((path) => path.startsWith('2026-11-15/'))).toBe(true);
    await clearCopies(folder, scan.copies);
    expect((await writeFolder(folder, { ...without, settings: { ...without.settings, dailyTarget: 12 } }, '2026-11-15')).ok).toBe(true);
    const after = await scanForPerson(folder, person);
    if ('problem' in after) throw new Error('unreadable');
    expect(after).toEqual({ live: [], copies: [], kept: [], unreadable: [] });
  });

  it('a row kept as written still names him: the scan says so, and a later Save copies it again, as told', async () => {
    const files = new Map<string, Uint8Array>();
    const { folder } = strictFolder(files);
    expect((await writeFolder(folder, withLead, '2026-11-14')).ok).toBe(true);
    // A row for a lead this browser doesn't hold, naming him: a Save keeps it as written.
    const csv = new TextDecoder().decode(files.get('leads.csv')!);
    const cells = LEADS_CSV_HEADER.map((name) => (name === 'source_url' ? 'https://elsewhere.example/post' : name === 'company' ? 'Elsewhere' : name === 'contacts' ? `${gus.name} <${person.addresses[0]}>` : ''));
    files.set('leads.csv', enc(`${csv}${writeCsv([cells]).split('\n').slice(0, 1).join('\n')}\n`));
    expect((await writeFolder(folder, without, '2026-11-15')).ok).toBe(true);
    const scan = await scanForPerson(folder, person);
    if ('problem' in scan) throw new Error('unreadable');
    expect(scan.live).toContain('leads.csv');
    await clearCopies(folder, scan.copies);
    // A later Save that writes leads.csv copies the folder's current file, kept row and all, into today's folder.
    const more = { ...without, leads: [...without.leads, { ...lead, key: `${lead.key}-2`, company: 'Second Co', people: [] }] };
    expect((await writeFolder(folder, more, '2026-11-15')).ok).toBe(true);
    const after = await scanForPerson(folder, person);
    if ('problem' in after) throw new Error('unreadable');
    expect(pathsOf(after)).toContain('2026-11-15/leads.csv');
  });

  it('a report the folder held and this browser never read comes in with the Save: the browser is named as holding it (review FIX 1)', async () => {
    const files = new Map<string, Uint8Array>();
    const { folder } = strictFolder(files);
    expect((await writeFolder(folder, withLead, '2026-11-14')).ok).toBe(true);
    // Another browser, or the skill, wrote this report; this browser never read it.
    files.set('runs/2026-11-08.md', enc(`# Run 2026-11-08
- Contact: ${gus.name}, CTO
`));
    // The flow's Save, and the merge it runs: the report comes in whole.
    const saved = await writeFolder(folder, without, '2026-11-15');
    if (!saved.ok || !saved.incoming) throw new Error('not saved');
    const browser = mergeBackup(without, saved.incoming, false, false).data;
    expect(heldByThisBrowser(backupFiles(browser), person)).toEqual(['runs/2026-11-08.md']);
    // Before the Save, this browser held nothing that names him.
    expect(heldByThisBrowser(backupFiles(without), person)).toEqual([]);
  });
});

describe('a day folder too big to read whole (review nit)', () => {
  it('is named as not checked, so nothing can say none is left', async () => {
    const files = new Map<string, Uint8Array>([[`${B}/2026-11-28/.complete`, enc('')]]);
    for (let n = 0; n < 5001; n++) files.set(`${B}/2026-11-28/x${n}.txt`, enc(''));
    const scan = await scanForPerson(strictFolder(files).folder, ana);
    if ('problem' in scan) throw new Error('unreadable');
    expect(scan.unreadable).toEqual(['2026-11-28/']);
  });
});
