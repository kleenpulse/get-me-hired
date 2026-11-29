import { describe, expect, it } from 'vitest';
import { emptyProfile, type Profile } from '@/core/profile';
import type { ProfileDraft } from '@/core/profile-draft';
import { writeZip } from '@/core/zip';
import { spendRecords } from './cap';
import { addExtraSpend, emptyData, withDefaults, type AppData } from './data';
import { MAX_CV_BYTES, mergeDraft, readCvFile } from './cv-file';

// An invented person.
const DRAFT: ProfileDraft = {
  roles: ['Senior Frontend Engineer', 'Product Designer'],
  skills: ['TypeScript', 'react', 'Figma'],
  location: 'Lisbon, Portugal',
  timeZone: 'WET',
  proofLinks: [
    { url: 'https://tilework.example/', line: 'Tilework — a tile layout planner' },
    { url: 'https://github.com/adaquill', line: '' },
  ],
  background: ['Won the Harbour Maps hack week first prize, 2021.'],
  leftOut: {},
  truncated: false,
};

describe('adding a draft to the form (FR-3.1, FR-3.2)', () => {
  it('fills an empty form and counts what it added', () => {
    const { profile, added } = mergeDraft(emptyProfile(), DRAFT);
    expect(profile.roles).toEqual(DRAFT.roles);
    expect(profile.location).toBe('Lisbon, Portugal');
    expect(profile.proofLinks).toHaveLength(2);
    expect(added).toEqual({ roles: 2, skills: 3, background: 1, proofLinks: 2, location: 1, timeZone: 1 });
  });

  it('never changes what the user typed', () => {
    const typed: Profile = {
      ...emptyProfile(),
      roles: ['Design engineer'],
      skills: ['React'],
      location: 'Porto',
      floor: '€50k a year',
      proofLinks: [{ url: 'http://www.tilework.example', line: 'My own words' }],
    };
    const { profile, added } = mergeDraft(typed, DRAFT);
    expect(profile.roles).toEqual(['Design engineer', 'Senior Frontend Engineer', 'Product Designer']);
    // "react" is already there as "React".
    expect(profile.skills).toEqual(['React', 'TypeScript', 'Figma']);
    expect(profile.location).toBe('Porto');
    expect(profile.floor).toBe('€50k a year');
    // The same link with http, www and no trailing slash isn't added twice, and its line stays the user's.
    expect(profile.proofLinks).toEqual([{ url: 'http://www.tilework.example', line: 'My own words' }, DRAFT.proofLinks[1]]);
    expect(added).toEqual({ roles: 2, skills: 2, background: 1, proofLinks: 1, timeZone: 1 });
  });

  it('adds nothing a second time', () => {
    const once = mergeDraft(emptyProfile(), DRAFT).profile;
    const twice = mergeDraft(once, DRAFT);
    expect(twice.profile).toEqual(once);
    expect(twice.added).toEqual({});
  });
});

describe('reading the picked file (AC-3.1)', () => {
  const encode = (text: string) => new TextEncoder().encode(text);
  const docx = () =>
    writeZip([{ name: 'word/document.xml', data: encode('<w:p><w:r><w:t>Ada Quill, Senior Frontend Engineer</w:t></w:r></w:p>') }]);

  it('reads a Word file', async () => {
    const read = await readCvFile(new File([new Uint8Array(docx())], 'ada-quill.docx'));
    expect(read).toEqual({ kind: 'ok', document: { text: 'Ada Quill, Senior Frontend Engineer', links: [] } });
  });

  it('says a PDF cannot be read yet, and refuses other files and big ones', async () => {
    expect(await readCvFile(new File(['%PDF-1.7'], 'cv.pdf', { type: 'application/pdf' }))).toEqual({ kind: 'pdf' });
    expect(await readCvFile(new File(['plain text'], 'cv.docx'))).toEqual({ kind: 'not-word' });
    const big = new File([new Uint8Array(MAX_CV_BYTES + 1)], 'big.docx');
    expect(await readCvFile(big)).toEqual({ kind: 'too-big' });
  });
});

describe('what a draft costs, toward the monthly cap (FR-10.2)', () => {
  it('counts drafts this month with the runs, and keeps only this month’s', () => {
    let data: AppData = addExtraSpend(emptyData(), { date: '2026-10-31', sample: false, listCost: 0.5, unreported: 0 });
    data = addExtraSpend(data, { date: '2026-11-02', sample: false, listCost: 0.01, unreported: 0 });
    data = addExtraSpend(data, { date: '2026-11-30', sample: false, listCost: 0.02, unreported: 1 });
    expect(data.extraSpend).toEqual([
      { date: '2026-11-02', sample: false, listCost: 0.01, unreported: 0 },
      { date: '2026-11-30', sample: false, listCost: 0.02, unreported: 1 },
    ]);
    expect(spendRecords(data)).toEqual(data.extraSpend);
  });

  it('drops a saved entry it can’t read', () => {
    const saved = {
      ...emptyData(),
      extraSpend: [{ date: '2026-11-02', sample: false, listCost: 0.01 }, { date: '2026-11-02', sample: true, listCost: 0 }, { listCost: -1 }, 'x'],
    } as unknown as AppData;
    expect(withDefaults(saved).extraSpend).toEqual([{ date: '2026-11-02', sample: false, listCost: 0.01 }]);
  });
});
