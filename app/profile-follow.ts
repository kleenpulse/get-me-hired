// The Profile form and a profile saved in another tab. The screen isn't started over when another tab's data is read in:
// that would end a CV on its way to the AI, close the question before it and empty a typed address. The form itself takes
// what was saved, and only when it holds nothing of the user's that isn't saved.

import { cleanProfile, type Profile } from '@/core/profile';

/** Whether two profiles are the same once cleaned, which is how a profile is saved. */
export const sameProfile = (a: Profile, b: Profile) => JSON.stringify(cleanProfile(a)) === JSON.stringify(cleanProfile(b));

/**
 * What the form takes when the saved profile went from `before` to `now`: `now`, when the form held what was saved
 * before. Null when it keeps what it has: it holds unsaved changes, or the profile reads the same as it did.
 *
 * Never while a save runs. The form then equals the profile being saved, and a refused save takes that profile back, so
 * following it would empty the form of the words the user must save again.
 */
export function followed(draft: Profile, before: Profile, now: Profile, saving: boolean): Profile | null {
  if (saving || sameProfile(before, now) || !sameProfile(draft, before)) return null;
  return now;
}
