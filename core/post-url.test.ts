// What a post's address says on its own (FRD D26). Every account and ID here is invented.

import { describe, expect, it } from 'vitest';
import { isPostHost, postAccountPart } from './post-url';

describe('postAccountPart', () => {
  it('reads the slug of a LinkedIn /posts/ address, on any LinkedIn host', () => {
    for (const host of ['www.linkedin.com', 'linkedin.com', 'uk.linkedin.com']) {
      expect(postAccountPart(`https://${host}/posts/ada-okoro-invented_hiring-activity-7535281884364801234-ab1c`)).toEqual({ platform: 'linkedin', account: 'ada-okoro-invented' });
    }
  });

  it('reads the handle of an X or Twitter status address, on the hosts posterName takes', () => {
    for (const host of ['x.com', 'www.x.com', 'mobile.x.com', 'twitter.com', 'mobile.twitter.com']) {
      expect(postAccountPart(`https://${host}/ada_invented/status/1997000000000000001`)).toEqual({ platform: 'x', account: 'ada_invented' });
    }
  });

  it('finds no account where the address names none', () => {
    for (const url of [
      // An X address with no handle.
      'https://x.com/i/status/1997000000000000001',
      // A LinkedIn feed address: an ID, no account.
      'https://www.linkedin.com/feed/update/urn:li:activity:7535281884364801234/',
      // A /posts/ address with no slug part.
      'https://www.linkedin.com/posts/activity-7535281884364801234',
      // A slug of no letters.
      'https://www.linkedin.com/posts/1234_hiring-activity-7535281884364801234-ab1c',
      // The same paths on hosts that are not LinkedIn or X.
      'https://example.com/posts/ada-okoro-invented_hiring-activity-7535281884364801234-ab1c',
      'https://linkedin.com.example/posts/ada-okoro-invented_hiring-activity-7535281884364801234-ab1c',
      'https://notx.com/ada_invented/status/1997000000000000001',
      // A community thread, a job page, and things that are no address.
      'https://news.ycombinator.com/item?id=90000101',
      'https://www.linkedin.com/jobs/view/123',
      'ftp://x.com/ada_invented/status/1',
      'not a link',
      '',
    ]) {
      expect(postAccountPart(url), url).toBeNull();
    }
  });

  it('only ever answers for an address isPostHost takes', () => {
    expect(isPostHost('https://www.linkedin.com/posts/a_b')).toBe(true);
    expect(isPostHost('https://example.com/posts/a_b')).toBe(false);
  });
});
