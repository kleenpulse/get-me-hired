// Which public API reads a job from a pasted link (FRD §11.9, FR-12.2,
// AC-12.1). Only the three ATSes are read; anything else goes to the paste box.
// Hosts are matched exactly, so "boards.greenhouse.io.example.com" is not
// Greenhouse, and each part of a path must look like what the ATS uses
// before it goes into an API address. Nothing here fetches.

export type JobApiCall =
  | { ats: 'greenhouse'; url: string; token: string; id: string }
  /** Ashby has no call for one job: the whole board comes, then the job is found by `findAshbyJob`. */
  | { ats: 'ashby'; url: string; board: string; id: string }
  | { ats: 'lever'; url: string; company: string; id: string }
  /** Not one of the three, or not a link: the paste box. */
  | { ats: 'none' };

/** A board, token or company name as the ATSes write them. */
const NAME = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DIGITS = /^\d{1,20}$/;

export interface JobLinkOptions {
  /**
   * The Greenhouse board token for a company's own careers page, which names
   * the job only with `gh_jid` (§11.9: "plus a known token"). Without it such a
   * link goes to the paste box.
   */
  greenhouseToken?: string;
}

/** The API call for a job link (§11.9), or `none`. */
export function jobApiCall(link: string, options: JobLinkOptions = {}): JobApiCall {
  let url: URL;
  try {
    url = new URL(link.trim());
  } catch {
    return { ats: 'none' };
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return { ats: 'none' };
  const host = url.hostname.toLowerCase();
  const parts = url.pathname.split('/').filter(Boolean);

  if ((host === 'boards.greenhouse.io' || host === 'job-boards.greenhouse.io') && parts.length === 3 && parts[1] === 'jobs') {
    const [token, , id] = parts as [string, string, string];
    if (NAME.test(token) && DIGITS.test(id)) return greenhouse(token, id);
  }
  const ghJid = url.searchParams.get('gh_jid');
  if (ghJid && DIGITS.test(ghJid) && options.greenhouseToken && NAME.test(options.greenhouseToken)) {
    return greenhouse(options.greenhouseToken, ghJid);
  }
  if (host === 'jobs.ashbyhq.com' && parts.length >= 2) {
    const [board, id] = parts as [string, string];
    if (NAME.test(board) && UUID.test(id)) {
      return { ats: 'ashby', url: `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(board)}?includeCompensation=true`, board, id: id.toLowerCase() };
    }
  }
  if ((host === 'jobs.lever.co' || host === 'jobs.eu.lever.co') && parts.length >= 2) {
    const [company, id] = parts as [string, string];
    if (NAME.test(company) && UUID.test(id)) {
      const api = host === 'jobs.eu.lever.co' ? 'api.eu.lever.co' : 'api.lever.co';
      return { ats: 'lever', url: `https://${api}/v0/postings/${encodeURIComponent(company)}/${id.toLowerCase()}`, company, id: id.toLowerCase() };
    }
  }
  return { ats: 'none' };
}

function greenhouse(token: string, id: string): JobApiCall {
  return { ats: 'greenhouse', url: `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(token)}/jobs/${id}`, token, id };
}

/**
 * The job in an Ashby board's answer whose id or `jobUrl` matches, or null.
 * The answer is data from another site, so its shape is checked, not trusted.
 */
export function findAshbyJob(board: unknown, call: { board: string; id: string }): Record<string, unknown> | null {
  if (typeof board !== 'object' || board === null) return null;
  const jobs = (board as { jobs?: unknown }).jobs;
  if (!Array.isArray(jobs)) return null;
  for (const job of jobs) {
    if (typeof job !== 'object' || job === null) continue;
    const entry = job as Record<string, unknown>;
    if (typeof entry.id === 'string' && entry.id.toLowerCase() === call.id) return entry;
    if (typeof entry.jobUrl === 'string' && entry.jobUrl.toLowerCase().replace(/\/+$/, '').endsWith(`/${call.board.toLowerCase()}/${call.id}`)) return entry;
  }
  return null;
}
