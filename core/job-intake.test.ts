import { describe, expect, it } from 'vitest';
import { decodeEntities, greenhouseContentToText, htmlToText, jobHtmlToText, stripMarkup, TAG_START } from './html-text';
import { findAshbyJob, jobApiCall } from './job-links';
import { MAX_POSTING_CHARS, newPosting, readPostingMd, writePostingMd, type Posting } from './posting';

const UUID = '1b2c3d4e-0000-4a5b-8c9d-0123456789ab';

describe('which API reads a job link (§11.9, AC-12.1)', () => {
  it('resolves the four link forms to their API calls', () => {
    expect(jobApiCall('https://boards.greenhouse.io/acme/jobs/123456')).toEqual({ ats: 'greenhouse', url: 'https://boards-api.greenhouse.io/v1/boards/acme/jobs/123456', token: 'acme', id: '123456' });
    expect(jobApiCall('https://job-boards.greenhouse.io/acme/jobs/123456?gh_src=x')).toMatchObject({ ats: 'greenhouse', url: 'https://boards-api.greenhouse.io/v1/boards/acme/jobs/123456' });
    expect(jobApiCall(`https://jobs.ashbyhq.com/acme/${UUID}`)).toEqual({ ats: 'ashby', url: 'https://api.ashbyhq.com/posting-api/job-board/acme?includeCompensation=true', board: 'acme', id: UUID });
    expect(jobApiCall(`https://jobs.ashbyhq.com/acme/${UUID}/application`)).toMatchObject({ ats: 'ashby' });
    expect(jobApiCall(`https://jobs.lever.co/acme/${UUID}`)).toEqual({ ats: 'lever', url: `https://api.lever.co/v0/postings/acme/${UUID}`, company: 'acme', id: UUID });
    expect(jobApiCall(`https://jobs.eu.lever.co/acme/${UUID.toUpperCase()}`)).toEqual({ ats: 'lever', url: `https://api.eu.lever.co/v0/postings/acme/${UUID}`, company: 'acme', id: UUID });
  });

  it('reads a gh_jid link only with a known board token', () => {
    expect(jobApiCall('https://acme.example/careers?gh_jid=987')).toEqual({ ats: 'none' });
    expect(jobApiCall('https://acme.example/careers?gh_jid=987', { greenhouseToken: 'acme' })).toMatchObject({ ats: 'greenhouse', url: 'https://boards-api.greenhouse.io/v1/boards/acme/jobs/987' });
  });

  it('sends anything else to the paste box, and never a look-alike host or an odd path', () => {
    for (const link of [
      'https://boards.greenhouse.io.example.com/acme/jobs/1',
      'https://evil.example/jobs.lever.co/acme/' + UUID,
      'https://boards.greenhouse.io/acme/jobs/12abc',
      'https://boards.greenhouse.io/../jobs/1',
      `https://jobs.lever.co/acme/not-a-uuid`,
      `https://jobs.ashbyhq.com/acme%2F..%2F/${UUID}`,
      'javascript:alert(1)',
      'not a link',
      'https://wellfound.example/jobs/1',
    ]) {
      expect(jobApiCall(link)).toEqual({ ats: 'none' });
    }
  });

  it('finds the job in an Ashby board by id or link, and checks the answer\'s shape', () => {
    const board = { jobs: [{ id: 'other', jobUrl: 'https://jobs.ashbyhq.com/acme/other' }, { id: UUID.toUpperCase(), title: 'Frontend Engineer' }] };
    expect(findAshbyJob(board, { board: 'acme', id: UUID })).toEqual(board.jobs[1]);
    expect(findAshbyJob({ jobs: [{ jobUrl: `https://jobs.ashbyhq.com/Acme/${UUID}/` }] }, { board: 'acme', id: UUID })).not.toBeNull();
    expect(findAshbyJob({ jobs: 'no' }, { board: 'acme', id: UUID })).toBeNull();
    expect(findAshbyJob(null, { board: 'acme', id: UUID })).toBeNull();
  });
});

describe('job board HTML as plain text (AC-12.2)', () => {
  it('reads Greenhouse\'s entity-encoded content as clean text', () => {
    const content = '&lt;h2&gt;About Acme&lt;/h2&gt;&lt;p&gt;We build tide charts &amp;amp; maps.&lt;/p&gt;&lt;ul&gt;&lt;li&gt;3+ years of React&lt;/li&gt;&lt;li&gt;Overlap 4 hours with UTC&lt;/li&gt;&lt;/ul&gt;';
    expect(greenhouseContentToText(content)).toBe('About Acme\n\nWe build tide charts & maps.\n\n- 3+ years of React\n- Overlap 4 hours with UTC');
  });

  it('lets no tag, script, style, event or javascript: link through', () => {
    const html =
      '<p onclick="steal()">Hello <a href="javascript:alert(1)">apply</a></p><script>alert(1)</script><style>p{}</style>' +
      '<img src=x onerror=alert(1)><iframe src="https://evil.example"></iframe><svg><script>x()</script></svg>' +
      '&lt;script&gt;alert(2)&lt;/script&gt;<!-- note --> end';
    const text = htmlToText(html);
    expect(text).not.toMatch(/onclick|onerror|javascript:|steal|alert\(1\)|x\(\)|iframe|svg|note/);
    // Every real tag is gone. The page's own visible words "<script>alert(2)</script>", which it sent encoded,
    // stay as those words: plain text, which a screen shows as text and can't run.
    expect(text).toBe('Hello apply\n<script>alert(2)</script> end');
  });

  it('keeps headings, paragraphs and list items on their own lines', () => {
    expect(htmlToText('<h1>Role</h1><p>One<br>Two</p><ol><li>First</li><li>Second</li></ol><table><tr><td>Pay</td><td>€50k</td></tr></table>')).toBe(
      'Role\n\nOne\nTwo\n\n- First\n- Second\n\nPay €50k',
    );
  });

  it('decodes entities once, and drops control characters and unknown code points', () => {
    expect(decodeEntities('&amp;lt; &#38; &#x2014; &rsquo; &bogus; &#0; &#x110000;')).toBe('&lt; & — ’ &bogus;  ');
  });
});

describe('posting.md, kept as received (FR-12.3)', () => {
  const text = 'Frontend Engineer at Acme\n\n---\nlink: not the link\nsource: api\n\nWe need 3+ years of React.\nMust overlap 4 hours with Pacific Time.\n';
  const posting: Posting = { link: 'https://boards.greenhouse.io/acme/jobs/123', source: 'greenhouse', receivedAt: '2026-11-30T01:00:00.000Z', text };

  it('reads what it writes, with the text exactly as it came', () => {
    const read = readPostingMd(writePostingMd(posting));
    expect(read).toEqual({ kind: 'ok', posting });
    const startsLikeAHeader: Posting = { ...posting, text: '---\ntitle: fake\n---\nbody' };
    expect(readPostingMd(writePostingMd(startsLikeAHeader))).toEqual({ kind: 'ok', posting: startsLikeAHeader });
  });

  it('keeps a paste as given, checks the link, and takes the time from the caller', () => {
    const made = newPosting({ text, link: 'boards.greenhouse.io/acme/jobs/123', source: 'paste', receivedAt: '2026-11-30T01:00:00.000Z' });
    expect(made).toEqual({ kind: 'ok', posting: { link: 'https://boards.greenhouse.io/acme/jobs/123', source: 'paste', receivedAt: '2026-11-30T01:00:00.000Z', text } });
    expect(newPosting({ text, link: '', source: 'paste', receivedAt: '2026-11-30T01:00:00.000Z' }).kind).toBe('ok');
  });

  it('refuses a bad link, a missing ATS link, a bad time, an empty paste and an over-long one', () => {
    const at = '2026-11-30T01:00:00.000Z';
    expect(newPosting({ text, link: 'javascript:alert(1)', source: 'paste', receivedAt: at })).toEqual({ kind: 'invalid', problem: 'This link is not an http or https address.' });
    expect(newPosting({ text, link: '', source: 'lever', receivedAt: at })).toEqual({ kind: 'invalid', problem: 'A post read from an ATS needs its link.' });
    expect(newPosting({ text, link: '', source: 'paste', receivedAt: 'soon' }).kind).toBe('invalid');
    expect(newPosting({ text: '   \n 12 ', link: '', source: 'paste', receivedAt: at })).toEqual({ kind: 'invalid', problem: 'There is too little text here to be a job post.' });
    expect(newPosting({ text: 'a'.repeat(MAX_POSTING_CHARS + 1), link: '', source: 'paste', receivedAt: at })).toEqual({
      kind: 'invalid',
      problem: 'This post is longer than 100,000 characters.',
    });
  });

  it('refuses a file with no header or an unknown source', () => {
    expect(readPostingMd('just text')).toEqual({ kind: 'invalid', problem: 'posting.md has no header.' });
    expect(readPostingMd('---\nsource: fax\nreceived_at: 2026-11-30T01:00:00Z\n---\n\nx').kind).toBe('invalid');
  });
});

describe('a page shaped to be slow, a closing tag with words, and a ">" in a quoted value', () => {
  const timed = (run: () => unknown) => {
    const start = performance.now();
    run();
    return performance.now() - start;
  };

  it('reads a run of unclosed tags in linear time', () => {
    expect(timed(() => htmlToText('<a '.repeat(100_000)))).toBeLessThan(200);
    expect(timed(() => htmlToText('<li '.repeat(50_000)))).toBeLessThan(200);
    expect(timed(() => greenhouseContentToText('&lt;a '.repeat(100_000)))).toBeLessThan(200);
    expect(timed(() => htmlToText('<a title="'.repeat(30_000)))).toBeLessThan(200);
  });

  it('refuses job HTML past its own limit, with a plain reason', () => {
    expect(jobHtmlToText('<p>x</p>'.repeat(200_000))).toEqual({
      kind: 'too-big',
      problem: "This job's page is longer than 1,000,000 characters. Paste its text instead.",
    });
    expect(jobHtmlToText('&lt;p&gt;Hi&lt;/p&gt;', true)).toEqual({ kind: 'ok', text: 'Hi' });
  });

  it('ends a script at a closing tag with stray words, and keeps what follows', () => {
    expect(htmlToText('<script>x()</script foo="1"><p>After</p>')).toBe('After');
  });

  it('reads a tag whose quoted value holds ">"', () => {
    expect(htmlToText('<a title="a > b" href="https://x.example">link</a> done')).toBe('link done');
  });
});

describe('a posting.md that is not the app\'s own', () => {
  const file = (link: string, source: string) => `---\nlink: "${link}"\nsource: ${source}\nreceived_at: 2026-11-30T01:00:00Z\n---\n\nSome job text.`;

  it('refuses a link that is not http or https, and an ATS post with none', () => {
    expect(readPostingMd(file('javascript:alert(1)', 'paste'))).toEqual({ kind: 'invalid', problem: '"javascript:alert(1)" is not an http or https address.' });
    expect(readPostingMd(file('not a link', 'greenhouse'))).toEqual({ kind: 'invalid', problem: '"not a link" is not an http or https address.' });
    expect(readPostingMd(file('', 'lever'))).toEqual({ kind: 'invalid', problem: 'A post read from an ATS needs its link.' });
  });

  it('still reads a paste with no link, and a normal file', () => {
    expect(readPostingMd(file('', 'paste')).kind).toBe('ok');
    expect(readPostingMd(file('https://jobs.lever.co/acme/1', 'lever')).kind).toBe('ok');
  });
});

describe('a tag whose quotes don\'t pair up', () => {
  it('is removed all the same, so no tag is left standing in the text', () => {
    expect(htmlToText("<a href=x title=don't>stay</a> ok")).toBe('stay ok');
    expect(htmlToText('<p title="<b>">x</p>y')).toBe('x\ny');
    expect(htmlToText("<img src=x onerror=alert(1) title=don't>")).toBe('');
    expect(htmlToText("<ul><li title=it's>One</li></ul>")).toBe('- One');
    expect(htmlToText('<a title="a > b" href="https://x.example">link</a> done')).toBe('link done');
  });

  it('stays linear on many of them', () => {
    const start = performance.now();
    htmlToText("<a title=don't ".repeat(50_000));
    expect(performance.now() - start).toBeLessThan(200);
  });
});

describe('no "<" that could start a tag is left before decoding (AC-12.2)', () => {
  const hostile = [
    `<img src="x" onerror="alert('<')">T`,
    '<img alt="a < b">',
    "<a href=x title=don't>stay</a> ok",
    '<p title="<b>">x</p>y',
    "<img src=x onerror=alert(1) title=don't>",
    "<ul><li title=it's>One</li></ul>",
    '<a title="a > b" href="https://x.example">link</a> done',
    '<p onclick="steal()">Hello <a href="javascript:alert(1)">apply</a></p><script>alert(1)</script>',
    '<script>x()</script foo="1"><p>After</p>',
    '<svg><script>x()</script></svg><iframe src="https://evil.example"></iframe>',
    '<!-- note --><a<b<c>',
    '<a '.repeat(1000),
    '<li '.repeat(1000),
    '<a title="'.repeat(1000),
    '<<script>>alert(1)<</script>>',
    '< /p><!DOCTYPE html><?xml?>',
  ];

  it('holds for every hostile input', () => {
    for (const input of hostile) expect(stripMarkup(input)).not.toMatch(TAG_START);
  });

  it('drops a tag with a "<" in a quoted value, and keeps the words after it', () => {
    expect(htmlToText(`<img src="x" onerror="alert('<')">T`)).toBe('T');
  });

  it('still shows a page\'s encoded visible text as the words it shows', () => {
    expect(htmlToText('&lt;b&gt; is bold')).toBe('<b> is bold');
  });

  it('stays linear when every "<" starts a tag with no ">" after it', () => {
    const start = performance.now();
    stripMarkup('<a'.repeat(200_000));
    expect(performance.now() - start).toBeLessThan(200);
  });
});

describe('the rule holds for any input, not only the ones thought of (AC-12.2)', () => {
  /** A small seeded generator, so a failure can be found again. */
  function generator(seed: number) {
    let state = seed >>> 0;
    return () => {
      state = (state + 0x6d2b79f5) >>> 0;
      let t = state;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const alphabets = [
    ['<', '>', 'a', '/', '!', '?', '"', "'", ' ', '='],
    ['<', '>', '<script', '</script>', '<!--', '-->', '<li', 'img', ' src=q', ' onerror=x', '"', "'", 'p', '<<', '>>', '/', 'T'],
  ];

  it('never leaves a "<" that could start a tag, over 30,000 random strings', () => {
    const random = generator(20261130);
    for (let index = 0; index < 30_000; index++) {
      const alphabet = alphabets[index % alphabets.length] as string[];
      const length = 1 + Math.floor(random() * 16);
      let input = '';
      for (let piece = 0; piece < length; piece++) input += alphabet[Math.floor(random() * alphabet.length)];
      const out = stripMarkup(input);
      if (TAG_START.test(out)) throw new Error(`A tag start survived: ${JSON.stringify(input)} -> ${JSON.stringify(out)}`);
    }
  });

  it('never builds a tag out of layers that each pass peels off', () => {
    for (const input of ['<<<<x>y>z>img src=q onerror=alert(1)>T', '<<<<a>b>c>script>alert(1)<<<<a>b>c>/script>', '<<!>p>']) {
      expect(stripMarkup(input)).not.toMatch(TAG_START);
      expect(htmlToText(input)).not.toMatch(/<img|<script|<p>/i);
    }
  });
});
