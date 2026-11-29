import { describe, expect, it } from 'vitest';
import { emptyData, withDefaults } from './data';
import { anySourceOn, huntSources, isSourceSwitches } from './sources';

const settings = (community: boolean, funding = true) => ({ ...emptyData().settings, sources: { community, funding } });

describe('sources (FR-10.3)', () => {
  it('are on by default', () => {
    expect(emptyData().settings.sources).toEqual({ community: true, funding: true });
  });

  it('run funding news only with a Firecrawl key, and only while it is switched on (FR-2.3)', () => {
    expect(huntSources(settings(true), false)).toEqual({ funding: false, community: true });
    expect(huntSources(settings(true), true)).toEqual({ funding: true, community: true });
    expect(huntSources(settings(false, false), true)).toEqual({ funding: false, community: false });
  });

  it('say when every source is off, so a hunt would search nothing', () => {
    expect(anySourceOn(settings(true), false)).toBe(true);
    expect(anySourceOn(settings(false), false)).toBe(false);
    expect(anySourceOn(settings(false), true)).toBe(true);
    expect(anySourceOn(settings(false, false), true)).toBe(false);
  });

  it('take only a real true or false', () => {
    expect(isSourceSwitches({ community: false })).toBe(true);
    expect(isSourceSwitches({ community: false, funding: false })).toBe(true);
    for (const bad of [null, 'on', {}, { community: 'false' }, { community: 1 }, { community: true, funding: 'yes' }]) {
      expect(isSourceSwitches(bad)).toBe(false);
    }
  });

  it('fall back to the defaults when saved data holds something else', () => {
    const saved = (sources: unknown) =>
      withDefaults({ ...emptyData(), settings: { ...emptyData().settings, sources: sources as { community: boolean; funding: boolean } } })
        .settings.sources;
    expect(saved({ community: false, funding: false })).toEqual({ community: false, funding: false });
    // Saved before the funding switch existed: funding is on.
    expect(saved({ community: false })).toEqual({ community: false, funding: true });
    expect(saved({ community: 'no', extra: true })).toEqual({ community: true, funding: true });
    expect(saved(undefined)).toEqual({ community: true, funding: true });
  });
});
