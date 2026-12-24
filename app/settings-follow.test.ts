import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { isValidMonthlyCap } from '@/core/settings-bounds';
import { asWhole, cadenceForm, followedCadence, followedNumber, followedTyped, readCadence, sameCadence, savedOnLeave, shownDelays, type TypedNumber } from './settings-follow';

const saved = { followupDelays: [4, 7], closeAfter: 14 };
const elsewhere = { followupDelays: [3], closeAfter: 10 };

describe('a number field, once the saved number was changed in another tab', () => {
  it('takes the new number while it shows the saved one, however that is written', () => {
    expect(followedNumber('20', 20, 25)).toBe('25');
    expect(followedNumber(' 020 ', 20, 25)).toBe('25');
  });

  it('keeps what is typed and not saved: half of a number, none, or one out of range', () => {
    for (const typed of ['', '2', '0', 'twenty', '99999']) expect(followedNumber(typed, 20, 25)).toBe(typed);
  });
});

describe('a field that saves on each key', () => {
  /** One key at the end, saved as the field saves it, then what the data holds after that save: the same, or a read. */
  const key = (field: TypedNumber, saved: number, digit: string, after?: number): [TypedNumber, number] => {
    const next = { text: field.text + digit, typed: true };
    const mine = isValidMonthlyCap(asWhole(next.text)) ? asWhole(next.text) : saved;
    const seen = followedTyped(next, saved, mine);
    return after === undefined ? [seen, mine] : [followedTyped(seen, mine, after), after];
  };
  const emptied: TypedNumber = { text: '', typed: true };

  it('takes a number saved elsewhere while nothing was typed in it', () => {
    expect(followedTyped({ text: '30', typed: false }, 30, 40)).toEqual({ text: '40', typed: false });
    expect(followedTyped({ text: '', typed: false }, 30, 40)).toEqual({ text: '', typed: false });
  });

  it('takes none between two keys: "25" typed over 30 is never 305, whichever save is refused', () => {
    // The first key's save is refused, and the read puts 30 back.
    const [first, back] = key(emptied, 30, '2', 30);
    expect(first).toEqual({ text: '2', typed: true });
    expect(key(first, back, '5')).toEqual([{ text: '25', typed: true }, 25]);
    // Another tab changes the cap between the two.
    const [second, theirs] = key(emptied, 30, '2', 40);
    expect(key(second, theirs, '5')).toEqual([{ text: '25', typed: true }, 25]);
  });

  it('saves the typed number as the focus leaves, when its last save was refused', () => {
    const [first, saved] = key(emptied, 30, '2');
    const [last, back] = key(first, saved, '5', 2);
    expect(last).toEqual({ text: '25', typed: true });
    expect(savedOnLeave(last, back, isValidMonthlyCap)).toBe(25);
    // Left, it follows again: when that save is refused too, field and data agree.
    expect(followedTyped({ ...last, typed: false }, 25, 2)).toEqual({ text: '2', typed: false });
  });

  it('saves nothing as the focus leaves when nothing was typed, the number is stored, or it is no valid one', () => {
    expect(savedOnLeave({ text: '30', typed: false }, 40, isValidMonthlyCap)).toBeNull();
    expect(savedOnLeave({ text: '25', typed: true }, 25, isValidMonthlyCap)).toBeNull();
    for (const text of ['', '0', '501', 'x']) expect(savedOnLeave({ text, typed: true }, 30, isValidMonthlyCap)).toBeNull();
  });
});

describe('the follow-up rules, once they were changed in another tab', () => {
  it('are taken as one while the form reads as the saved ones', () => {
    expect(followedCadence(cadenceForm(saved), saved, elsewhere)).toEqual({ count: '1', delays: ['3'], close: '10' });
    // A delay left over from a count that was turned down again is not shown, and changes nothing.
    expect(followedCadence({ count: '2', delays: ['4', '7', '9'], close: '14' }, saved, elsewhere)).toEqual(cadenceForm(elsewhere));
  });

  it('are kept whole when any field of the form was changed', () => {
    for (const changed of [{ count: '1' }, { count: '3' }, { delays: ['4', '8'] }, { delays: ['4', ''] }, { close: '15' }, { close: '' }]) {
      expect(followedCadence({ ...cadenceForm(saved), ...changed }, saved, elsewhere)).toBeNull();
    }
  });

  it('change nothing when the saved rules read the same, though the data was read again', () => {
    expect(followedCadence(cadenceForm(saved), saved, structuredClone(saved))).toBeNull();
  });

  it('a form left as the save it just made keeps what it has', () => {
    expect(followedCadence(cadenceForm(elsewhere), saved, elsewhere)).toBeNull();
  });
});

describe('the form and the rules', () => {
  it('read back as the rules they were made from', () => {
    for (const cadence of [saved, elsewhere, { followupDelays: [], closeAfter: 1 }]) expect(readCadence(cadenceForm(cadence))).toEqual(cadence);
  });

  it('show 5 days for a follow-up just added', () => {
    expect(shownDelays({ count: '3', delays: ['4', '7'], close: '14' })).toEqual(['4', '7', '5']);
  });

  it('are the same only when every number is', () => {
    expect(sameCadence(saved, structuredClone(saved))).toBe(true);
    for (const other of [{ ...saved, closeAfter: 15 }, { ...saved, followupDelays: [4] }, { ...saved, followupDelays: [4, 8] }, { ...saved, followupDelays: [4, 7, 9] }]) expect(sameCadence(saved, other)).toBe(false);
  });

  it('a whole number is one of up to 4 digits', () => {
    expect(['7', ' 12 ', '9999'].map(asWhole)).toEqual([7, 12, 9999]);
    for (const text of ['', '1.5', '-3', '10000', 'x']) expect(asWhole(text)).toBeNaN();
  });
});

// It takes a browser and a second tab to run whole: these hold where each rule stands.
describe('Settings, while another tab saves', () => {
  const source = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
  const settings = source('./screens/Settings.tsx');

  it('every field that copies a saved number follows it', () => {
    expect(settings).toContain('useSavedNumber(data.settings.retentionDays, ');
    // The two that save on each key keep what is typed until the focus leaves.
    expect(settings).toContain('const target = useTypedNumber(settings.dailyTarget, isValidDailyTarget, ');
    expect(settings).toContain('const cap = useTypedNumber(data.settings.monthlyCap, isValidMonthlyCap, ');
    for (const field of ['{...target}', '{...cap}']) expect(settings).toContain(field);
    expect(settings).toContain('const next = followedCadence(form, seen, saved);');
    const hook = settings.slice(settings.indexOf('function useSavedNumber('), settings.indexOf('function useTypedNumber('));
    for (const line of ['if (seen !== saved) {', 'setSeen(saved);', 'const next = followedNumber(text, seen, saved);', 'setText(next);', 'onFollow?.();']) expect(hook).toContain(line);
    const typed = settings.slice(settings.indexOf('function useTypedNumber('), settings.indexOf('/** FR-10.2: the daily target'));
    for (const line of ['setField(followedTyped(field, seen, saved));', 'setField({ text, typed: true });', 'const value = savedOnLeave(field, saved, valid);', 'setField({ ...field, typed: false });', 'if (value !== null) save(value);']) expect(typed).toContain(line);
    expect(settings).toContain('        onBlur={onBlur}\n');
    expect(settings).toContain('        ref={ref}\n');
    // A number that comes to a field with the focus is selected whole, and nothing else moves the caret.
    expect(typed).toMatch(/if \(!field\.typed && document\.activeElement === ref\.current\) ref\.current\?\.select\(\);\n  \}, \[field\.text\]\);/);
    // No copy left that nothing refreshes.
    expect(settings).not.toMatch(/useState\([^)]*(?:settings|cadence)\./);
  });

  it('a line about a save goes when the fields take what another tab saved', () => {
    const follow = settings.slice(settings.indexOf('const next = followedCadence(form, seen, saved);'));
    expect(follow.slice(0, follow.indexOf('\n  }\n'))).toContain('setMessage(null);');
    expect(settings).toContain('useSavedNumber(data.settings.retentionDays, () => setStatus(null))');
  });

  it('a passphrase typed for one form never stands in the other', () => {
    const at = settings.indexOf('if (locked !== wasLocked) {');
    expect(at).toBeGreaterThan(0);
    const body = settings.slice(at, settings.indexOf('\n  }\n', at));
    for (const line of ['setWasLocked(locked);', "setFirst('');", "setSecond('');"]) expect(body).toContain(line);
  });

  it('a line that another tab made untrue is not drawn: a key added or removed, and how the keys are stored', () => {
    expect(settings).toContain("if (outcome.kind === (hasKey ? 'removed' : 'connected')) return null;");
    expect(settings).toContain('const line = message && (message.encrypted ?? encrypted) === encrypted ? message : null;');
    // Drawn from the line and from nothing else, in both places it can stand.
    const card = settings.slice(settings.indexOf('function PassphraseCard()'), settings.indexOf('export function Settings()'));
    expect(card).toContain('  const words = line && (\n    <Banner tone={line.tone}');
    expect(card).not.toMatch(/message\.(?:text|tone)/);
    // Each passphrase action says how the keys are stored once it is done.
    expect(settings.match(/run\(false, async \(\) => \(await actions\.(?:forgetKeys|removePassphrase)\(\)/g)).toHaveLength(3);
    expect(settings.match(/run\(true, async \(\) => \(await actions\.setPassphrase\(/g)).toHaveLength(1);
    expect(settings).toContain("text: p.wrong, encrypted: true }");
  });
});
