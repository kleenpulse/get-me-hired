// Import from the profile into the fact bank (FR-11.5, part 2b, FRD D32). The
// profile (core/profile.ts, FRD §6.3) holds a few things the bank can take: the
// skills the user typed, their proof links, their place and their time zone.
// Each is a suggestion for the Bank screen's Import tab; nothing reaches the
// bank without the user's word, and nothing is sent.
//
// Skills are taken as the user typed them (the CV's item rule is not applied),
// one per name, case and spacing aside, with no group: the user picks one. A
// name longer than a bank field may hold is left out and counted.
//
// A proof link is suggested only when its address is a web address with a named
// host (a profile from a file may hold anything), one per `bareAddress`; its
// `url` is as `webAddress` gives it and `show` is the address as the profile
// holds it. Its line describes the work, so it is not used as a label (stated).
// An address longer than a bank field may hold is left out and counted.
//
// The place and the time zone are given on one line. One longer than a bank
// field may hold is left out (given as '') and flagged, so it gets no row the
// bank would refuse.
//
// Not read: the roles the user wants next (not jobs they held), background
// lines (a fact needs a role or a project), and every wish (floor, relocation,
// visa, domains, stages, team size, skips, remote).

import { nameKey, oneLine } from './bank';
import { MAX_FIELD_CHARS } from './bank-edit';
import type { SuggestedLink, SuggestedSkill } from './cv-import';
import type { Profile } from './profile';
import { bareAddress, NAMED_HOST, webAddress } from './web-address';

export interface ProfileSuggestions {
  skills: SuggestedSkill[];
  links: SuggestedLink[];
  /** The profile's place and time zone, on one line; '' when it has none. */
  place: string;
  timeZone: string;
  /** What was left out for being longer than a bank field may hold: skills and links counted, details flagged. */
  tooLong: { skills: number; links: number; place: boolean; timeZone: boolean };
}

/** What the profile gives the bank, by the rules above. */
export function profileSuggestions(profile: Profile): ProfileSuggestions {
  const skills: SuggestedSkill[] = [];
  const seenSkills = new Set<string>();
  const tooLong = { skills: 0, links: 0, place: false, timeZone: false };
  for (const typed of profile.skills) {
    const name = oneLine(typed);
    if (!name) continue;
    if (name.length > MAX_FIELD_CHARS) {
      tooLong.skills += 1;
      continue;
    }
    const key = nameKey(name);
    if (seenSkills.has(key)) continue;
    seenSkills.add(key);
    skills.push({ name, group: null, quote: name });
  }
  const links: SuggestedLink[] = [];
  const seenLinks = new Set<string>();
  for (const proof of profile.proofLinks) {
    const show = proof.url.trim();
    const href = webAddress(show);
    if (!href || !NAMED_HOST.test(new URL(href).hostname)) continue;
    if (show.length > MAX_FIELD_CHARS || href.length > MAX_FIELD_CHARS) {
      tooLong.links += 1;
      continue;
    }
    const key = bareAddress(href);
    if (seenLinks.has(key)) continue;
    seenLinks.add(key);
    links.push({ url: href, show });
  }
  const place = oneLine(profile.location);
  const timeZone = oneLine(profile.timeZone);
  tooLong.place = place.length > MAX_FIELD_CHARS;
  tooLong.timeZone = timeZone.length > MAX_FIELD_CHARS;
  return { skills, links, place: tooLong.place ? '' : place, timeZone: tooLong.timeZone ? '' : timeZone, tooLong };
}
