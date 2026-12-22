// A refusal on Import's skills, links and details cards is kept by the Bank screen (`held`), since the card goes when
// the tab is left and an add may be refused then. These are first renders: they show that a card says the refusal it is
// drawn with, and that this old line can't take the focus. That one made since does take it, and that a changed row
// takes the line away, need a browser.

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { CardAdd, ImportExtras } from './bank-screen';
import { CvLinksCard, CvSkillsCard, ProfileDetailsCard } from './screens/BankCvExtras';
import type { ProblemStore } from './screens/BankEdit';

vi.mock('./state', () => ({ useApp: () => ({ actions: {} }) }));
// It reads the address as it loads, and there is no window here.
vi.mock('./router', () => ({ setLeaveGuard: () => () => {} }));

const extras: ImportExtras = {
  id: 'x0',
  source: { kind: 'profile' },
  skills: [{ name: 'Zig', group: 'language', held: false, decision: 'keep' }],
  links: [{ url: 'https://ada.example/work', label: '', show: 'ada.example/work', held: false, decision: 'keep' }],
  details: [{ field: 'timeZone', profile: 'UTC+1', bank: 'UTC+3', decision: 'use' }],
};
const store = (text: string | null, outlivesCard?: true): ProblemStore => ({
  problem: text === null ? null : { text, attempt: 4 },
  start: () => {},
  refuse: () => {},
  clear: () => {},
  end: () => {},
  outlivesCard,
});
const draw = (kind: 'skills' | 'links' | 'details', held: ProblemStore) => {
  const adding: CardAdd = { busy: false, run: (work) => work() };
  const props = { extras, held, adding, onChange: () => {}, onDone: () => {} };
  if (kind === 'skills') return renderToStaticMarkup(createElement(CvSkillsCard, props));
  if (kind === 'links') return renderToStaticMarkup(createElement(CvLinksCard, props));
  return renderToStaticMarkup(createElement(ProfileDetailsCard, props));
};
const line = (html: string) => /<p[^>]*role="alert"[^>]*>/.exec(html)?.[0] ?? null;

describe.each(['skills', 'links', 'details'] as const)('the %s card', (kind) => {
  it('says the refusal it is drawn with, in a line that takes no focus', () => {
    const html = draw(kind, store('Nothing was saved.', true));
    expect(html).toContain('Nothing was saved.');
    expect(line(html)).not.toBeNull();
    expect(line(html)).not.toContain('tabindex');
  });

  it('says nothing when none is kept', () => {
    expect(line(draw(kind, store(null, true)))).toBeNull();
  });

  // The Skills tab's store: another browser tab can move a skill card that holds the focus on its line, and the card
  // drawn again must take it back.
  it('would take a lost focus from a store that keeps no line for a card that is gone', () => {
    expect(line(draw(kind, store('Nothing was saved.')))).toContain('tabindex="-1"');
  });
});
