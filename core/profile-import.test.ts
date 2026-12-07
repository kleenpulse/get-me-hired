import { describe, expect, it } from 'vitest';
import { emptyProfile, type Profile } from './profile';
import { profileSuggestions } from './profile-import';

// An invented person: Kofi Mensah, .example hosts.
const profile = (patch: Partial<Profile>): Profile => ({ ...emptyProfile(), ...patch });

describe('what the profile suggests for the bank (FR-11.5, part 2b)', () => {
  it('takes skills as typed, once each, case and spacing aside, with no group', () => {
    const found = profileSuggestions(profile({ skills: [' Go ', 'go', 'Node.js/Express', '  ', 'Proficient   in Python'] }));
    expect(found.skills).toEqual([
      { name: 'Go', group: null, quote: 'Go' },
      { name: 'Node.js/Express', group: null, quote: 'Node.js/Express' },
      { name: 'Proficient in Python', group: null, quote: 'Proficient in Python' },
    ]);
  });

  it('takes proof links with a named host, once each however written, and never their line as a label', () => {
    const found = profileSuggestions(
      profile({
        proofLinks: [
          { url: 'kofi.example/work', line: 'Rebuilt the checkout' },
          { url: 'https://www.kofi.example/work/', line: 'Same page' },
          { url: 'https://localhost/x', line: 'No named host' },
          { url: 'ftp://files.example/a', line: 'Not a web address' },
          { url: ' https://code.example/kofi-m ', line: '' },
        ],
      }),
    );
    expect(found.links).toEqual([
      { url: 'https://kofi.example/work', show: 'kofi.example/work' },
      { url: 'https://code.example/kofi-m', show: 'https://code.example/kofi-m' },
    ]);
  });

  it('gives the place and time zone on one line, and empty when the profile has none', () => {
    expect(profileSuggestions(profile({ location: ' Abuja,\n Nigeria ', timeZone: 'UTC+1' }))).toMatchObject({ place: 'Abuja, Nigeria', timeZone: 'UTC+1' });
    expect(profileSuggestions(emptyProfile())).toEqual({ skills: [], links: [], place: '', timeZone: '', tooLong: { skills: 0, links: 0, place: false, timeZone: false } });
  });

  it('leaves out and counts a skill or link longer than a bank field', () => {
    const long = `https://kofi.example/${'a'.repeat(600)}`;
    const found = profileSuggestions(profile({ skills: ['x'.repeat(601), 'Go'], proofLinks: [{ url: long, line: '' }] }));
    expect(found.skills.map((skill) => skill.name)).toEqual(['Go']);
    expect(found.links).toEqual([]);
    expect(found.tooLong).toEqual({ skills: 1, links: 1, place: false, timeZone: false });
  });

  it('leaves out and flags a place or time zone longer than a bank field, and keeps one exactly that long', () => {
    const over = profileSuggestions(profile({ location: 'p'.repeat(601), timeZone: `UTC+1 ${'z'.repeat(600)}` }));
    expect([over.place, over.timeZone, over.tooLong]).toEqual(['', '', { skills: 0, links: 0, place: true, timeZone: true }]);
    const atLimit = profileSuggestions(profile({ location: ` ${'p'.repeat(600)} `, timeZone: 'UTC+1' }));
    expect([atLimit.place.length, atLimit.timeZone, atLimit.tooLong]).toEqual([600, 'UTC+1', { skills: 0, links: 0, place: false, timeZone: false }]);
  });

  it('reads no roles, background or wishes', () => {
    const found = profileSuggestions(
      profile({ roles: ['Backend engineer'], background: ['Built a payments API at Tidewell'], floor: '$60k', domains: ['fintech'], visa: 'Needs sponsorship' }),
    );
    expect(found).toEqual({ skills: [], links: [], place: '', timeZone: '', tooLong: { skills: 0, links: 0, place: false, timeZone: false } });
  });
});
