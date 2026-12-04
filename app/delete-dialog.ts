// The lines of the Delete a person dialog that say what stays (FR-9.5), as
// plain code so a test can read them. What the delete itself does is erase.ts.

import type { AppData } from './data';
import { strings } from './strings';

const d = strings.lead.deleteDialog;

/**
 * What stays after a person is deleted, one line each, in the dialog's order:
 * - the user's notes on the lead, always;
 * - their notes on applications, when an application holds notes (FR-19.7);
 * - the CVs they saved, when this browser holds an application: no CV version is changed by a delete (FRD D24,
 *   the owner's choice of 2026-12-04). The data doesn't say which application holds one, so the line is said
 *   whenever one could;
 * - the rest of the dialog's fixed lines;
 * - the copies in the linked folder, when one is linked.
 */
export function deleteStays(data: Pick<AppData, 'applications'>, linked: boolean): string[] {
  const applications = data.applications ?? [];
  const [first = '', ...rest] = d.stays;
  return [
    first,
    ...(applications.some((application) => application.notes) ? [d.applicationNotes] : []),
    ...(applications.length > 0 ? [d.savedCvs] : []),
    ...rest,
    ...(linked ? [d.folderCopies] : []),
  ];
}
