import { describe, expect, it } from 'vitest';
import { APPLICATIONS_CSV_HEADER, applicationFolder, isApplicationFolder, MAX_FOLDER_LENGTH, type ApplicationRow } from './applications';
import { holdsAddress, REMOVED, scrubApplication, scrubBrief, scrubLink, scrubPosting, withoutAddresses, withoutName } from './application-scrub';
import { quoteInPost, readBrief, writeBrief, type Brief } from './brief';
import { nameSpans, namesPerson } from './name-match';
import { newPosting, readPostingMd, writePostingMd, type Posting } from './posting';

/** A small seeded generator (mulberry32), so a failing case can be run again. */
function random(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const row = (change: Partial<ApplicationRow> = {}): ApplicationRow => ({
  ...(Object.fromEntries(APPLICATIONS_CSV_HEADER.map((name) => [name, ''])) as ApplicationRow),
  created_on: '2026-11-30',
  company: 'Acme',
  role: 'Frontend engineer',
  status: 'draft',
  folder: '2026-11-30-acme-frontend-engineer',
  ...change,
});

const posting = (text: string, link = ''): Posting => ({ link, source: 'paste', receivedAt: '2026-11-30T09:00:00.000Z', text });

describe('the scrub property (FR-9.5, AC-9.5), on seeded random text', () => {
  const PIECES = ['Jane Doe', 'jane  doe', 'JANE DOE', 'Jané Dóe', 'Janet', 'Doe', 'jane@acme.example', 'JANE@ACME.EXAMPLE', 'removed', '(removed)', 'Ana', 'Banana', ' ', '\n', ', ', '-', 'é', 'Zoë', 'x@y.example', 'mailto:', '%40', `${'\u212A'}ate@acme.example`, '\u0130an@acme.example', '\u017F', 'kate@acme.example'];
  const NAMES = ['Jane Doe', 'Ana', 'removed', 'Removed', 'Zoë', 'e', 'Doe Jane', 'a a'];

  it('leaves no whole match of the name and no address, and ends, for 3,000 inputs', () => {
    const next = random(20261130);
    for (let run = 0; run < 3000; run++) {
      const length = Math.floor(next() * 14);
      let text = '';
      for (let i = 0; i < length; i++) text += PIECES[Math.floor(next() * PIECES.length)];
      const name = NAMES[Math.floor(next() * NAMES.length)] ?? 'Jane Doe';
      const addresses = ['jane@acme.example', 'x@y.example', 'kate@acme.example', '\u0130an@acme.example'.toLowerCase()];
      const out = withoutName(withoutAddresses(text, addresses), name);
      expect(namesPerson(out, name), `run ${run}: ${JSON.stringify(text)} / ${name}`).toBe(false);
      expect(holdsAddress(out, addresses), `run ${run}: ${JSON.stringify(text)}`).toBe(false);
    }
  });

  it('keeps every byte outside the replaced spans, in order', () => {
    const next = random(7);
    for (let run = 0; run < 1000; run++) {
      const words = ['We', 'hire', 'Jane Doe', 'and', 'Ana', 'Banana', 'jane   DOE', 'today.', '\n'];
      let text = '';
      for (let i = 0; i < 10; i++) text += `${words[Math.floor(next() * words.length)]} `;
      const spans = nameSpans(text, 'Jane Doe');
      const out = withoutName(text, 'Jane Doe');
      // Rebuild what the scrub must give from the spans alone.
      let expected = '';
      let at = 0;
      for (const span of spans) {
        expected += text.slice(at, span.start) + REMOVED;
        at = span.end;
      }
      expect(out).toBe(expected + text.slice(at));
    }
  });

  it('ends, and leaves no match, when the name is "removed"', () => {
    const out = withoutName('removed (removed) Removed', 'removed');
    expect(namesPerson(out, 'removed')).toBe(false);
    expect(out).toBe('(—) ((—)) (—)');
  });

  it('never cuts a name out of a longer word ("Ana" in "Banana")', () => {
    expect(withoutName('Banana Labs hires Ana.', 'Ana')).toBe(`Banana Labs hires ${REMOVED}.`);
  });

  it('takes accents and spacing aside, and replaces the original characters', () => {
    expect(withoutName('Ask Jané   Dóe, or jane doe.', 'Jane Doe')).toBe(`Ask ${REMOVED}, or ${REMOVED}.`);
  });
});

describe('a link with an address in it (FIX 1)', () => {
  const addresses = ['jane@acme.example'];

  it('takes the address out of the link and the row the same way, and the posting still reads back', () => {
    const link = 'https://jobs.example/apply?ref=jane@acme.example';
    const made = newPosting({ text: 'We are hiring a frontend engineer to build our checkout and our design system.', link, source: 'paste', receivedAt: '2026-11-30T09:00:00.000Z' });
    expect(made.kind).toBe('ok');
    if (made.kind !== 'ok') return;
    const result = scrubApplication({ row: row({ posting_url: made.posting.link }), extraFields: ['ping jane@acme.example'] }, made.posting, { name: 'Jane Doe', addresses }, false, '2026-12-01');
    const stored = [result.posting!.text, result.posting!.link, ...Object.values(result.application.row), ...result.application.extraFields].join('\n');
    expect(holdsAddress(stored, addresses)).toBe(false);
    expect(result.posting!.link).toBe(result.application.row.posting_url);
    expect(result.posting!.link).toBe('https://jobs.example/apply?ref=(removed)');
    const read = readPostingMd(writePostingMd(result.posting!));
    expect(read).toEqual({ kind: 'ok', posting: result.posting });
    expect(result.posting!.changed).toEqual({ count: 1, on: '2026-12-01' });
    expect(result.changed).toBe(true);
  });

  it('takes out a percent-encoded address, and empties a link that would no longer be a web address', () => {
    expect(scrubLink('https://jobs.example/apply?ref=jane%40acme.example', addresses)).toBe('https://jobs.example/apply?ref=(removed)');
    expect(scrubLink('https://jane@acme.example/jobs', addresses)).toBe('');
    expect(scrubLink('https://jobs.example/apply', addresses)).toBe('https://jobs.example/apply');
    expect(scrubLink('', addresses)).toBe('');
  });
});

describe('which applications lose the name (the caller decides)', () => {
  const person = { name: 'Jane Doe', addresses: ['jane@acme.example'] };
  const text = 'Contact Jane Doe today at jane@acme.example. Jane Doe leads the team.';

  it('an application tied to the lead loses the name and the address', () => {
    const { posting: out } = scrubApplication({ row: row(), extraFields: [] }, posting(text), person, true, '2026-12-01');
    expect(out!.text).toBe(`Contact ${REMOVED} today at ${REMOVED}. ${REMOVED} leads the team.`);
  });

  it('an unrelated application keeps the name, and loses only the address', () => {
    const { posting: out } = scrubApplication({ row: row(), extraFields: [] }, posting(text), person, false, '2026-12-01');
    expect(out!.text).toBe(`Contact Jane Doe today at ${REMOVED}. Jane Doe leads the team.`);
  });

  it('a posting with nothing of the person is not marked changed', () => {
    const before = posting('We are hiring a frontend engineer to build our checkout and our design system.');
    const result = scrubApplication({ row: row(), extraFields: [] }, before, person, true, '2026-12-01');
    expect(result.posting).toBe(before);
    expect(result.changed).toBe(false);
  });

  it('counts a second change and moves its date', () => {
    const first = scrubApplication({ row: row(), extraFields: [] }, posting(text), person, false, '2026-12-01').posting!;
    const second = scrubApplication({ row: row(), extraFields: [] }, { ...first, text: `${first.text} Ana Lima` }, { name: 'Ana Lima', addresses: [] }, true, '2026-12-05').posting!;
    expect(second.changed).toEqual({ count: 2, on: '2026-12-05' });
  });
});

describe('posting.md with and without the changed mark', () => {
  it('writes a posting the app never changed byte for byte as before', () => {
    const plain = posting('Text.');
    expect(writePostingMd(plain)).toBe('---\nlink: ""\nsource: paste\nreceived_at: 2026-11-30T09:00:00.000Z\n---\n\nText.');
  });

  it('refuses a changed mark with no count or no date', () => {
    const file = '---\nlink: ""\nsource: paste\nreceived_at: 2026-11-30T09:00:00.000Z\nchanged_count: 2\n---\n\nText.';
    expect(readPostingMd(file).kind).toBe('invalid');
  });
});

describe('application folders (FIX 2), on seeded random names', () => {
  const ALPHABET = ['a', 'Z', '9', ' ', '-', '.', '/', '\\', '..', 'é', '日本', '😀', '_', '&', 'Ünïcødé', ''];

  it('always makes a name the app accepts, never one in `taken`', () => {
    const next = random(42);
    for (let run = 0; run < 2000; run++) {
      const word = () => {
        let out = '';
        const length = Math.floor(next() * (next() < 0.1 ? 600 : 20));
        for (let i = 0; i < length; i++) out += ALPHABET[Math.floor(next() * ALPHABET.length)];
        return out;
      };
      const company = word();
      const role = word();
      const first = applicationFolder('2026-11-30', company, role);
      expect(isApplicationFolder(first), `run ${run}: ${JSON.stringify([company, role])} → ${first}`).toBe(true);
      // Never a name Windows refuses: it starts with a date, so it is no reserved name, and it never ends with a dot or a space.
      expect(first).toMatch(/^\d{4}-\d{2}-\d{2}-[a-z0-9-]*[a-z0-9]$/);
      expect(/^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i.test(first)).toBe(false);
      const taken = [first, `${first}-2`, `${first}-3`];
      const again = applicationFolder('2026-11-30', company, role, taken);
      expect(isApplicationFolder(again)).toBe(true);
      expect(taken).not.toContain(again);
    }
  });

  it('refuses names the app never makes', () => {
    for (const name of ['', '../x', '2026-11-30-a/b', '2026-11-30-a\\b', '2026-11-30-a..b', '2026-02-30-acme-x', '2026-11-30-Acme', '2026-11-30-acme--x', `2026-11-30-${'a'.repeat(MAX_FOLDER_LENGTH)}`]) {
      expect(isApplicationFolder(name), name).toBe(false);
    }
    expect(isApplicationFolder('2026-11-30-acme-frontend-engineer-2')).toBe(true);
  });
});

describe('addresses written with letters that lower-case oddly (FIX 1)', () => {
  it('finds and cuts the address with the Kelvin sign for K, and ends', () => {
    const out = withoutAddresses('Write to \u212Aate@acme.example today.', ['kate@acme.example']);
    expect(out).toBe('Write to (removed) today.');
    expect(holdsAddress(out, ['kate@acme.example'])).toBe(false);
  });

  it('finds and cuts an address that starts with a dotted capital I, and ends', () => {
    const address = '\u0130an@acme.example';
    const out = withoutAddresses(`Mail ${address}.`, [address.toLowerCase()]);
    expect(out).toBe('Mail (removed).');
    expect(holdsAddress(out, [address.toLowerCase()])).toBe(false);
  });

  it('says an address is there only when it can be cut out', () => {
    for (const text of ['\u017Fam@acme.example', 'SAM@ACME.EXAMPLE', 'sam@acme.exam\u0130ple']) {
      const out = withoutAddresses(text, ['sam@acme.example']);
      expect(holdsAddress(out, ['sam@acme.example']), text).toBe(false);
    }
  });

  it('keeps the lead link a link, or empties it', () => {
    const row = { ...(Object.fromEntries(APPLICATIONS_CSV_HEADER.map((name) => [name, ''])) as ApplicationRow), lead_source_url: 'https://news.example/item?by=jane@acme.example' };
    const result = scrubApplication({ row, extraFields: [] }, null, { name: 'Jane Doe', addresses: ['jane@acme.example'] }, false, '2026-12-01');
    expect(result.application.row.lead_source_url).toBe('https://news.example/item?by=(removed)');
  });
});

describe('a stand-in that would spell the other (nit 1)', () => {
  const post = (text: string): Posting => ({ link: '', source: 'paste', receivedAt: '2026-11-30T09:00:00.000Z', text });

  it('never leaves an address made by the name\'s stand-in', () => {
    const out = scrubPosting(post('Jane Doe@x.y\u00DF'), { name: 'Jane Doe', addresses: ['(removed)@x.y'] }, true, '2026-12-01');
    expect(holdsAddress(out.text, ['(removed)@x.y'])).toBe(false);
    expect(namesPerson(out.text, 'Jane Doe')).toBe(false);
  });

  it('leaves neither the name nor an address in the whole post, for 3,000 seeded inputs', () => {
    const next = random(1130);
    const PIECES = ['Jane Doe', '@x.y', '(removed)', 'removed', '@x.y\u00DF', ' ', 'jane@acme.example', 'Removed@x.y', '(', ')', 'x', '\u212A'];
    const NAMES = ['Jane Doe', 'removed', 'Removed', 'x', 'Jane'];
    const ADDRESSES = [['(removed)@x.y'], ['removed@x.y', 'jane@acme.example'], ['(—)@x.y'], ['@x.y']];
    for (let run = 0; run < 3000; run++) {
      let text = '';
      const length = Math.floor(next() * 12);
      for (let i = 0; i < length; i++) text += PIECES[Math.floor(next() * PIECES.length)];
      const name = NAMES[Math.floor(next() * NAMES.length)] ?? 'Jane Doe';
      const addresses = ADDRESSES[Math.floor(next() * ADDRESSES.length)] ?? [];
      const out = scrubPosting(post(text), { name, addresses }, true, '2026-12-01');
      expect(holdsAddress(out.text, addresses), `run ${run}: ${JSON.stringify(text)} / ${name} / ${addresses.join(',')}`).toBe(false);
      expect(namesPerson(out.text, name), `run ${run}: ${JSON.stringify(text)} / ${name} / ${addresses.join(',')}`).toBe(false);
    }
  });
});

describe('a brief loses the person too, and every quote is checked again (FRD D24)', () => {
  const person = { name: 'Jane Doe', addresses: ['jane@acme.example'] };
  const raw = (text: string): Posting => ({ link: '', source: 'paste', receivedAt: '2026-11-30T09:00:00.000Z', text });

  it('leaves no quote or label naming the person or holding an address, and each quote matches the post or is marked, for 2,000 seeded briefs', () => {
    const next = random(424242);
    const PIECES = ['Jane Doe', 'jane@acme.example', 'React', '3+ years', 'Contact', 'Banana', ' ', 'line\nbreak', '(removed)', 'removed'];
    for (let run = 0; run < 2000; run++) {
      let text = '';
      for (let i = 0; i < 1 + Math.floor(next() * 10); i++) text += `${PIECES[Math.floor(next() * PIECES.length)]} `;
      const words = text.trim().split(/\s+/);
      const from = Math.floor(next() * words.length);
      const quote = words.slice(from, from + 1 + Math.floor(next() * 3)).join(' ');
      const brief: Brief = {
        requirements: [{ id: 'q1', kind: 'must', label: `Need ${quote}`, quote, skills: [] }],
        knockouts: [{ kind: 'place', quote }],
      };
      const byName = next() < 0.5;
      const post = scrubPosting(raw(text), person, byName, '2026-12-01');
      const out = scrubBrief(brief, person, byName, post.text, { skills: [], facts: [] });
      for (const item of [...out.requirements, ...out.knockouts]) {
        const texts = 'label' in item ? [item.quote, item.label] : [item.quote];
        for (const value of texts) {
          expect(holdsAddress(value, person.addresses), `run ${run}: ${value}`).toBe(false);
          if (byName) expect(namesPerson(value, person.name), `run ${run}: ${value}`).toBe(false);
        }
        expect(item.needsReview === true || quoteInPost(post.text, item.quote) !== null, `run ${run}: ${JSON.stringify(text)} / ${item.quote}`).toBe(true);
      }
    }
  });

  it('marks a quote that no longer matches, and never drops it', () => {
    const post = scrubPosting(raw('Write to Jane Doe about React.'), person, true, '2026-12-01');
    const out = scrubBrief({ requirements: [{ id: 'q1', kind: 'must', label: 'React', quote: 'Jane Doe about React', skills: [] }], knockouts: [] }, person, true, post.text, { skills: [], facts: [] });
    expect(out.requirements).toHaveLength(1);
    expect(out.requirements[0]?.quote).toBe('(removed) about React');
    expect(out.requirements[0]?.needsReview).toBeUndefined();
    const lost = scrubBrief({ requirements: [{ id: 'q1', kind: 'must', label: 'x', quote: 'Write to Jane', skills: [] }], knockouts: [] }, person, true, post.text, { skills: [], facts: [] });
    expect(lost.requirements[0]).toMatchObject({ quote: 'Write to Jane', needsReview: true });
  });
});

describe('every string a brief stores loses the person, fields this app does not know included (FIX 1)', () => {
  const person = { name: 'Jane Doe', addresses: ['jane@acme.example'] };
  const raw = (text: string): Posting => ({ link: '', source: 'paste', receivedAt: '2026-11-30T09:00:00.000Z', text });

  it('scrubs unknown fields at any depth, and leaves the known ones as before', () => {
    const post = scrubPosting(raw('We need 3+ years of React. Must overlap 4 hours with Pacific Time.'), person, true, '2026-12-01');
    const known: Brief = {
      requirements: [{ id: 'q1', kind: 'must', label: '3+ years of React', quote: '3+ years of React', skills: [] }],
      knockouts: [{ kind: 'hours', quote: 'Must overlap 4 hours with Pacific Time.' }],
    };
    const withExtras = {
      ...known,
      recruiter: 'Jane Doe <jane@acme.example>',
      requirements: [{ ...known.requirements[0]!, note: 'ask jane@acme.example (Jane Doe)', nested: { list: ['JANE@ACME.EXAMPLE'] } }],
      knockouts: [{ ...known.knockouts[0]!, contact: 'Jane Doe' }],
    } as unknown as Brief;
    const out = scrubBrief(withExtras, person, true, post.text, { skills: [], facts: [] });
    const written = writeBrief(out);
    expect(holdsAddress(written, person.addresses)).toBe(false);
    expect(namesPerson(written, person.name)).toBe(false);
    expect(out.requirements[0]).toMatchObject(known.requirements[0]!);
    expect(out.knockouts[0]).toMatchObject(known.knockouts[0]!);
  });

  it('leaves nothing of the person in the whole written brief, for 2,000 seeded briefs with unknown fields', () => {
    const next = random(77);
    const PIECES = ['Jane Doe', 'jane@acme.example', 'JANE@ACME.EXAMPLE', 'React', 'Contact', ' ', '(removed)', 'x'];
    const pick = () => PIECES[Math.floor(next() * PIECES.length)] ?? '';
    for (let run = 0; run < 2000; run++) {
      let text = '';
      for (let i = 0; i < 1 + Math.floor(next() * 8); i++) text += `${pick()} `;
      const brief = {
        requirements: [{ id: 'q1', kind: 'must', label: `${pick()} ${pick()}`, quote: text.trim().split(/\s+/).slice(0, 2).join(' '), skills: [], [pick() || 'k']: `${pick()} ${pick()}` }],
        knockouts: [{ kind: 'place', quote: pick() || 'x', extra: [pick(), { deep: pick() }] }],
        note: `${pick()} ${pick()}`,
      } as unknown as Brief;
      const post = scrubPosting(raw(text), person, true, '2026-12-01');
      const written = writeBrief(scrubBrief(brief, person, true, post.text, { skills: [], facts: [] }));
      expect(holdsAddress(written, person.addresses), `run ${run}`).toBe(false);
      expect(namesPerson(written, person.name), `run ${run}: ${written}`).toBe(false);
    }
  });
});

describe('a person named like the fields or values of a brief (FIX)', () => {
  const raw = (text: string): Posting => ({ link: '', source: 'paste', receivedAt: '2026-11-30T09:00:00.000Z', text });
  const brief = {
    requirements: [{ id: 'q1', kind: 'must', label: 'React', quote: '3 years of React', skills: ['React'] }],
    knockouts: [{ kind: 'hours', quote: 'overlap 4 hours' }],
    note: 'Reach the quote owner',
  } as unknown as Brief;
  const NAMES = ['quote', 'label', 'requirements', 'knockouts', 'kind', 'id', 'must', 'hours', 'q1', 'skills', 'React', 'version', 'needsReview', 'note'];

  for (const name of NAMES) {
    it(`never throws, reads back, and keeps ids and kinds, for a person named "${name}"`, () => {
      const person = { name, addresses: [] };
      const post = scrubPosting(raw('We need 3 years of React and overlap 4 hours.'), person, true, '2026-12-01');
      const out = scrubBrief(brief, person, true, post.text, { skills: [{ name: 'React', aliases: [], group: 'framework', factIds: [] }], facts: [] });
      const read = readBrief(writeBrief(out));
      expect(read.kind, writeBrief(out)).toBe('ok');
      expect(out.requirements[0]?.id).toBe('q1');
      expect(out.requirements[0]?.kind).toBe('must');
      expect(out.knockouts[0]?.kind).toBe('hours');
      expect(Object.keys(out.requirements[0] ?? {}).filter((key) => key.startsWith('('))).toEqual([]);
    });
  }

  it('reads back ok and holds nothing of the person, for 3,000 seeded briefs over field names and values as names', () => {
    const next = random(99);
    const NAMES_TOO = ['quote', 'label', 'kind', 'id', 'must', 'nice', 'hours', 'place', 'q1', 'skills', 'requirements', 'knockouts', 'Jane Doe', 'removed'];
    const PIECES = [...NAMES_TOO, 'jane@acme.example', 'React', ' ', 'x'];
    const pick = () => PIECES[Math.floor(next() * PIECES.length)] ?? 'x';
    for (let run = 0; run < 3000; run++) {
      const name = NAMES_TOO[Math.floor(next() * NAMES_TOO.length)] ?? 'Jane Doe';
      const person = { name, addresses: ['jane@acme.example'] };
      let text = '';
      for (let i = 0; i < 1 + Math.floor(next() * 8); i++) text += `${pick()} `;
      const input = {
        requirements: [{ id: 'q1', kind: 'must', label: `${pick()} ${pick()}`, quote: text.trim().split(/\s+/).slice(0, 2).join(' '), skills: [], [pick()]: `${pick()} ${pick()}` }],
        knockouts: [{ kind: 'place', quote: pick(), [pick()]: [pick(), { [pick()]: pick() }] }],
        [pick()]: `${pick()} ${pick()}`,
      } as unknown as Brief;
      // A field this app knows, set by the random key, must still hold a value of its own type for the input to be a brief.
      const valid = readBrief(JSON.stringify({ ...input, version: 1 })).kind === 'ok';
      if (!valid) continue;
      const post = scrubPosting(raw(text), person, true, '2026-12-01');
      const out = scrubBrief(input, person, true, post.text, { skills: [], facts: [] });
      const written = writeBrief(out);
      expect(readBrief(written).kind, `run ${run}: ${name}: ${written}`).toBe('ok');
      expect(holdsAddress(written, person.addresses), `run ${run}`).toBe(false);
      for (const requirement of out.requirements) {
        expect(namesPerson(requirement.quote, name), `run ${run}: ${name}`).toBe(false);
        expect(namesPerson(requirement.label, name), `run ${run}: ${name}`).toBe(false);
      }
      // A knockout has no label of its own: a field named so is one this app doesn't know.
      for (const knockout of out.knockouts) expect(namesPerson(knockout.quote, name), `run ${run}: ${name}`).toBe(false);
    }
  });
});

describe('the scrub leaves evidence and readings as they are (ids and enums, no words)', () => {
  const raw = (text: string): Posting => ({ link: '', source: 'paste', receivedAt: '2026-11-30T09:00:00.000Z', text });
  for (const name of ['evidence', 'backed', 'f_1', 'reading', 'fine', 'strength']) {
    it(`for a person named "${name}"`, () => {
      const brief: Brief = {
        requirements: [{ id: 'q1', kind: 'must', label: 'React', quote: '3 years of React', skills: [] }],
        knockouts: [{ kind: 'place', quote: 'US only', reading: 'fine' }],
        evidence: [{ requirementId: 'q1', factIds: ['f_1'], strength: 'backed' }],
      };
      const bank = { skills: [], facts: [{ id: 'f_1', parent: 'r', text: 'x', skills: [], numbers: [], from: { kind: 'self', ref: '' }, flags: {}, order: 0 }] } as unknown as Parameters<typeof scrubBrief>[4];
      const post = scrubPosting(raw('We need 3 years of React. US only.'), { name, addresses: [] }, true, '2026-12-01');
      const out = scrubBrief(brief, { name, addresses: [] }, true, post.text, bank);
      expect(out.evidence).toEqual(brief.evidence);
      expect(out.knockouts[0]?.reading).toBe('fine');
      expect(readBrief(writeBrief(out)).kind).toBe('ok');
    });
  }
});
