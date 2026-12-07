// Web addresses as the app checks them: http or https only, with a named host, and
// nothing a link could hide (no user name or password). Small and on its own, so
// a screen that only checks a link doesn't load anything else.

/** An address as `https://…`, or `null` when it isn't a web address. One with no scheme is read as https. */
export function webAddress(value: string): string | null {
  const text = value.trim();
  if (!text || /\s/.test(text)) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  if (!url.hostname.includes('.') || url.username || url.password) return null;
  return url.href;
}

/** A host whose last part is a name, not a number: "2.2" and "1.5" in a CV are not addresses. */
export const NAMED_HOST = /\.(?:[a-z]{2,}|xn--[a-z0-9-]+)$/;

/** An address with its scheme, `www.` and trailing slash taken off, to compare two ways of writing it. */
export function bareAddress(href: string): string {
  return href
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .replace(/\/+$/, '');
}
