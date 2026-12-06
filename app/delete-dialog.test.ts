import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { APPLICATIONS_CSV_HEADER, type ApplicationRow } from '@/core/applications';
import type { AppApplication } from './data';
import { deleteStays } from './delete-dialog';
import { strings } from './strings';

// What the Delete a person dialog says stays (FR-9.5): a delete changes no saved
// CV (FRD D24, the owner's choice of 2026-12-04), so the dialog says so before
// the yes. Nobody here is real.

const d = strings.lead.deleteDialog;
const blank = Object.fromEntries(APPLICATIONS_CSV_HEADER.map((name) => [name, ''])) as ApplicationRow;
const application = (notes?: string): AppApplication => ({
  row: { ...blank, created_on: '2026-12-01', company: 'Acme', role: 'Frontend engineer', status: 'draft', ats: 'unknown', folder: '2026-12-01-acme-frontend-engineer' },
  extraFields: [],
  needsReview: [],
  ...(notes ? { notes } : {}),
});
const [notesOnLead, downloaded, laterHunt] = d.stays;

describe('what stays after a person is deleted (deleteStays)', () => {
  it('the fixed lines are three', () => {
    expect(d.stays).toHaveLength(3);
  });

  it('with no application, says nothing about CVs or application notes', () => {
    for (const data of [{}, { applications: [] }]) expect(deleteStays(data, false)).toEqual([notesOnLead, downloaded, laterHunt]);
  });

  it('with an application, says saved CVs are kept, right after the notes', () => {
    expect(deleteStays({ applications: [application()] }, false)).toEqual([notesOnLead, d.savedCvs, downloaded, laterHunt]);
    expect(deleteStays({ applications: [application('Call on Monday')] }, false)).toEqual([notesOnLead, d.applicationNotes, d.savedCvs, downloaded, laterHunt]);
    // One application with notes among several is enough for the notes line.
    expect(deleteStays({ applications: [application(), application('Mine')] }, false)).toEqual([notesOnLead, d.applicationNotes, d.savedCvs, downloaded, laterHunt]);
  });

  it('with a folder linked, names its daily copies last', () => {
    expect(deleteStays({}, true)).toEqual([notesOnLead, downloaded, laterHunt, d.folderCopies]);
    expect(deleteStays({ applications: [application()] }, true)).toEqual([notesOnLead, d.savedCvs, downloaded, laterHunt, d.folderCopies]);
  });

  it('says the saved-CVs sentence word for word, and promises nothing about what a CV holds', () => {
    expect(d.savedCvs).toBe('CVs you saved for applications are kept as they are too. A line you wrote yourself in one may still mention this person.');
  });

  it('is the dialog’s one list: LeadCard reads no line of it itself', () => {
    const code = readFileSync(new URL('../components/LeadCard.tsx', import.meta.url), 'utf8');
    expect(code).toContain('{deleteStays(data, Boolean(folder), lead).map((line) => (');
    expect(code).not.toMatch(/\.stays\b|applicationNotes|savedCvs|folderCopies|postLink/);
  });
});
