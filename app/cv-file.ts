// The CV the user picks on the Profile screen (FR-3.1), read in the browser,
// and the draft from it merged into the form. Nothing here sends anything: the
// screen asks first (FR-3.7), then state.tsx makes the call.

import { docxText, type DocumentText } from '@/core/docx';
import { bareAddress, type DraftField, type ProfileDraft } from '@/core/profile-draft';
import type { Profile, ProofLink } from '@/core/profile';
import { inflateRaw } from './inflate';

/** AC-3.1: a CV up to 10 MB. */
export const MAX_CV_BYTES = 10 * 1024 * 1024;

export type CvRead =
  | { kind: 'ok'; document: DocumentText }
  | { kind: 'too-big' }
  /** A PDF: the app can't read those yet. */
  | { kind: 'pdf' }
  /** Not a Word file, or a damaged one. */
  | { kind: 'not-word' };

export async function readCvFile(file: File): Promise<CvRead> {
  if (file.size > MAX_CV_BYTES) return { kind: 'too-big' };
  if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) return { kind: 'pdf' };
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    return { kind: 'ok', document: await docxText(bytes, inflateRaw) };
  } catch {
    return { kind: 'not-word' };
  }
}

const sameText = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
/** http and https, with or without `www.` and a trailing slash, are one link. */
const sameUrl = (a: string, b: string) => bareAddress(a.trim()) === bareAddress(b.trim());

function addNew<T>(current: T[], drafted: T[], same: (a: T, b: T) => boolean): { list: T[]; added: number } {
  const list = [...current];
  let added = 0;
  for (const value of drafted) {
    if (list.some((known) => same(known, value))) continue;
    list.push(value);
    added += 1;
  }
  return { list, added };
}

/**
 * The form with the draft's facts added. Nothing the user typed is changed:
 * lists gain the values they don't hold yet, and a text field is filled only
 * when it is empty. `added` counts what changed, by field.
 */
export function mergeDraft(form: Profile, draft: ProfileDraft): { profile: Profile; added: Partial<Record<DraftField, number>> } {
  const added: Partial<Record<DraftField, number>> = {};
  const count = (field: DraftField, n: number) => {
    if (n > 0) added[field] = n;
  };
  const roles = addNew(form.roles, draft.roles, sameText);
  const skills = addNew(form.skills, draft.skills, sameText);
  const background = addNew(form.background, draft.background, sameText);
  const proofLinks = addNew<ProofLink>(form.proofLinks, draft.proofLinks, (a, b) => sameUrl(a.url, b.url));
  count('roles', roles.added);
  count('skills', skills.added);
  count('background', background.added);
  count('proofLinks', proofLinks.added);
  const location = form.location.trim() ? form.location : draft.location;
  const timeZone = form.timeZone.trim() ? form.timeZone : draft.timeZone;
  count('location', location !== form.location ? 1 : 0);
  count('timeZone', timeZone !== form.timeZone ? 1 : 0);
  return {
    profile: { ...form, roles: roles.list, skills: skills.list, background: background.list, proofLinks: proofLinks.list, location, timeZone },
    added,
  };
}
