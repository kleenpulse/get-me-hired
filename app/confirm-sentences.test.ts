// FIX 1 of the confirm dialog (app/confirm.ts): the page keeps running while it is open, so the sentence the user
// says yes to can go stale. For one site of each kind, the data changes between the ask and the yes, and the
// action never runs on the old sentence: it asks again with the new one, and acts only on a yes to that. These
// call the screens' own code: confirmedBankChange (Bank, Skills) and askThenSave (Settings).

import { describe, expect, it } from 'vitest';
import { sampleBank } from '@/fixtures/bank';
import type { Bank } from '@/core/bank';
import { addFact, addSkill, editFact, removeEntry, removeSkill, type EditResult } from '@/core/bank-edit';
import { confirmedBankChange, mergeSentence, removeEntrySentence, removeFactSentence, removeSkillSentence } from './bank-screen';
import { MAX_ASKS } from './confirm';
import type { RunRecord } from './data';
import { localDate } from '@/core/dates';
import type { Cadence } from '@/core/lifecycle';
import type { Lead } from '@/core/lead';
import { emptyData, type AppData } from './data';
import { guardedSave, settled, type GuardedSettings } from './settled';
import {
  askThenSave,
  busyFlag,
  closesSentence,
  dayStatus,
  passphraseStatus,
  retentionSentence,
  retentionStatus,
  statusSlot,
  type SaveIf,
} from './settings-confirm';
import { strings } from './strings';

const ok = (result: EditResult): Bank => {
  if (result.kind !== 'ok') throw new Error(result.problem);
  return result.bank;
};

/** A stored bank, changed only through `run`, as actions.editBank does: the change is given the newest bank. */
function store(start: Bank) {
  const held = { bank: start, runs: 0, refused: [] as string[] };
  const run = async (change: (bank: Bank, reserved: ReadonlySet<string>) => EditResult) => {
    held.runs += 1;
    const result = change(held.bank, new Set());
    if (result.kind === 'ok') held.bank = result.bank;
    // useEdit says a refusal, but never a stale sentence: that one is asked again.
    else if (result.code !== 'changed') held.refused.push(result.problem);
    return result.kind === 'ok' ? result : null;
  };
  const refuse = (text: string) => held.refused.push(text);
  return { held, run, refuse };
}

describe('a bank delete never runs on a stale sentence (confirmedBankChange)', () => {
  const removeAcme = (s: ReturnType<typeof store>, ask: (body: string) => Promise<boolean>) =>
    confirmedBankChange(s.run, s.refuse, ask, {
      bank: () => s.held.bank,
      apps: async () => 0,
      sentence: (bank, apps) => removeEntrySentence(bank, 'r_acme', apps),
      change: (bank) => removeEntry(bank, 'r_acme'),
    });

  it('asks again when another tab adds a fact to the entry, and deletes only after a yes to the new count', async () => {
    const s = store(sampleBank());
    const asked: string[] = [];
    const result = await removeAcme(s, async (body) => {
      asked.push(body);
      // While the first dialog is open, another tab's save adds a second fact under the role.
      if (asked.length === 1) s.held.bank = ok(addFact(s.held.bank, 'r_acme', { text: 'Cut page load to 2 seconds.', skills: [] }));
      return true;
    });
    expect(result?.kind).toBe('ok');
    expect(asked).toHaveLength(2);
    expect(asked[0]).toContain('and its 1 fact?');
    expect(asked[1]).toContain('and its 2 facts?');
    expect(s.held.bank.roles.some((role) => role.id === 'r_acme')).toBe(false);
  });

  // The count is read from storage before the first ask, again when the entry isn't on the screen, and after the yes.
  it.each([
    { reads: 1, gone: false, asks: 0, when: 'before the ask' },
    { reads: 2, gone: true, asks: 0, when: 'when the screen no longer holds the entry' },
    { reads: 2, gone: false, asks: 1, when: 'after the yes' },
  ])('changes nothing and says so when the count can’t be read $when', async ({ reads, gone, asks }) => {
    const s = store(sampleBank());
    const shown = gone ? ok(removeEntry(s.held.bank, 'r_acme')) : s.held.bank;
    let asked = 0;
    let read = 0;
    const result = await confirmedBankChange(
      s.run,
      s.refuse,
      async () => {
        asked += 1;
        return true;
      },
      {
        bank: () => shown,
        apps: async () => {
          read += 1;
          if (read === reads) throw new Error('The read failed');
          return 0;
        },
        sentence: (bank, apps) => removeEntrySentence(bank, 'r_acme', apps),
        change: (bank) => removeEntry(bank, 'r_acme'),
      },
    );
    expect(result).toBeNull();
    expect({ asked, read, runs: s.held.runs, refused: s.held.refused }).toEqual({ asked: asks, read: reads, runs: 0, refused: [strings.bank.import.notApplied] });
    expect(s.held.bank).toEqual(sampleBank());
  });

  it('changes nothing when the user says no to the new sentence', async () => {
    const s = store(sampleBank());
    let asks = 0;
    const result = await removeAcme(s, async () => {
      asks += 1;
      if (asks === 1) s.held.bank = ok(addFact(s.held.bank, 'r_acme', { text: 'Cut page load to 2 seconds.', skills: [] }));
      return asks === 1;
    });
    expect(result).toBeNull();
    expect(s.held.bank.facts.filter((fact) => fact.parent === 'r_acme')).toHaveLength(2);
  });

  it(`stops after ${MAX_ASKS} asks when the entry keeps changing, says so, and deletes nothing`, async () => {
    const s = store(sampleBank());
    let asks = 0;
    const result = await removeAcme(s, async () => {
      asks += 1;
      s.held.bank = ok(addFact(s.held.bank, 'r_acme', { text: `Another change, number ${asks}.`, skills: [] }));
      return true;
    });
    expect(result).toBeNull();
    expect(asks).toBe(MAX_ASKS);
    expect(s.held.bank.roles.some((role) => role.id === 'r_acme')).toBe(true);
    expect(s.held.refused).toEqual(['This kept changing while you were deciding, so nothing was done. Look at it again, then try once more.']);
  });

  it('lets the change refuse in its own words when the entry is gone by the yes, and deletes nothing else', async () => {
    const s = store(sampleBank());
    const result = await removeAcme(s, async () => {
      s.held.bank = ok(removeEntry(s.held.bank, 'r_acme'));
      return true;
    });
    expect(result).toBeNull();
    expect(s.held.bank.roles.map((role) => role.id)).toEqual(['r_own']);
    expect(s.held.refused).toHaveLength(1);
  });

  it('works the fact and merge sentences out from the bank given, null once the subject is gone', () => {
    const bank = sampleBank();
    expect(removeFactSentence(bank, 'f_acme-checkout', 0)).toContain('summary is left with no facts');
    expect(removeFactSentence(bank, 'f_gone', 0)).toBeNull();
    expect(mergeSentence(bank, 'r_acme', 'r_own', 0)).toContain('Merge Frontend engineer, Acme into Freelance developer, Self?');
    expect(mergeSentence(bank, 'r_acme', 'p_gone', 0)).toBeNull();
    expect(removeEntrySentence(bank, 'r_gone', 0)).toBeNull();
  });
});

describe('a skill delete never runs on a stale sentence (confirmedBankChange)', () => {
  const removeReact = (s: ReturnType<typeof store>, ask: (body: string) => Promise<boolean>, shown: () => Bank = () => s.held.bank) =>
    confirmedBankChange(s.run, s.refuse, ask, {
      bank: shown,
      apps: async () => 0,
      sentence: (bank, apps) => removeSkillSentence(bank, 'React', apps),
      change: (bank) => removeSkill(bank, 'React'),
    });

  it('asks again when another tab tags one more fact with the skill', async () => {
    const s = store(sampleBank());
    const asked: string[] = [];
    const result = await removeReact(s, async (body) => {
      asked.push(body);
      if (asked.length === 1) {
        const fact = s.held.bank.facts.find((item) => item.id === 'f_acme-checkout')!;
        s.held.bank = ok(editFact(s.held.bank, fact.id, { text: fact.text, proof: fact.proof, skills: ['Next.js', 'React'] }));
      }
      return true;
    });
    expect(result?.kind).toBe('ok');
    expect(asked[0]).toContain('It’s on 1 fact');
    expect(asked[1]).toContain('It’s on 2 facts');
    expect(s.held.bank.skills.some((skill) => skill.name === 'React')).toBe(false);
  });

  it('asks before deleting a skill this screen thinks is gone but the newest bank holds again by its name', async () => {
    const s = store(sampleBank());
    // The screen's bank no longer has React; the newest bank has a new skill named React.
    const stale = ok(removeSkill(sampleBank(), 'React'));
    s.held.bank = ok(addSkill(ok(removeSkill(s.held.bank, 'React')), { name: 'React', group: 'framework' }));
    const asked: string[] = [];
    const result = await removeReact(
      s,
      async (body) => {
        asked.push(body);
        return false;
      },
      () => stale,
    );
    expect(result).toBeNull();
    expect(asked).toHaveLength(1);
    expect(asked[0]).toContain('Delete the skill React?');
    expect(s.held.bank.skills.some((skill) => skill.name === 'React')).toBe(true);
  });
});

describe('a Settings save never does more than it said (askThenSave, saveSettingsIf)', () => {
  const SAVED: Cadence = { followupDelays: [5], closeAfter: 10 };
  const NEW: Cadence = { followupDelays: [5], closeAfter: 3 };
  const D = new Date('2026-12-01T12:00:00');
  const NEXT_DAY = new Date('2026-12-02T12:00:00');

  /** An emailed lead whose one follow-up went out on `followup`: under NEW it closes 3 working days later. */
  const emailed = (n: number, followup: string): Lead => ({
    key: `https://co${n}.example/post|co ${n}`,
    foundOn: '2026-11-20',
    type: 'post',
    company: `Co ${n}`,
    companyUrl: `https://co${n}.example`,
    about: '',
    role: 'Frontend Engineer',
    fit: '',
    postedAt: null,
    postedAtApprox: false,
    likes: 'n/a',
    round: '',
    location: '',
    people: [{ name: `Pat ${n}`, role: 'CEO', contacts: [{ method: 'email', value: `pat@co${n}.example`, label: 'published' }], emailedOn: ['2026-11-20'], followupsSent: [followup] }],
    hooks: [],
    sources: [{ kind: 'post', url: `https://co${n}.example/post`, seen: '2026-11-20' }],
    signals: [],
    tier: 'B',
    status: 'emailed',
    statusHistory: [{ status: 'emailed', at: '2026-11-20T09:00:00.000Z' }],
    snoozeUntil: null,
    attention: null,
    notes: '',
    sample: false,
  });

  const run = (date: string): RunRecord => ({
    at: `${date}T09:00:00.000Z`,
    date,
    status: 'completed',
    kept: 0,
    dropped: [],
    sample: false,
    listCost: 0,
    unreported: 0,
    report: '# report',
    reportName: `${date}.md`,
  });

  /**
   * The stored data, saved only as saveSettingsIf does it: the clock is read once, outside the update, and the
   * check, the save and the settling all run in guardedSave on the newest data.
   */
  function store(start: AppData, change: GuardedSettings) {
    const held = { data: start, clock: D };
    const saveIf: SaveIf<AppData> = (keep) => {
      const moment = held.clock;
      const today = localDate(moment);
      const next = guardedSave(held.data, change, keep, today, moment);
      if (!next) return { saved: false, current: held.data, today, moment };
      held.data = next;
      return { saved: true };
    };
    const closed = () => held.data.leads.filter((lead) => lead.status === 'no-reply').length;
    return { held, saveIf, closed };
  }

  const withLeads = (leads: Lead[]): AppData => ({ ...emptyData(), leads, settings: { ...emptyData().settings, cadence: SAVED } });
  const closes = (current: AppData, today: string, moment: Date) => closesSentence(current.leads, today, moment, NEW);

  it('asks again when a read-in adds a lead to close, and on a yes closes exactly the count it asked', async () => {
    const s = store(withLeads([emailed(1, '2026-11-26'), emailed(2, '2026-11-26')]), { cadence: NEW });
    const asked: string[] = [];
    const outcome = await askThenSave(
      async (body) => {
        asked.push(body);
        // Another tab's save is read in while the dialog is open.
        if (asked.length === 1) s.held.data = { ...s.held.data, leads: [...s.held.data.leads, emailed(3, '2026-11-26')] };
        return true;
      },
      closes,
      s.saveIf,
    );
    expect(outcome).toBe('saved');
    expect(asked).toEqual([strings.settings.day.closes(2), strings.settings.day.closes(3)]);
    expect(s.held.data.settings.cadence).toEqual(NEW);
    expect(s.closed()).toBe(3);
    expect(asked.at(-1)).toBe(strings.settings.day.closes(s.closed()));
  });

  it('counts on the clock of the save: past midnight more would close, so it asks again, and a no closes nothing', async () => {
    // On D, two close; on the next day the third one's close is due too.
    const s = store(withLeads([emailed(1, '2026-11-26'), emailed(2, '2026-11-26'), emailed(3, '2026-11-27')]), { cadence: NEW });
    const asked: string[] = [];
    const outcome = await askThenSave(
      async (body) => {
        asked.push(body);
        if (asked.length === 1) s.held.clock = NEXT_DAY;
        return asked.length === 1;
      },
      closes,
      s.saveIf,
    );
    expect(outcome).toBe('no');
    expect(asked).toEqual([strings.settings.day.closes(2), strings.settings.day.closes(3)]);
    expect(s.held.data.settings.cadence).toEqual(SAVED);
    expect(s.closed()).toBe(0);
  });

  it('past midnight, with a yes to the new count, closes exactly that count', async () => {
    const s = store(withLeads([emailed(1, '2026-11-26'), emailed(2, '2026-11-26'), emailed(3, '2026-11-27')]), { cadence: NEW });
    const asked: string[] = [];
    const outcome = await askThenSave(
      async (body) => {
        asked.push(body);
        if (asked.length === 1) s.held.clock = NEXT_DAY;
        return true;
      },
      closes,
      s.saveIf,
    );
    expect(outcome).toBe('saved');
    expect(s.closed()).toBe(3);
    expect(asked.at(-1)).toBe(strings.settings.day.closes(s.closed()));
  });

  it('saves without asking when nothing would close, and closes nothing', async () => {
    const s = store(withLeads([emailed(1, '2026-11-30')]), { cadence: NEW });
    const outcome = await askThenSave(
      async () => {
        throw new Error('asked');
      },
      closes,
      s.saveIf,
    );
    expect(outcome).toBe('saved');
    expect(s.held.data.settings.cadence).toEqual(NEW);
    expect(s.closed()).toBe(0);
  });

  it('saves nothing when the count keeps changing', async () => {
    const s = store(withLeads([emailed(1, '2026-11-26')]), { cadence: NEW });
    let n = 1;
    const outcome = await askThenSave(
      async () => {
        n += 1;
        s.held.data = { ...s.held.data, leads: [...s.held.data.leads, emailed(n, '2026-11-26')] };
        return true;
      },
      closes,
      s.saveIf,
    );
    expect(outcome).toBe('too-often');
    expect(s.held.data.settings.cadence).toEqual(SAVED);
    expect(s.closed()).toBe(0);
  });

  it('asks again when one more report is past the period by the time of the yes, and clears exactly what it asked', async () => {
    const s = store({ ...emptyData(), runs: [run('2026-01-10'), run('2026-11-20')] }, { retentionDays: 180 });
    const asked: string[] = [];
    const outcome = await askThenSave(
      async (body) => {
        asked.push(body);
        // Another tab's old hunt is read in while the dialog is open.
        if (asked.length === 1) s.held.data = { ...s.held.data, runs: [...s.held.data.runs, run('2026-02-10')] };
        return true;
      },
      (current: AppData, today: string) => retentionSentence(current, today, 180),
      s.saveIf,
    );
    expect(outcome).toBe('saved');
    expect(asked[0]).toContain('1 report past');
    expect(asked[1]).toContain('2 reports past');
    expect(s.held.data.settings.retentionDays).toBe(180);
    expect(s.held.data.runs.filter((item) => item.reportExpired).length).toBe(2);
  });

  it('settles: a second pass changes nothing, so the effect after a guarded save writes nothing', () => {
    const skipped: Lead = { ...emailed(9, '2026-01-05'), status: 'skip', statusHistory: [{ status: 'skip', at: '2026-01-05T12:00:00' }] };
    const data: AppData = {
      ...emptyData(),
      leads: [emailed(1, '2026-11-26'), emailed(2, '2026-11-27'), skipped],
      runs: [run('2026-01-10'), run('2026-11-20')],
      settings: { ...emptyData().settings, cadence: NEW, retentionDays: 180 },
    };
    const once = settled(data, '2026-12-01', D);
    // Something of each kind was due: a lead closed, the skipped lead's people were cleared, an old report went.
    expect(once).not.toBe(data);
    expect(once.leads.filter((lead) => lead.status === 'no-reply').length).toBe(1);
    expect(once.leads.find((lead) => lead.company === 'Co 9')?.people.map((person) => person.name)).not.toContain('Pat 9');
    expect(once.runs.filter((item) => item.reportExpired).length).toBe(1);
    expect(settled(once, '2026-12-01', D)).toBe(once);
  });
});

describe('a Settings outcome reaches the card on screen (statusSlot)', () => {
  it('hands the saved values to the card that replaced the asking one', () => {
    const slot = statusSlot<{ text: string; days?: number }>();
    const seen: string[] = [];
    const detachAsking = slot.attach(({ text, days }) => seen.push(`asking: ${text} ${days}`));
    // Another tab's save was read in: the asking card is gone and a new one is on screen.
    detachAsking();
    slot.attach(({ text, days }) => seen.push(`new: ${text} ${days}`));
    slot.say({ text: 'Saved.', days: 90 });
    expect(seen).toEqual(['new: Saved. 90']);
  });

  it('never calls a detached card, and says nothing once Settings was left', () => {
    const slot = statusSlot<{ text: string }>();
    const lines: string[] = [];
    const detachFirst = slot.attach(({ text }) => lines.push(`first: ${text}`));
    const detachSecond = slot.attach(({ text }) => lines.push(`second: ${text}`));
    // The old card's late cleanup must not remove the new card's handler.
    detachFirst();
    slot.say({ text: 'A' });
    detachSecond();
    slot.say({ text: 'B' });
    expect(lines).toEqual(['second: A']);
  });
});

describe('the passphrase card outlives another tab\'s save (passphraseStatus, busyFlag)', () => {
  it('delivers to the card attached now, never to a detached one, and shares no slot with the other cards', () => {
    const lines: string[] = [];
    const detachAsking = passphraseStatus.attach(({ text }) => lines.push(`asking: ${text}`));
    const detachDay = dayStatus.attach(({ text }) => lines.push(`day: ${text}`));
    const detachRetention = retentionStatus.attach(({ text }) => lines.push(`retention: ${text}`));
    // Another tab's save was read in: the asking card is gone and a new one is on screen.
    detachAsking();
    const detachNew = passphraseStatus.attach(({ tone, text }) => lines.push(`new: ${tone} ${text}`));
    passphraseStatus.say({ tone: 'info', text: 'Passphrase removed.' });
    detachNew();
    passphraseStatus.say({ tone: 'failure', text: 'Gone.' });
    detachDay();
    detachRetention();
    expect(lines).toEqual(['new: info Passphrase removed.']);
  });

  it('runs one piece of work at a time, and a card drawn mid-run reads it as busy', async () => {
    const flag = busyFlag();
    const seen: boolean[] = [];
    flag.subscribe(() => seen.push(flag.get()));
    let finish = () => {};
    const first = flag.run(() => new Promise<void>((resolve) => (finish = resolve)));
    // A card drawn now reads the flag on mount.
    expect(flag.get()).toBe(true);
    // A Remove during a Set: refused, and its work never runs.
    let ranSecond = false;
    expect(
      await flag.run(async () => {
        ranSecond = true;
      }),
    ).toBe(false);
    expect(ranSecond).toBe(false);
    finish();
    expect(await first).toBe(true);
    expect(flag.get()).toBe(false);
    expect(seen).toEqual([true, false]);
  });

  it('is free again after work that throws', async () => {
    const flag = busyFlag();
    await expect(flag.run(() => Promise.reject(new Error('no')))).rejects.toThrow('no');
    expect(flag.get()).toBe(false);
    expect(await flag.run(async () => {})).toBe(true);
  });
});
