import { describe, expect, it } from 'vitest';
import { sampleBank } from '@/fixtures/bank';
import { readBank, writeBank, type Bank } from '@/core/bank';
import { addPersonLinks, setPersonDetails, type EditResult } from '@/core/bank-edit';
import { addSkills } from '@/core/cv-import';
import { emptyProfile, type Profile } from '@/core/profile';
import { detailRows, detailsToSet, extrasOpen, linksToAdd, profileExtras, profileHasAny, remadeDetails, remark, skillsToAdd, type ImportExtras } from './bank-screen';
import { strings } from './strings';

// An invented person: Kofi Mensah, .example hosts.
const kofi: Profile = {
  ...emptyProfile(),
  roles: ['Backend engineer'],
  skills: ['Go', 'Blender', 'Haskell'],
  location: 'Abuja, Nigeria',
  timeZone: 'UTC+1',
  proofLinks: [
    { url: 'kofi.example/work', line: 'Rebuilt the checkout' },
    { url: 'https://code.example/kofi-m', line: 'My code' },
  ],
  background: ['Built a payments API at Tidewell'],
};
// Holds Go by another name, a place and no time zone.
const held = (): Bank => ({
  ...sampleBank(),
  skills: [...sampleBank().skills, { name: 'Golang', aliases: ['Go'], group: 'language', factIds: [] }],
  person: { ...sampleBank().person, place: 'Kenya', timeZone: '' },
});
const ok = (result: EditResult): Bank => {
  if (result.kind !== 'ok') throw new Error(result.problem);
  return result.bank;
};

describe('the profile as a bank source (FR-11.5, part 2b)', () => {
  it('suggests its skills, links, place and time zone, nothing decided, what the bank holds apart (AC-11.7)', () => {
    const { extras, allHeld, tooLong } = profileExtras('x0', kofi, held());
    expect([allHeld, tooLong]).toEqual([false, { skills: 0, links: 0, place: false, timeZone: false }]);
    expect(extras?.source).toEqual({ kind: 'profile' });
    expect(extras?.skills).toEqual([
      { name: 'Go', group: null, held: true, decision: null },
      { name: 'Blender', group: null, held: false, decision: null },
      { name: 'Haskell', group: null, held: false, decision: null },
    ]);
    expect(extras?.links).toEqual([
      { url: 'https://kofi.example/work', show: 'kofi.example/work', label: '', held: false, decision: null },
      { url: 'https://code.example/kofi-m', show: 'https://code.example/kofi-m', label: '', held: false, decision: null },
    ]);
    // Neither choice is preselected.
    expect(extras?.details).toEqual([
      { field: 'place', profile: 'Abuja, Nigeria', bank: 'Kenya', decision: null },
      { field: 'timeZone', profile: 'UTC+1', bank: '', decision: null },
    ]);
  });

  it('adds only what the user kept, each over the bank as shown, and the bank reads back (AC-11.7)', () => {
    const extras = profileExtras('x0', kofi, held()).extras as ImportExtras;
    const skills = skillsToAdd(extras.skills.map((row) => (row.held ? row : { ...row, decision: 'keep' as const, group: 'tool' as const })));
    const links = linksToAdd(extras.links.map((row) => ({ ...row, decision: 'keep' as const, label: 'Work' })));
    const details = detailsToSet(extras.details.map((row) => ({ ...row, decision: row.field === 'place' ? ('use' as const) : ('keep' as const) })));
    if (skills.kind !== 'ok' || links.kind !== 'ok' || details.kind !== 'ok') throw new Error('not ready');
    expect(details.changes).toEqual({ place: { from: 'Kenya', to: 'Abuja, Nigeria' } });
    let bank = ok(addSkills(held(), skills.rows));
    bank = ok(addPersonLinks(bank, links.rows));
    bank = ok(setPersonDetails(bank, details.changes));
    expect(bank.skills.find((skill) => skill.name === 'Blender')).toEqual({ name: 'Blender', aliases: [], group: 'tool', factIds: [] });
    expect(bank.person.links.slice(-2)).toEqual([
      { label: 'Work', url: 'https://kofi.example/work', show: 'kofi.example/work' },
      { label: 'Work', url: 'https://code.example/kofi-m', show: 'https://code.example/kofi-m' },
    ]);
    expect([bank.person.place, bank.person.timeZone]).toEqual(['Abuja, Nigeria', '']);
    expect(readBank(writeBank(bank))).toMatchObject({ kind: 'ok' });
    // No role, background line or wish became anything in the bank.
    expect(bank.roles).toEqual(held().roles);
    expect(bank.headlines).toEqual(held().headlines);
  });

  it('starts with no bank as an empty one', () => {
    const { extras } = profileExtras('x0', kofi, null);
    expect(extras?.skills.every((row) => !row.held)).toBe(true);
    expect(extras?.details.map((row) => row.bank)).toEqual(['', '']);
  });

  it('gives a detail row only where the profile has a value the bank does not, case and spacing aside', () => {
    const bank: Bank = { ...sampleBank(), person: { ...sampleBank().person, place: 'abuja,  NIGERIA', timeZone: 'UTC+1' } };
    expect(detailRows({ place: 'Abuja, Nigeria', timeZone: 'UTC+1' }, bank)).toEqual([]);
    expect(detailRows({ place: '', timeZone: 'UTC+2' }, bank)).toEqual([{ field: 'timeZone', profile: 'UTC+2', bank: 'UTC+1', decision: null }]);
  });

  it('says when everything is held, and when the profile gives nothing at all', () => {
    const bank: Bank = {
      ...held(),
      skills: [...held().skills, { name: 'Blender', aliases: [], group: 'tool', factIds: [] }, { name: 'Haskell', aliases: [], group: 'language', factIds: [] }],
      person: {
        ...held().person,
        place: 'Abuja, Nigeria',
        timeZone: 'UTC+1',
        links: [
          { label: '', url: 'http://www.kofi.example/work/', show: '' },
          { label: '', url: 'https://code.example/kofi-m', show: '' },
        ],
      },
    };
    expect(profileExtras('x0', kofi, bank)).toEqual({ extras: null, allHeld: true, tooLong: { skills: 0, links: 0, place: false, timeZone: false } });
    const nothing = { ...emptyProfile(), roles: ['Backend engineer'], floor: '$60k' };
    expect(profileExtras('x0', nothing, bank)).toEqual({ extras: null, allHeld: false, tooLong: { skills: 0, links: 0, place: false, timeZone: false } });
    expect([profileHasAny(nothing), profileHasAny(kofi), profileHasAny(null), profileHasAny({ ...emptyProfile(), timeZone: 'UTC' })]).toEqual([false, true, false, true]);
  });

  it('counts what was left out for its length', () => {
    const long = { ...emptyProfile(), skills: ['x'.repeat(601), 'Go'], proofLinks: [{ url: `https://kofi.example/${'a'.repeat(600)}`, line: '' }] };
    expect(profileExtras('x0', long, null).tooLong).toEqual({ skills: 1, links: 1, place: false, timeZone: false });
  });

  it('gives no row for a place or time zone too long to save, and no all-held note', () => {
    const long = { ...emptyProfile(), location: 'p'.repeat(601), timeZone: 'UTC+1' };
    const found = profileExtras('x0', long, held());
    expect(found.extras?.details).toEqual([{ field: 'timeZone', profile: 'UTC+1', bank: '', decision: null }]);
    expect(found.tooLong).toEqual({ skills: 0, links: 0, place: true, timeZone: false });
    const only = profileExtras('x0', { ...emptyProfile(), location: 'p'.repeat(601) }, held());
    expect([only.extras, only.allHeld]).toEqual([null, false]);
  });
});

describe('the cards after another tab changed the bank', () => {
  it('marks newly held rows apart with their choice cleared, and keeps the other choices', () => {
    const extras = profileExtras('x0', kofi, null).extras as ImportExtras;
    const rows = extras.skills.map((row) => ({ ...row, decision: 'keep' as const, group: 'tool' as const }));
    expect(remark(rows, held())).toEqual([
      { name: 'Go', group: 'tool', held: true, decision: null },
      { name: 'Blender', group: 'tool', held: false, decision: 'keep' },
      { name: 'Haskell', group: 'tool', held: false, decision: 'keep' },
    ]);
    const links = extras.links.map((row) => ({ ...row, decision: 'drop' as const }));
    const bank: Bank = { ...held(), person: { ...held().person, links: [{ label: '', url: 'https://kofi.example/work', show: '' }] } };
    expect(remark(links, bank)).toEqual([{ ...links[0], held: true, decision: null }, links[1]]);
  });

  it('makes detail rows again from the newest bank, choices cleared, and none once the bank holds them', () => {
    const rows = (profileExtras('x0', kofi, held()).extras as ImportExtras).details.map((row) => ({ ...row, decision: 'use' as const }));
    const moved: Bank = { ...held(), person: { ...held().person, place: 'Accra' } };
    expect(remadeDetails(rows, moved)).toEqual([
      { field: 'place', profile: 'Abuja, Nigeria', bank: 'Accra', decision: null },
      { field: 'timeZone', profile: 'UTC+1', bank: '', decision: null },
    ]);
    const settled: Bank = { ...held(), person: { ...held().person, place: 'Abuja, Nigeria', timeZone: 'UTC+1' } };
    const none = remadeDetails(rows, settled);
    expect(none).toEqual([]);
    // With no rows left, the source has nothing to decide here, so the card closes (with the `held` sentence).
    expect(extrasOpen({ skills: [], links: [], details: none })).toBe(false);
    expect(strings.bank.import.profile.details.held).toBe('Your bank holds these details now, so there is nothing left to pick.');
  });

  it('saves details only when every row is decided and one is used', () => {
    const rows = (profileExtras('x0', kofi, held()).extras as ImportExtras).details;
    expect(detailsToSet(rows)).toEqual({ kind: 'undecided', count: 2 });
    expect(detailsToSet(rows.map((row) => ({ ...row, decision: 'keep' as const })))).toEqual({ kind: 'none-kept' });
    expect(detailsToSet(rows.map((row) => ({ ...row, decision: 'use' as const })))).toEqual({
      kind: 'ok',
      changes: { place: { from: 'Kenya', to: 'Abuja, Nigeria' }, timeZone: { from: '', to: 'UTC+1' } },
    });
  });

  it('refuses a detail over a value another tab changed, setting nothing', () => {
    const rows = (profileExtras('x0', kofi, held()).extras as ImportExtras).details.map((row) => ({ ...row, decision: 'use' as const }));
    const plan = detailsToSet(rows);
    if (plan.kind !== 'ok') throw new Error('not ready');
    const moved: Bank = { ...held(), person: { ...held().person, timeZone: 'UTC+0' } };
    expect(setPersonDetails(moved, plan.changes)).toMatchObject({ code: 'moved' });
  });
});

describe('the words', () => {
  it('leaves the CV cards’ words as part 2a had them', () => {
    const im = strings.bank.import;
    expect([im.cvSkills.title('cv.txt'), im.cvSkills.body, im.cvSkills.skipped('cv.txt')]).toEqual([
      'Skills in cv.txt',
      'These are listed in your CV. A skill added here has no facts yet, so it shows as Listed, no proof.',
      'Skipped the skills from cv.txt. Nothing from them was saved.',
    ]);
    expect([im.cvLinks.title('cv.txt'), im.cvLinks.body, im.cvLinks.skipped('cv.txt')]).toEqual([
      'Links in cv.txt',
      'The web addresses your CV holds. Keep only your own: a company’s site is listed too.',
      'Skipped the links from cv.txt. Nothing from them was saved.',
    ]);
  });

  it('words the profile card, its notes and its details', () => {
    const p = strings.bank.import.profile;
    expect(p.tooLongSkills(1)).toBe('1 skill in your profile is too long to be a skill name, so it was left out.');
    expect(p.tooLongLinks(2)).toBe('2 proof links in your profile are too long to keep as links, so they were left out.');
    expect(p.tooLongDetail('place')).toBe('Your profile’s place is too long to keep in your bank, so it was left out.');
    expect(p.tooLongDetail('timeZone')).toBe('Your profile’s time zone is too long to keep in your bank, so it was left out.');
    expect(p.details.left(1)).toBe('1 detail is not decided yet.');
    expect(p.details.saved(2)).toBe('Saved 2 details to your bank.');
    expect(p.details.choiceLabel('Time zone')).toBe('What to do with the time zone');
    expect(strings.bank.import.remarked).toBe('Some of these are in your bank now, so they moved under Already in your bank. Check the rest and add again.');
    expect(strings.bank.import.heldNow).toBe('Your bank holds all of these now, so there is nothing left to add.');
  });
});
