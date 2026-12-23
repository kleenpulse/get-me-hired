// The fields in Settings that hold a copy of a saved number, and a number saved in another tab. The screen isn't started
// over when another tab's data is read in: that would end a key test, empty a typed key and close an open question. A
// field takes the new number itself, and only while it still shows the one saved before: a half-typed one stays.

import type { Cadence } from '@/core/lifecycle';

/** The whole number a field holds, up to 4 digits, or NaN. */
export const asWhole = (text: string): number => (/^\d{1,4}$/.test(text.trim()) ? Number(text.trim()) : Number.NaN);

/** What a field shows once the saved number went from `before` to `now`. */
export const followedNumber = (text: string, before: number, now: number): string => (asWhole(text) === before ? String(now) : text);

/** A field that saves on each key: its text, and whether the user typed in it since it took the focus. */
export interface TypedNumber {
  text: string;
  typed: boolean;
}

/**
 * The same for a field that saves on each key. While the user types in it, it takes nothing: a save refused between two
 * keys puts the old number back in the data, and the next key would land on it and be saved with it ("25" typed over 30
 * would be stored as 305).
 */
export const followedTyped = (field: TypedNumber, before: number, now: number): TypedNumber =>
  field.typed ? field : { ...field, text: followedNumber(field.text, before, now) };

/**
 * The number to save as the focus leaves such a field: the one typed, when it isn't the one stored, since its last save
 * was refused or another tab saved over it. Null when there is nothing to save. A number out of range stays in the
 * field with its error, as it does while it is typed.
 */
export function savedOnLeave(field: TypedNumber, saved: number, valid: (value: number) => boolean): number | null {
  const value = asWhole(field.text);
  return field.typed && valid(value) && value !== saved ? value : null;
}

/** The follow-up rules as their form holds them. A field beyond `count` keeps its text, and isn't shown. */
export interface CadenceForm {
  count: string;
  delays: readonly string[];
  close: string;
}

export const cadenceForm = (cadence: Cadence): CadenceForm => ({
  count: String(cadence.followupDelays.length),
  delays: cadence.followupDelays.map(String),
  close: String(cadence.closeAfter),
});

/** The delay fields on screen: one for each follow-up, 5 days in one that never had a number. */
export const shownDelays = (form: CadenceForm): string[] => Array.from({ length: Number(form.count) }, (_, index) => form.delays[index] ?? '5');

/** The rules a form reads as. A field that is no whole number gives NaN. */
export const readCadence = (form: CadenceForm): Cadence => ({ followupDelays: shownDelays(form).map(asWhole), closeAfter: asWhole(form.close) });

export const sameCadence = (a: Cadence, b: Cadence): boolean =>
  a.closeAfter === b.closeAfter && a.followupDelays.length === b.followupDelays.length && a.followupDelays.every((days, index) => days === b.followupDelays[index]);

/**
 * What the form takes once the saved rules went from `before` to `now`: the new ones, when it still read as the old
 * ones. Null when it keeps what it has. It follows as one: half of one tab's rules and half of another's are nobody's.
 */
export const followedCadence = (form: CadenceForm, before: Cadence, now: Cadence): CadenceForm | null =>
  !sameCadence(before, now) && sameCadence(readCadence(form), before) ? cadenceForm(now) : null;
