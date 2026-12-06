// What a LinkedIn or X post's address says on its own, with no network: whether
// it is on LinkedIn or X at all, and which account it names. Kept apart from
// posts.ts so a screen can ask without loading the hunt.

const POST_HOST = /^(?:(?:[a-z0-9-]+\.)*linkedin\.com|(?:www\.|mobile\.)?(?:x|twitter)\.com)$/i;

/**
 * True when a web address is on LinkedIn or X itself. The post ID decoder reads
 * "linkedin.com/…" anywhere in an address, so an address on another site whose
 * path holds one must not be read as a post.
 */
export function isPostHost(url: string): boolean {
  const text = url.trim();
  if (!URL.canParse(text)) return false;
  const parsed = new URL(text);
  return (parsed.protocol === 'https:' || parsed.protocol === 'http:') && POST_HOST.test(parsed.hostname);
}

/**
 * The account a post's address names, or `null` when it names none: the slug of
 * a LinkedIn `/posts/<slug>_…` address, which is often the poster's name, or the
 * handle of an X `/<handle>/status/…` address (never `/i/status/`, which names
 * no one). Only on LinkedIn or X (`isPostHost`). A feed address such as
 * `/feed/update/urn:li:activity:…` names no account. A company page's slug is
 * the company's name: this can't tell, so a screen says the link "may" hold a
 * name.
 */
export function postAccountPart(url: string): { platform: 'linkedin' | 'x'; account: string } | null {
  if (!isPostHost(url)) return null;
  const parsed = new URL(url.trim());
  if (/linkedin\.com$/i.test(parsed.hostname)) {
    const slug = /^\/posts\/([^/_]+)_/.exec(parsed.pathname)?.[1];
    return slug && /\p{L}/u.test(slug) ? { platform: 'linkedin', account: slug } : null;
  }
  // The same handle posterName reads.
  const handle = /^\/([A-Za-z0-9_]{1,15})\/status/i.exec(parsed.pathname)?.[1];
  return handle && handle.toLowerCase() !== 'i' ? { platform: 'x', account: handle } : null;
}

const LINKEDIN_HOST = /^(?:(?:[a-z0-9-]+\.)*linkedin\.com|(?:www\.)?lnkd\.in)$/i;

/**
 * True when a web address is on LinkedIn, or is one of its short links (lnkd.in),
 * which lead there. Firecrawl can't read a LinkedIn page (FRD §19 finding 16), so
 * the portfolio read refuses one before any request (FRD D28).
 */
export function isLinkedInHost(url: string): boolean {
  const text = url.trim();
  if (!URL.canParse(text)) return false;
  const parsed = new URL(text);
  // "linkedin.com." is the same host as "linkedin.com".
  return (parsed.protocol === 'https:' || parsed.protocol === 'http:') && LINKEDIN_HOST.test(parsed.hostname.replace(/\.$/, ''));
}
