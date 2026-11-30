// "Delete a person" (FR-9.5, AC-9.5): takes one person's name and addresses out
// of everything the app stores, and keeps the company lead.
//
// - The lead loses the person. A hook, the about line or the fit line that names
//   them or holds one of their addresses is dropped, not edited: those were
//   copied from a page, and a half-edited quote would misquote it.
// - Saved run reports can't be written again (their inputs aren't kept), so their
//   text is cleaned. Only lines the report writer made for this lead change: its
//   contact line for the person becomes "(removed)", and a hook or fit line that
//   names them goes. Their addresses are taken out of every line. A name is never
//   replaced blindly, so "Ana" leaves "Banana" and other leads alone.
// - An address is matched whole (core/application-scrub.ts, the one rule for
//   every erasure): deleting ana@okoro.example leaves joana@okoro.example and
//   ana@okoro.example.net as they are, and the longer addresses left are
//   counted (longerLeft) so the user is told.
// - A name that is also the company's (an HN poster named "quillstack" at
//   Quillstack) is matched only by the person's addresses, so the company's own
//   facts stay.
// - The user's own notes stay as written. The screen says they may still mention
//   the person.
// - A report the scrub leaves still mentioning them (one the skill wrote, or a
//   line the report writer didn't make for this lead) is listed before the
//   delete (reportsStillNaming), and deleted from this browser only when the
//   user ticks it (deleteShownReports). The run stays, with its report's name
//   and no text (`reportDeleted`), so the folder's copy never comes back.

import { companyDomain } from '@/core/block';
import { valueHoldsPerson, type PersonToFind } from '@/core/person-in-files';
import { foldName, namesPerson } from '@/core/name-match';
import { holdsAddress, longerAddresses, scrubBrief, scrubPosting, scrubRow, withoutAddresses } from '@/core/application-scrub';
import { writeBrief } from '@/core/brief';
import { applicationLeadKey } from '@/core/applications';
import type { ApplicationRecord, RecordPatch } from './storage';
import type { Hook, Lead, Person } from '@/core/lead';
import type { AppData, RunRecord } from './data';
import { strings } from './strings';

const r = strings.report;
const CONTACT = '- Contact: ';
const HOOK = '- Hook: ';
const FIT = '- Fit: ';

/** One line, as the report writer prints every value (`one` in run-report.ts). */
function one(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

// Names are folded and matched in core (name-match.ts), the one rule the CV half's erasure uses too.
const fold = foldName;
export { namesPerson };

/**
 * True when the name can't be told apart from the company: Hacker News names a
 * poster by their username, and a company often posts as itself ("quillstack" at
 * Quillstack). Matching that name would delete the company's own facts, so then
 * only the person's exact addresses are matched in the text.
 */
export function nameIsCompany(name: string, lead: Lead): boolean {
  const wanted = fold(name);
  if (wanted.length < 2) return false;
  const company = fold(lead.company);
  const domain = companyDomain(lead);
  // Every label of the domain but the last: "quillstack" from quillstack.example.
  const labels = domain ? domain.split('.').slice(0, -1) : [];
  return wanted === company || company.split(/[^\p{L}\p{N}]+/u).includes(wanted) || labels.includes(wanted);
}

/** The person's email addresses, in lower case. */
function addressesOf(person: Person): string[] {
  return person.contacts
    .filter((contact) => contact.method === 'email')
    .map((contact) => one(contact.value).toLowerCase())
    .filter((value) => value.length > 0);
}

/** The lead without the person, and the hooks that went with them. */
export function erasePerson(lead: Lead, index: number): { lead: Lead; droppedHooks: Hook[] } {
  const person = lead.people[index];
  if (!person) return { lead, droppedHooks: [] };
  const addresses = addressesOf(person);
  const byName = !nameIsCompany(person.name, lead);
  const names = (text: string) => (byName && namesPerson(text, person.name)) || holdsAddress(text, addresses);
  const droppedHooks = lead.hooks.filter((hook) => names(hook.text));
  return {
    lead: {
      ...lead,
      people: lead.people.filter((_, at) => at !== index),
      hooks: lead.hooks.filter((hook) => !droppedHooks.includes(hook)),
      about: names(lead.about) ? '' : lead.about,
      fit: names(lead.fit) ? '' : lead.fit,
    },
    droppedHooks,
  };
}

/** A run report with the person taken out of the lead's entry, and their addresses out of every line. */
export function scrubReport(report: string, lead: Lead, person: Person, droppedHooks: readonly Hook[]): string {
  const addresses = addressesOf(person);
  const heading = `### ${one(lead.company)}: `;
  const hookLines = new Set(droppedHooks.map((hook) => r.hook(one(hook.text), one(hook.url))));
  const byName = !nameIsCompany(person.name, lead);
  const names = (text: string) => byName && namesPerson(text, person.name);
  const out: string[] = [];
  let inEntry = false;

  for (const line of report.split('\n')) {
    // An entry is a "### Company: …" heading and the lines under it, up to a blank line.
    if (line.startsWith('#') || line.trim() === '') inEntry = line.startsWith(heading);
    if (inEntry && line.startsWith(CONTACT)) {
      const shown = line.slice(CONTACT.length).split(' (')[0] ?? '';
      if (fold(shown) === fold(person.name) || holdsAddress(line, addresses)) {
        // One "(removed)" line for the person, however many addresses they had.
        if (out.at(-1) !== r.contactRemoved) out.push(r.contactRemoved);
        continue;
      }
    }
    if (inEntry && line.startsWith(HOOK) && (hookLines.has(line) || names(line))) continue;
    if (inEntry && line.startsWith(FIT) && names(line)) {
      out.push(r.fit(r.removed));
      continue;
    }
    out.push(withoutAddresses(line, addresses));
  }
  return out.join('\n');
}

/**
 * The data with one person deleted (FR-9.5). `name` guards against a stale
 * index: when the person at `index` isn't `name`, nothing changes and the
 * result is `null`.
 */
export function deletePerson(data: AppData, key: string, index: number, name: string): AppData | null {
  const lead = data.leads.find((entry) => entry.key === key);
  const person = lead?.people[index];
  if (!lead || !person || person.name !== name) return null;
  const erased = erasePerson(lead, index);
  const runs = data.runs.map((run): RunRecord =>
    run.report ? { ...run, report: scrubReport(run.report, lead, person, erased.droppedHooks) } : run,
  );
  return {
    ...data,
    leads: data.leads.map((entry) => (entry.key === key ? erased.lead : entry)),
    runs,
    // Their addresses come out of every application row too (FRD D24). A row's company and role stay: they are the company's.
    applications: (data.applications ?? []).map((application) => scrubRow(application, addressesOf(person)).application),
  };
}

/** The person as the copy scan and the report list look for them, read before a delete; null when they aren't there. */
export function personToFind(data: AppData, key: string, index: number, name: string): PersonToFind | null {
  const lead = data.leads.find((entry) => entry.key === key);
  const person = lead?.people[index];
  if (!lead || !person || person.name !== name) return null;
  return { name: person.name, addresses: addressesOf(person), byName: !nameIsCompany(person.name, lead) };
}

/** A saved report as the delete dialog showed it: its run and file name (two loose reports of one day share an `at`), and its stored text then. */
export interface ShownReport {
  at: string;
  reportName: string;
  date: string;
  /** The stored text when it was shown, before this delete's scrub. */
  text: string;
}

/** True when a run's report holds the person by the copy scan's rule (core/person-in-files.ts). Sample runs never. */
function namesThem(run: RunRecord, find: PersonToFind): boolean {
  return !run.sample && Boolean(run.report) && Boolean(run.reportName) && valueHoldsPerson(run.report ?? '', find);
}

/**
 * The saved reports that would still mention the person after the delete: the
 * delete is worked out on `data` (nothing is changed), then every report it
 * leaves is read by the copy scan's rule. Each comes with its stored text now.
 */
export function reportsStillNaming(data: AppData, key: string, index: number, name: string): ShownReport[] {
  const find = personToFind(data, key, index, name);
  const after = deletePerson(data, key, index, name);
  if (!find || !after) return [];
  // deletePerson maps the runs one to one, so the same place is the same run.
  return after.runs.flatMap((run, at) => {
    const was = data.runs[at];
    return namesThem(run, find) && was?.report && run.reportName ? [{ at: run.at, reportName: run.reportName, date: run.date, text: was.report }] : [];
  });
}

/** The reports that still mention the person, by date and file name. */
export function reportsNaming(data: AppData, find: PersonToFind): { date: string; reportName: string }[] {
  return data.runs.flatMap((run) => (namesThem(run, find) && run.reportName ? [{ date: run.date, reportName: run.reportName }] : []));
}

/**
 * `after` (the delete applied to `before`) with the reports the user ticked
 * deleted. Only a report that is still the one shown is deleted: the same run
 * and file name, the same stored text in `before`, and still mentioning them in
 * `after`. Any other is kept, so nothing is deleted that the user didn't see.
 * The run stays, with its report's name, no text and `reportDeleted`.
 */
export function deleteShownReports(before: AppData, after: AppData, find: PersonToFind, shown: readonly ShownReport[]): { data: AppData; deleted: number } {
  if (shown.length === 0 || before.runs.length !== after.runs.length) return { data: after, deleted: 0 };
  let deleted = 0;
  const runs = after.runs.map((run, at) => {
    const was = before.runs[at];
    const seen = shown.some((item) => item.at === run.at && item.reportName === run.reportName && was?.at === run.at && was.report === item.text);
    if (!seen || !namesThem(run, find)) return run;
    deleted += 1;
    const { report: _report, ...kept } = run;
    return { ...kept, reportDeleted: true as const };
  });
  return deleted > 0 ? { data: { ...after, runs }, deleted } : { data: after, deleted: 0 };
}

/** The email addresses of the person at that place, read before a delete; [] when they aren't there. */
export function addressesAt(data: AppData, key: string, index: number, name: string): string[] {
  const person = data.leads.find((entry) => entry.key === key)?.people[index];
  return person && person.name === name ? addressesOf(person) : [];
}

/**
 * The longer addresses that hold one of the person's addresses, each once,
 * that a delete left as they are in what it scrubs here: the lead's hooks,
 * about and fit line, every report and every application row. Read on the data
 * after the delete; job posts and briefs are read by postingErasure's `left`.
 */
export function longerLeft(data: AppData, key: string, addresses: readonly string[]): string[] {
  if (addresses.length === 0) return [];
  const lead = data.leads.find((entry) => entry.key === key);
  const texts = [
    ...(lead ? [...lead.hooks.map((hook) => hook.text), lead.about, lead.fit] : []),
    ...data.runs.map((run) => run.report ?? ''),
    ...(data.applications ?? []).flatMap((application) => [...Object.values(application.row), ...application.extraFields]),
  ];
  return [...new Set(texts.flatMap((text) => longerAddresses(text, addresses)))];
}

/**
 * What deleting the person does to each stored job post (FRD D24), for the
 * storage to apply to every application record in the save's own transaction.
 * Read from the data before the deletion. Addresses come out of every post; the
 * name only out of a post whose application is tied to this lead
 * (lead_source_url), and never when the name is the company's. Null when the
 * person isn't at that place.
 */
export function postingErasure(
  data: AppData,
  key: string,
  index: number,
  name: string,
  today: string,
  /** Gets each longer address the delete left in a post, its link or its brief (see longerLeft). */
  left?: Set<string>,
): ((record: ApplicationRecord) => RecordPatch | null) | null {
  const lead = data.leads.find((entry) => entry.key === key);
  const person = lead?.people[index];
  if (!lead || !person || person.name !== name) return null;
  const tied = new Set((data.applications ?? []).filter((application) => applicationLeadKey(application.row) === lead.key).map((application) => application.row.folder));
  const byName = !nameIsCompany(person.name, lead);
  const scrubbed = { name: person.name, addresses: addressesOf(person) };
  const bank = { skills: data.bank?.skills ?? [], facts: data.bank?.facts ?? [] };
  return (record) => {
    const named = byName && tied.has(record.folder);
    const posting = scrubPosting(record.posting, scrubbed, named, today);
    // The brief loses the person the same way, and every quote is checked against the post as it is now.
    const brief = record.brief ? scrubBrief(record.brief, scrubbed, named, posting.text, bank) : undefined;
    const briefChanged = record.brief !== undefined && brief !== undefined && writeBrief(brief) !== writeBrief(record.brief);
    if (left) {
      const kept = [posting.text, posting.link, ...(brief ? [writeBrief(brief)] : [])];
      for (const word of kept.flatMap((text) => longerAddresses(text, scrubbed.addresses))) left.add(word);
    }
    if (posting === record.posting && !briefChanged) return null;
    return { ...(posting !== record.posting ? { posting } : {}), ...(briefChanged ? { brief } : {}) };
  };
}
