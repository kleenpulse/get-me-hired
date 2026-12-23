import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { HuntCheckpointData, HuntResult, HuntStep } from '@/core/hunt';
import { buildSampleFinds } from '@/core/sample-leads';
import { addExtraSpend, emptyData, type AppData, type HuntCheckpoint } from './data';
import { addFoundOnce } from './found';
import { markHunt, markProgress } from './interrupted';
import { keeper, TRIES, type Change, type CommitOutcome } from './keep';
import { revisionOf, StaleDataError } from './storage';
import { TabSync } from './tab-sync';

const NOW = new Date('2026-12-20T09:00:00.000Z');
const END = new Date('2026-12-20T09:02:00.000Z');
const leads = buildSampleFinds(NOW).community.map((lead) => ({ ...lead, sample: false }));
const steps: HuntStep[] = [{ id: 'community', state: 'running', count: 8 }];
const usage = (calls: number) => ({ calls, inputTokens: calls * 100, outputTokens: calls * 10, unreported: 0 });
const found = (calls: number): HuntCheckpointData => ({ leads: leads.slice(0, 1), dropped: [], usage: usage(calls), chargedUsd: calls / 100 });
const marker = (at = NOW.toISOString()): HuntCheckpoint => ({ at, date: '2026-12-20', provider: 'gemini', steps, leads: [], dropped: [], usage: usage(0), chargedUsd: 0 });
const result: HuntResult = { status: 'completed', leads, dropped: [], steps, usage: usage(2), chargedUsd: 0.02 };
const target = (dailyTarget: number): Change => (data) => ({ ...data, settings: { ...data.settings, dailyTarget } });

/** One stored record, saved over only by a tab that read it, and a tab that shows its data as state.tsx does. */
function world() {
  let record: AppData | null = { ...emptyData(), revision: 1 };
  let refusals = 0;
  let broken = 0;
  /** Another tab saves: its message hasn't come. */
  const elsewhere = (change: Change = (data) => data) => {
    record = { ...change(record ?? emptyData()), revision: revisionOf(record) + 1 };
  };
  const log: string[] = [];
  let shown: AppData;
  let loaded: AppData;
  let said = 0;
  let onRead = () => {};
  const spokenFor = new WeakSet<AppData>();
  const sync = new TabSync(
    {
      load: async () => record,
      save: async (data, base) => {
        if (broken > 0) {
          broken -= 1;
          throw new Error('The save failed');
        }
        if (refusals > 0) {
          refusals -= 1;
          elsewhere();
        }
        if (revisionOf(record) !== base) throw new StaleDataError();
        record = { ...data, revision: base + 1 };
        return base + 1;
      },
    },
    {
      replace: (data) => {
        shown = loaded = data;
        const then = onRead;
        onRead = () => {};
        then();
      },
      dropped: (copy) => {
        if (!spokenFor.has(copy)) said += 1;
      },
      newer: () => {},
    },
  );
  shown = loaded = sync.start(record)!;
  const commit = async (change: Change, say: boolean): Promise<CommitOutcome> => {
    const current = shown;
    const next = change(current);
    if (next === current) return (await sync.settle(next)).outcome;
    if (!say && loaded === current) spokenFor.add(next);
    shown = loaded = next;
    const outcome = await sync.write(next);
    log.push(outcome);
    return outcome;
  };
  return {
    sync,
    log,
    keeps: () => keeper(commit, sync.hold()),
    commit,
    elsewhere,
    /** Another tab saves just before each of the next \`count\` saves here. */
    refuse: (count: number) => {
      refusals = count;
    },
    breakSaves: (count: number) => {
      broken = count;
    },
    empty: () => {
      record = null;
    },
    /** Runs once, when another tab's data has just been read in and the refused save hasn't been made again yet. */
    whenRead: (then: () => void) => {
      onRead = then;
    },
    /** The user changes something here: a plain update, saved by the save effect. */
    user: (change: Change) => {
      shown = loaded = change(shown);
      return sync.write(shown);
    },
    record: () => record,
    shown: () => shown,
    said: () => said,
  };
}

describe('a save of the app’s own, refused because another tab saved first', () => {
  it('is made again on the data read in, and nothing is said', async () => {
    const one = world();
    one.elsewhere(target(33));
    const keep = one.keeps();
    expect(await keep((data) => addFoundOnce(data, result, END, false, 'gemini'))).toBe('saved');
    expect(one.log).toEqual(['dropped', 'saved']);
    expect(one.record()).toMatchObject({ settings: { dailyTarget: 33 }, runs: [{ status: 'completed', listCost: 0.02 }] });
    expect(one.record()?.leads).toHaveLength(leads.length);
    expect(one.said()).toBe(0);
  });

  it('is made again until it lands, up to the last try', async () => {
    const one = world();
    one.refuse(TRIES - 1);
    expect(await one.keeps()(target(7))).toBe('saved');
    expect(one.log).toHaveLength(TRIES);
    expect([one.record()?.settings.dailyTarget, one.said()]).toEqual([7, 0]);
  });

  it('is given up after the last try, which is said once, and the work goes on: the next save gets its own tries', async () => {
    const one = world();
    one.refuse(TRIES);
    const keep = one.keeps();
    expect(await keep(target(7))).toBe('dropped');
    expect([one.log.length, one.said()]).toEqual([TRIES, 1]);
    one.refuse(TRIES - 1);
    expect(await keep(target(8))).toBe('saved');
    expect([one.record()?.settings.dailyTarget, one.said()]).toEqual([8, 1]);
  });

  it('ends at any other answer: a failed save is not tried again here', async () => {
    const one = world();
    one.breakSaves(1);
    const keep = one.keeps();
    expect(await keep(target(7))).toBe('failed');
    expect(one.log).toEqual(['failed']);
    // It is still on screen, so the next save carries it.
    expect(await keep((data) => ({ ...data, revision: data.revision }))).toBe('saved');
    expect(one.record()?.settings.dailyTarget).toBe(7);
  });

  it('is not made again once everything was deleted', async () => {
    const one = world();
    const keep = one.keeps();
    one.empty();
    expect(await keep(target(7))).toBe('dropped');
    expect([one.log, one.record(), one.said()]).toEqual([['dropped'], null, 0]);
    // Nor is anything of the same work saved after that.
    expect(await keep(target(8))).toBe('dropped');
    expect([one.log.length, one.record()]).toEqual([1, null]);
  });

  it('still says it when the copy held a change of the user’s', async () => {
    const one = world();
    const keep = one.keeps();
    await keep((data) => markHunt(data, marker()));
    one.elsewhere();
    const first = keep((data) => markProgress(data, marker().at, found(1), steps));
    await Promise.resolve();
    // Marked on the copy the checkpoint is being saved with: refused with it, and lost.
    const mine = one.user(target(9));
    expect([await first, await mine]).toEqual(['saved', 'dropped']);
    expect(one.said()).toBe(1);
    expect(one.record()?.huntInProgress?.usage.calls).toBe(1);
  });

  it('a throw ends that save, not the ones after it', async () => {
    const one = world();
    const keep = one.keeps();
    await expect(
      keep(() => {
        throw new Error('broken change');
      }),
    ).rejects.toThrow('broken change');
    expect(await keep(target(7))).toBe('saved');
  });
});

describe('a hunt’s saves', () => {
  const hunt = (one: ReturnType<typeof world>) => {
    const keep = one.keeps();
    return {
      start: () => keep((data) => markHunt(data, marker())),
      progress: (calls: number) => keep((data) => markProgress(data, marker().at, found(calls), steps)),
      end: () => keep((data) => addFoundOnce(data, result, END, false, 'gemini')),
    };
  };

  it.each([0, 1, 2, 4])('land in order when each of them is refused %i times: one run, no marker left', async (count) => {
    const one = world();
    const { start, progress, end } = hunt(one);
    const saves = [];
    for (const save of [start, () => progress(1), () => progress(2), end]) {
      one.refuse(count);
      saves.push(await save());
    }
    expect(saves).toEqual(['saved', 'saved', 'saved', 'saved']);
    expect(one.record()?.runs).toHaveLength(1);
    expect(one.record()).toMatchObject({ huntInProgress: null, runs: [{ status: 'completed' }] });
    expect(one.said()).toBe(0);
  });

  it('asked for all at once, wait for each other: the marker never comes back over the finished run', async () => {
    const one = world();
    const { start, progress, end } = hunt(one);
    one.refuse(3);
    expect(await Promise.all([start(), progress(1), progress(2), end()])).toEqual(['saved', 'saved', 'saved', 'saved']);
    expect(one.record()).toMatchObject({ huntInProgress: null, runs: [{ status: 'completed' }] });
    expect(one.record()?.runs).toHaveLength(1);
  });

  it('a hunt that ends while its marker is being made again waits for it: no marker comes back over the run', async () => {
    const one = world();
    const { start, end } = hunt(one);
    one.refuse(1);
    let ended: Promise<CommitOutcome> | null = null;
    one.whenRead(() => {
      ended = end();
    });
    expect(await start()).toBe('saved');
    expect(await ended).toBe('saved');
    expect(one.record()).toMatchObject({ huntInProgress: null, runs: [{ status: 'completed' }] });
    expect(one.record()?.runs).toHaveLength(1);
  });

  it('a refused marker is there for the first progress, so a tab closed then leaves what it had spent', async () => {
    const one = world();
    const { start, progress } = hunt(one);
    one.refuse(1);
    void start();
    await progress(1);
    expect(one.record()?.huntInProgress).toMatchObject({ at: marker().at, usage: { calls: 1 }, chargedUsd: 0.01 });
  });

  it('with the marker given up, progress makes none, and the result is still saved', async () => {
    const one = world();
    const { start, progress, end } = hunt(one);
    one.refuse(TRIES);
    expect(await start()).toBe('dropped');
    await progress(1);
    expect(one.record()?.huntInProgress ?? null).toBeNull();
    expect(await end()).toBe('saved');
    expect(one.record()?.runs).toHaveLength(1);
  });
});

describe('a change made again on data that holds it', () => {
  const base = { ...emptyData(), revision: 1 };

  it('the marker: the same data, whatever the hunt has found since', () => {
    const marked = markHunt(base, marker());
    expect(marked.huntInProgress).toEqual(marker());
    expect(markHunt(marked, marker())).toBe(marked);
    const further = markProgress(marked, marker().at, found(3), steps);
    expect(markHunt(further, marker())).toBe(further);
  });

  it('the marker of another hunt is recorded as a stopped run first', () => {
    const marked = markHunt({ ...base, huntInProgress: { ...marker('2026-12-19T09:00:00.000Z'), usage: usage(2) } }, marker());
    expect(marked.runs).toMatchObject([{ status: 'cancelled', at: '2026-12-19T09:00:00.000Z' }]);
    expect(marked.huntInProgress).toEqual(marker());
  });

  it('progress: only on its own marker, and only over fewer calls', () => {
    const marked = markHunt(base, marker());
    const second = markProgress(marked, marker().at, found(2), steps);
    expect(second.huntInProgress).toMatchObject({ at: marker().at, usage: { calls: 2 } });
    expect(markProgress(second, marker().at, found(2), steps)).toBe(second);
    expect(markProgress(second, marker().at, found(1), steps)).toBe(second);
    expect(markProgress(base, marker().at, found(1), steps)).toBe(base);
    expect(markProgress(second, '2026-12-20T10:00:00.000Z', found(5), steps)).toBe(second);
  });

  it('the run: the same data when that very run is there, and one more run for another moment', () => {
    const ended = addFoundOnce(base, result, END, false, 'gemini');
    expect(ended.runs).toHaveLength(1);
    expect(addFoundOnce(ended, result, END, false, 'gemini')).toBe(ended);
    expect(addFoundOnce(ended, result, new Date(END.getTime() + 1), false, 'gemini').runs).toHaveLength(2);
    // A sample hunt that ended in the same millisecond is another run.
    expect(addFoundOnce(ended, result, END, true, null).runs).toHaveLength(2);
  });
});

describe('the wiring (it needs a browser: these hold only where each step stands)', () => {
  const code = readFileSync(new URL('./state.tsx', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
  const part = (from: string, to: string) => {
    const start = code.indexOf(from);
    expect(start, from).toBeGreaterThan(-1);
    return code.slice(start, code.indexOf(to, start));
  };

  it('every save of a hunt goes through one keeper, asked by the hunt’s own hold', () => {
    const hunt = part('const huntWith = useCallback(', '\n    [],\n');
    expect(hunt).toContain('const keep = keeps(stands);');
    expect(hunt).toContain('void keep((current) => markHunt(current, marker));');
    expect(hunt).toContain('void keep((current) => markProgress(current, startedAt, data, progress.steps));');
    expect(hunt.match(/const saved = keep\(\(current\) => addFoundOnce\(/g)).toHaveLength(2);
    expect(hunt).not.toMatch(/setData\(|commit\(|keeps\(stands\)\(/);
  });

  it('the moment of a run is taken once, outside the change, so a run made again is known', () => {
    expect(part('const huntWith = useCallback(', '\n    [],\n')).not.toMatch(/addFoundOnce\([^;]*new Date\(/);
  });

  it('a drafted profile’s cost is kept the same way', () => {
    expect(part('draftProfile: async (document, signal, provider) => {', 'readPortfolio:')).toContain('void keeps(stands)((current) => addExtraSpend(current, record));');
  });

  it('a refusal is left out of the banner only for a copy that holds nothing else, and the last one never is', () => {
    expect(code).toContain('if (next !== current && loaded.current === current) spokenFor.current.add(next);');
    expect(code).toContain('keeper((change, say) => commit(say ? change : answeredFor(change)), stands)');
  });
});

it('a drafted profile’s cost, refused, is counted once', async () => {
  const one = world();
  one.elsewhere();
  const record = { date: '2026-12-20', sample: false as const, listCost: 0.01, unreported: 0 };
  expect(await one.keeps()((data) => addExtraSpend(data, record))).toBe('saved');
  expect(one.record()?.extraSpend).toEqual([record]);
});
