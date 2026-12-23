// The app's state: the saved data, the clock, and the hunt in progress.
// Screens read it with `useApp()` and change it only through its actions.

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { flushSync } from 'react-dom';
import { sameEntry, type BlockEntry } from '@/core/block';
import { Budget, spentThisMonth } from '@/core/budget';
import { localDate } from '@/core/dates';
import { fundingListings } from '@/core/funding-sources';
import { waitingSteps, type HuntProgress, type HuntResult, type HuntRunner } from '@/core/hunt';
import { NO_USAGE } from '@/core/prices';
import type { Lead, LeadStatus, StatusChange } from '@/core/lead';
import { cleanProfile, missingFields, type Profile } from '@/core/profile';
import type { DocumentText } from '@/core/docx';
import type { DraftResult } from '@/core/profile-draft';
import type { PageDocument } from '@/core/page-text';
import type { PortfolioRead } from './portfolio';
import { classifyProviderError, isProviderId, loadModel, loadSdk, PROVIDER_IDS, PROVIDERS, type KeyId, type ProviderId } from '@/core/providers';
import {
  markEmailed,
  markFollowupSent,
  setStatus,
  undoStatus,
  unmarkEmailed,
  type SetStatusOptions,
} from '@/core/lifecycle';
import { createSampleHunt, type Pause } from '@/core/sample-hunt';
import { buildSamplePipeline } from '@/core/sample-leads';
import { addExtraSpend, emptyData, type AppData, type HuntCheckpoint, type Settings } from './data';
import { applyDisplay, clearDisplayCopy, DEFAULT_DISPLAY, writeDisplayCopy } from './display';
import {
  clearData,
  loadData,
  NewerDataError,
  StorageBlockedError,
  readPersistence,
  requestPersistence,
  saveData,
  saveSealedKeys,
  loadKeyRecord,
  type KeyRecord,
  saveKeys,
  type Persistence,
  type StoredKeys,
} from './storage';
import type { ImportOutcome, Incoming } from './backup';
import { downloadBlob } from './download';
import { addressesAt, deletePerson, deleteShownReports, longerLeft, personToFind, reportsNaming, type ShownReport } from './erase';
import { capAllowsStart, capState, spendRecords, type CapState } from './cap';
import { addFoundOnce, applyBlocks } from './found';
import { readerProblemLines } from './run-report';
import { browserLocks, HUNT_LOCK, withHuntLock } from './hunt-lock';
import { markHunt, markProgress, settleInterrupted } from './interrupted';
import { keeper, type Change, type CommitOutcome } from './keep';
import { clearLeftNotes, leftNotes, takeLeftNotes } from './left-notes';
import { unsavedScreen } from './router';
import { onlyNotesChanged, owedNotes, type NoteHome, type NoteNews } from './owed-notes';
import { useOnline } from './online';
import { guardedSave, settled, type GuardedSettings, type SaveCheck } from './settled';
import { NO_FILTER, type BoardFilter } from './board-filter';
import { shouldRunOnOpen } from './run-on-open';
import { anySourceOn, huntListings, huntSources, stepsWhenLoadFailed } from './sources';
import { needsRekey, TabSync, type RecordOutcome, type TakeBack, type WriteOutcome } from './tab-sync';
import { commitLedger } from './commit-ledger';
import { applyInMemory, editInMemory } from './memory-records';
import type { CvSaved, RecordRead, SaveKind } from './cv-store';
import type { CvVersion } from '@/core/cv';
import { postingErasure } from './erase';
import { allowAgainIn, removeIfSaid, removeSentence, reservedFolders, type Removal, type RemoveTarget } from './application-remove';
import { loadApplicationRecord, loadApplicationRecords, loadFolderHandle, loadSavedState, saveRecordEdits, type ApplicationRecord, type RecordChange } from './storage';
import {
  applicationFolder,
  newApplicationRow,
  setNextAction as setNextActionOn,
  type ApplicationRow,
  type ApplicationStatus,
  type MoveRecord as ApplicationMoveRecord,
  type NextActionResult,
} from '@/core/applications';
import { moveIn, undoMoveIn, type ApplicationMoved } from './applications-board';
import { newPosting } from '@/core/posting';
import type { Brief } from '@/core/brief';
import { emptyBank, sameBank, type Bank as FactBank } from '@/core/bank';
import type { EditResult } from '@/core/bank-edit';

/** Whether a folder is linked, for a sentence that names its files (FR-19.8). False when storage can't be read. */
const folderLinked = async (): Promise<boolean> => (await loadFolderHandle().catch(() => null)) != null;
type FoundVia = ApplicationRow['found_via'];
import type { SettleResult } from './bank-screen';
import type { ClaimValue, Conflict } from '@/core/bank-conflicts';
import type { Acceptance, AcceptResult } from '@/core/bank-import';
import type { SuggestedEntry } from '@/core/write-ups';
import { newPassphrase, openKeys, sealedKeyIds, sealKeys, unlock, WrongPassphraseError, type Unlocked } from '@/core/key-crypto';
import { usd } from './format';
import { strings } from './strings';

export interface HuntState {
  running: boolean;
  sample: boolean;
  progress: HuntProgress | null;
  /** The outcome of the last hunt in this session, in words. */
  message: string | null;
  /** True when that hunt stopped with a problem, so the message is shown as one. */
  failed?: boolean;
}

interface Actions {
  finishWelcome: () => void;
  startSampleMode: () => void;
  clearSampleData: () => void;
  runHunt: () => void;
  cancelHunt: () => void;
  markEmailed: (key: string, personIndex: number) => void;
  unmarkEmailed: (key: string, personIndex: number) => void;
  markFollowupSent: (key: string, personIndex: number) => void;
  /**
   * A manual move (§8.2 rule 5). For "not-now", `snoozeUntil` is the return date
   * (FR-6.12). Returns what Undo needs, or null when nothing moved.
   */
  setStatus: (key: string, status: LeadStatus, options?: SetStatusOptions) => MoveRecord | null;
  /**
   * Saves the notes the user typed over `from` on a lead (FR-6.7), cleaned and capped. They never go into a hunt.
   * Gives what the note now holds: both texts, when another tab changed it meanwhile (owed-notes.ts).
   */
  setNotes: (key: string, notes: string, from: string) => string;
  /** The same for a page that is going away: the words are left behind for the next open (left-notes.ts). */
  leaveNotes: (key: string, notes: string, from: string) => string;
  /**
   * Saves the user's notes on an application (FR-19.7), found by folder, cleaned and capped. Nothing is saved
   * for a folder that can't hold notes (notesFolders). They never go to a model.
   */
  setApplicationNotes: (folder: string, notes: string, from: string) => string;
  /** The same for a page that is going away, as leaveNotes is. */
  leaveApplicationNotes: (folder: string, notes: string, from: string) => string;
  /** Undoes a move within its 10 seconds (FR-6.13). False when the lead changed since, so it can't. */
  undoStatus: (move: MoveRecord) => boolean;
  /**
   * Saves the profile, cleaned first, so what is saved is what `profile.md` can carry. False when it wasn't saved: the
   * change is then taken back, and the form keeps what was typed and says so.
   */
  saveProfile: (profile: Profile) => Promise<boolean>;
  /**
   * Drafts the profile's facts from a document's text (FR-3.1). The screen asks the
   * user before calling it (FR-3.7), and `provider` is the one its question named,
   * whatever another tab has set since. Only the call's cost is saved, toward the
   * monthly cap: the draft goes back to the screen for review, and nothing of it is
   * stored before "Save profile" (FR-3.2).
   */
  draftProfile: (document: DocumentText | PageDocument, signal: AbortSignal, provider: ProviderId | null) => Promise<ProfileDraftOutcome>;
  /**
   * Reads a page the user named as their own through Firecrawl (FR-3.1, FRD D28), only after the screen asked.
   * The cap is checked first against the largest draft a page can make, so no credit is spent on a page the cap
   * would stop. The draft itself is `draftProfile`, and `provider` is the one the question named, as there.
   */
  readPortfolio: (url: string, signal: AbortSignal, provider: ProviderId | null) => Promise<PortfolioRead>;
  /** Runs the app in memory only, after the browser refused to store data. */
  continueWithoutSaving: () => void;
  /** Changes settings that save as they're made: the daily target, the display, the cap, the sources (FR-10.2, FR-10.5). */
  updateSettings: (change: Partial<Pick<Settings, 'dailyTarget' | 'display' | 'monthlyCap' | 'runOnOpen' | 'sources' | 'fundingRegions'>>) => void;
  /**
   * Saves the follow-up rules or the retention period, which change data at once, only if `keep` agrees on the
   * newest data (app/settled.ts). One update: the check, the save and the leads it closes or details it clears all
   * use the same data and the same clock, taken once here. Refused, it returns what `keep` saw, so the caller can
   * ask again about that.
   */
  saveSettingsIf: (change: GuardedSettings, keep: SaveCheck) => { saved: true } | { saved: false; current: AppData; today: string; moment: Date };
  /**
   * Adds entries to the do-not-contact list (FR-5.7) and applies them to saved
   * leads at once: leads on a blocked domain are removed, and blocked people and
   * addresses taken off.
   */
  block: (entries: BlockEntry[]) => void;
  /** Blocks one entry, only while that removes `removes` saved leads: the number the user saw. Else false, and nothing changed. */
  blockIf: (entry: BlockEntry, removes: number) => boolean;
  unblock: (entry: BlockEntry) => void;
  /**
   * Deletes one person's name and contacts everywhere the app stores them, and
   * keeps the company lead (FR-9.5). With `block`, they also go on the
   * do-not-contact list. False when that person isn't at that place any more.
   */
  /**
   * Resolves `deleted`, `gone` when that person isn't at that place any more, or `not-saved` when
   * another tab saved first or storage failed, and nothing was deleted.
   */
  /**
   * `dropReports`: the reports the dialog showed and the user ticked to delete too (FRD D24). The result says what
   * happened: how many of them were deleted, the reports that still mention the person, and how many longer
   * addresses holding one of theirs were left as they are.
   */
  deletePerson: (
    key: string,
    personIndex: number,
    name: string,
    block: BlockEntry | null,
    dropReports?: readonly ShownReport[],
  ) => Promise<{ outcome: 'deleted' | 'gone' | 'not-saved'; longerLeft: number; reportsDeleted: number; reportsStill: { date: string; reportName: string }[] }>;
  /**
   * Downloads a backup ZIP of the real data, and notes the date (FR-9.2). `cvsLeftOut` counts the stored CVs no
   * file can hold (backup.ts, cvFile), for the screen to say. `not-made`: no file was given, and no date noted.
   */
  exportBackup: () => Promise<{ kind: 'made'; cvsLeftOut: number } | { kind: 'not-made' }>;
  /**
   * Brings a read backup in, merged by lead key (FR-6.8). The profile and the fact bank are
   * replaced only when the user says so. Resolves with what happened.
   */
  importBackup: (incoming: Incoming, replaceProfile: boolean, replaceBank: boolean, replaceApplications?: boolean) => Promise<ImportOutcome>;
  /**
   * Starts an application from a pasted job post (FR-12.1, FR-12.3): its row and its post are saved in one
   * transaction (FRD D24). `not-saved` when another tab saved first or storage failed, `not-read` when the
   * applications held here couldn't be read: nothing was made.
   *
   * With `leadKey` it is started from that lead (FR-12.10), which is never changed. `lead` says what became
   * of the tie: `tied`, `untied` (the company is no longer the lead's, or the lead has no address to tie
   * to), or `gone` (the lead left since the form opened: the application is made, tied to nothing).
   */
  createApplication: (input: { text: string; link: string; company: string; role: string; foundVia: FoundVia; leadKey?: string }) => Promise<
    { kind: 'ok'; folder: string; lead: 'none' | 'tied' | 'untied' | 'gone' } | { kind: 'invalid'; problem: string } | { kind: 'not-saved' } | { kind: 'not-read' }
  >;
  /**
   * Moves an application by §8.4's rules, on the user's word only (§8.5). A move that was made carries its
   * record, taken from the row the save saw, so the board can offer to undo it.
   */
  moveApplication: (folder: string, to: ApplicationStatus) => Promise<ApplicationMoved>;
  /**
   * Undoes one move made on the board (§8.5, undoMove): only while the row is the one that move was made on
   * and still as the move left it. "changed" when it moved again or was changed since, "gone" when no row
   * is on that folder.
   */
  undoApplicationMove: (record: ApplicationMoveRecord) => Promise<'undone' | 'changed' | 'gone' | 'not-saved'>;
  /**
   * Sets an application's next-action date (FR-19.7), or clears it with an empty `day`, on the user's word
   * only. `day` is the saved date when it was saved.
   */
  setNextAction: (folder: string, day: string) => Promise<{ kind: 'ok'; day: string } | { kind: 'refused'; reason: string }>;
  /**
   * The confirm's sentence for removing this application now (FR-19.8, application-remove.ts): what goes, what
   * stays, and whether a file can bring it back. Null when the entry at that place is no longer the one shown.
   */
  removalSentence: (target: RemoveTarget) => Promise<string | null>;
  /**
   * Removes an application from this browser (FR-19.8), only while its confirm sentence is still `shown`: the
   * sentence is worked out again from the newest data in the same step as the change. The row goes, and with
   * the last row on a folder name the app made, its record in the same save and its name onto the list of
   * removed applications. No file is touched. "changed" carries the sentence to ask again with; "gone" means
   * the entry is no longer the one shown, and nothing was removed.
   */
  removeApplication: (
    target: RemoveTarget,
    shown: string,
  ) => Promise<{ kind: 'ok'; listed: boolean } | { kind: 'changed'; sentence: string } | { kind: 'gone' } | { kind: 'not-saved' }>;
  /** Takes a name off the list of removed applications, so a file can bring that application back (FR-19.8). False when it wasn't saved. */
  allowApplicationAgain: (folder: string) => Promise<boolean>;
  /** Whether a folder is linked now, by the same read the removal's confirm uses, so the words beside it agree with it. */
  folderLinked: () => Promise<boolean>;
  /**
   * What is saved, rows and posts from one read, for a save to the linked folder (FRD D24). With saving off, what is
   * in memory. `stands` is false once everything was deleted since: then the save must bring nothing in here.
   */
  savedSnapshot: () => Promise<{ data: AppData; records: ApplicationRecord[]; stands: () => boolean }>;
  /**
   * Saves an application's brief on its own (FR-12.5), over the copy read (`readAt`, its writtenAt then).
   * `stale` when the record changed or went since; `newer` when the data is in a newer format. Nothing is
   * written then. On `saved`, `writtenAt` is the record's new count.
   */
  saveBrief: (folder: string, readAt: number, brief: Brief) => Promise<{ outcome: RecordOutcome; writtenAt: number }>;
  /**
   * Sets an application's CV version, or clears it with null (FR-14.1, FRD D24), over the copy of its record
   * read (`read`, from readOf in cv-save.ts). A version is checked first, against the bank in the newest
   * data, by the rule `kind` gives (cv-store.ts): one that fails is refused with why, and the record is not written. The version goes into the record
   * in the data's transaction, where storage keeps its list of such records. The Saved CV card calls it (SavedCvCard.tsx).
   */
  saveCv: (folder: string, read: RecordRead, cv: CvVersion | null, kind: SaveKind) => Promise<CvSaved>;
  /** An application's record (its post), read with the data it belongs to. Null when it has none. */
  readApplication: (folder: string) => Promise<ApplicationRecord | null>;
  /**
   * Adds a suggested entry to the fact bank as the user decided (FR-11.6). It is applied to the
   * newest data, so a bank another tab changed is built on, never written over (FRD D24). On a
   * problem nothing changes, and the result says why.
   */
  acceptSuggestion: (entry: SuggestedEntry, acceptance: Acceptance) => Promise<AcceptResult>;
  /**
   * Edits the fact bank by hand (FR-11.8): the change runs on the bank in the newest data, inside the
   * save, so another tab's bank is built on, and the answer is the one applied. `not-saved` when
   * another tab saved at the same moment or storage failed, `not-read` when the stored applications couldn't be
   * read first: nothing changed.
   */
  /**
   * Applies a bank edit to the newest bank. `reserved` holds the fact ids stored evidence names, for a new
   * fact to avoid; stored briefs are brought in line with the new bank in the same save (FRD D24).
   * `applicationsChanged` counts applications a requirement of which changed its skills, for the screen to say.
   */
  editBank: (change: (bank: FactBank, reserved: ReadonlySet<string>) => EditResult) => Promise<(EditResult & { applicationsChanged?: number }) | { kind: 'not-saved' } | { kind: 'not-read' }>;
  /** How many applications' evidence links any of these facts (for a delete confirm). */
  applicationsLinking: (factIds: readonly string[]) => Promise<number>;
  /** How many applications have a requirement that names this skill (for the delete confirm). */
  applicationsNaming: (skill: string) => Promise<number>;
  /** Applies the user's pick for a conflict to the fact bank (FR-11.7), to the newest data. */
  settleConflict: (conflict: Conflict, pick: { option: number } | { typed: ClaimValue }) => Promise<SettleResult>;
  /**
   * Stores a key that passed its test. A provider's key also makes it the one hunts
   * use. Rejects if storage fails.
   */
  saveKey: (id: KeyId, key: string) => Promise<void>;
  /** Deletes a key from storage at once (AC-10.1). Rejects if storage fails. */
  removeKey: (id: KeyId) => Promise<void>;
  deleteEverything: () => Promise<void>;
  /** Opens the encrypted keys for this tab. `wrong`: the passphrase isn't right; `damaged`: the stored keys can't be read. */
  unlockKeys: (passphrase: string) => Promise<'unlocked' | 'wrong' | 'damaged'>;
  /** Encrypts the stored keys with a new passphrase, or changes it while unlocked. */
  setPassphrase: (passphrase: string) => Promise<void>;
  /** Stores the keys plain again. Only while unlocked. */
  removePassphrase: () => Promise<void>;
  /** Forgets the keys in this tab until the passphrase is entered again. */
  lockKeys: () => void;
  /** A forgotten passphrase: deletes every stored key. Nothing can be recovered. */
  forgetKeys: () => Promise<void>;
  setBoardFilter: (filter: BoardFilter) => void;
  setApplicationsView: (view: ApplicationsView) => void;
  /**
   * Records a hunt that stopped partway as a cancelled run, with what it spent and found
   * (FR-4.15). With `runAgain`, a new hunt then starts.
   */
  settleInterrupted: (runAgain: boolean) => void;
  /** Hides the note that another tab changed the data. */
  dismissChangedElsewhere: () => void;
}

/** How drafting a profile ended. `locked`: the keys are encrypted and this tab hasn't unlocked them. */
export type ProfileDraftOutcome = DraftResult | { kind: 'no-key' } | { kind: 'locked' };

/** Applications as a list or as a board by status (FR-19.3). */
export type ApplicationsView = 'list' | 'board';

/** What Undo needs about one move (FR-6.13). */
export interface MoveRecord {
  key: string;
  /** The lead as it was before the move. */
  before: Lead;
  /** The move's own history entry. */
  entry: StatusChange;
}

export interface AppState {
  /** False until the saved data has been read. */
  ready: boolean;
  data: AppData;
  now: Date;
  /** The user's local date, `YYYY-MM-DD`. */
  today: string;
  persistence: Persistence | 'unknown';
  /** True when the last save failed, so the user can be told. */
  saveFailed: boolean;
  /** Why the saved data could not be opened. Nothing is saved over it while this is set. */
  loadFailed: false | 'broken' | 'newer' | 'blocked';
  /** True when the user chose to go on in a browser that won't store data. Nothing is saved. */
  savingOff: boolean;
  /**
   * Set when another tab's data was read in and something here gave way to it:
   * `dropped`, a save here was refused; `draft-kept`, unsaved form changes here were kept;
   * `keys-locked`, another tab changed the key passphrase, so the keys here were locked;
   * `both-notes`, another tab changed a note typed over here, and it now holds both (owed-notes.ts).
   */
  changedElsewhere: false | 'dropped' | 'draft-kept' | 'keys-locked' | 'both-notes';
  /**
   * The key passphrase (FR-10.4): `none`, keys are stored plain; `locked`, they're
   * encrypted and this tab hasn't been given the passphrase; `unlocked`, it has;
   * `damaged`, the stored keys can't be read, and can only be removed.
   */
  keyLock: KeyLock;
  /** Counts the times another tab's saved data was read in. Data's card for the linked folder uses it as a key, so it reads the link again. */
  reloads: number;
  /**
   * Counts the times this tab started over because everything was deleted in another one. A screen keyed by it alone
   * stays through every other read. A limit: when that other tab has saved past the revision this tab held before the
   * delete is seen here, the read looks like an ordinary one (tab-sync.ts), so nothing starts over, and a call still
   * running goes on.
   */
  starts: number;
  /**
   * A hunt that stopped partway, found on open with no tab hunting (FR-4.15). `null`
   * otherwise. Settle it with actions.settleInterrupted.
   */
  interruptedHunt: HuntCheckpoint | null;
  /** Counts records other tabs saved on their own: an open application reads its record again when it moves. */
  recordsTick: number;
  /**
   * The Board's search and filters (FR-6.6). Kept here, above the screens, so another
   * tab's save doesn't clear a search. In memory only: never saved, gone on reload.
   */
  boardFilter: BoardFilter;
  /** Whether Applications shows its list or its board (FR-19.3). In memory only, as the Board's filter: never saved, gone on reload. */
  applicationsView: ApplicationsView;
  /**
   * The providers that have a key saved. The keys themselves stay inside the
   * provider component, so no screen can show or log one by accident.
   */
  keyProviders: ProviderId[];
  /** True when a Firecrawl key is saved, so funding news can run (FR-2.3). Saved, not unlocked: see keyLock. */
  readerKey: boolean;
  hunt: HuntState;
  actions: Actions;
}

/** `damaged`: the stored keys are encrypted but can't be read. They can only be removed. */
export type KeyLock = 'none' | 'locked' | 'unlocked' | 'damaged';

function providersWithKeys(keys: StoredKeys): ProviderId[] {
  return PROVIDER_IDS.filter((id) => Boolean(keys[id]));
}

/** Everything that has a key: the providers, then Firecrawl. */
function keyIdsWith(keys: StoredKeys): KeyId[] {
  return [...providersWithKeys(keys), ...(keys.firecrawl ? (['firecrawl'] as const) : [])];
}

const AppContext = createContext<AppState | null>(null);

export function useApp(): AppState {
  const state = useContext(AppContext);
  if (!state) throw new Error('useApp must be used inside <AppProvider>');
  return state;
}

const CLOCK_MS = 30_000;
/** Where the tabs of this app tell each other that something was saved. */
const CHANNEL = 'get-me-hired';
const IDLE_HUNT: HuntState = { running: false, sample: false, progress: null, message: null };

/** Waits `ms`, and ends early with `false` when the hunt is cancelled. */
const pause: Pause = (ms, signal) =>
  new Promise((resolve) => {
    if (signal.aborted) return resolve(false);
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve(true);
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      resolve(false);
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });

function replaceLead(data: AppData, key: string, change: (lead: Lead) => Lead): AppData {
  let changed = false;
  const leads = data.leads.map((lead) => {
    if (lead.key !== key) return lead;
    const next = change(lead);
    if (next !== lead) changed = true;
    return next;
  });
  return changed ? { ...data, leads } : data;
}

function providerName(provider: ProviderId | null): string {
  return provider ? PROVIDERS[provider].name : strings.hunt.yourProvider;
}

/** The outcome of a hunt, in words. */
function huntMessage(result: HuntResult, added: number, provider: ProviderId | null, data: AppData, today: string): string {
  if (result.status === 'failed') {
    // A hunt stopped at the cap names it, and says when the month's total leaves calls out (AC-4.13).
    const cap =
      result.problem === 'cap-reached'
        ? { usd: usd(data.settings.monthlyCap), partial: spentThisMonth(data.runs, today).partial || (result.usage?.unreported ?? 0) > 0 }
        : undefined;
    return strings.hunt.failed(result.problem ?? 'unknown', providerName(provider), added, cap);
  }
  if (result.status === 'cancelled') return strings.hunt.cancelled(result.leads.length);
  const outcome = added === 0 ? strings.hunt.nothingNew : strings.hunt.finished(added);
  return [
    outcome,
    ...readerProblemLines(result.readerProblems ?? []),
    result.failedSources?.length ? strings.hunt.failedSources(result.failedSources) : '',
    result.unread ? strings.hunt.unread(result.unread) : '',
  ]
    .filter(Boolean)
    .join(' ');
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [data, setData] = useState<AppData>(emptyData);
  const [now, setNow] = useState(() => new Date());
  const [persistence, setPersistence] = useState<AppState['persistence']>('unknown');
  const [saveFailed, setSaveFailed] = useState(false);
  const [loadFailed, setLoadFailed] = useState<AppState['loadFailed']>(false);
  const [savingOff, setSavingOff] = useState(false);
  // The same flag for the actions, which are made once and don't see new renders.
  const savingOffRef = useRef(false);
  // What has a key saved: AI providers, and Firecrawl. Never the keys themselves.
  const [savedKeys, setSavedKeys] = useState<KeyId[]>([]);
  const keyProviders = useMemo(() => savedKeys.filter(isProviderId), [savedKeys]);
  const readerKey = savedKeys.includes('firecrawl');
  // The keys themselves. Never put in React state or context (see AppState.keyProviders).
  const keys = useRef<StoredKeys>({});
  // The AES key derived from the passphrase, while this tab is unlocked. Memory only, never
  // stored or sent to other tabs, so each tab asks once and a reload asks again (FR-10.4).
  const unlocked = useRef<Unlocked | null>(null);
  const [keyLock, setKeyLock] = useState<KeyLock>('none');
  const keyLockRef = useRef<KeyLock>('none');
  keyLockRef.current = keyLock;
  const [hunt, setHunt] = useState<HuntState>(IDLE_HUNT);

  const today = localDate(now);
  const huntControl = useRef<AbortController | null>(null);
  const askedToPersist = useRef(false);
  const loaded = useRef<AppData | null>(null);
  // The copies a commit writes itself, with its records: the save effect leaves them to it (commit-ledger.ts).
  const committed = useRef(commitLedger<AppData>());
  // Notes typed here that no write has stored yet, put back when a refused save shows another copy (owed-notes.ts).
  const typedNotes = useRef(owedNotes());
  // Leaves them behind when the page goes before they are stored (left-notes.ts).
  const [left] = useState(() => leftNotes());
  // Copies nobody need hear about when they are dropped: they differ from the one handed to a write before them by notes
  // alone, or by a change that is answered for elsewhere (answeredFor).
  const spokenFor = useRef(new WeakSet<AppData>());
  // True while this tab's last write failed, for the `dropped` event: TabSync has reset its own by then.
  const lastWriteFailed = useRef(false);
  // The newest data, for code that runs outside a render (a hunt finishing).
  const latest = useRef(data);
  latest.current = data;
  // Tells the other tabs of this app that the saved data changed.
  const channel = useRef<BroadcastChannel | null>(null);
  const [changedElsewhere, setChangedElsewhere] = useState<AppState['changedElsewhere']>(false);
  const [reloads, setReloads] = useState(0);
  const [starts, setStarts] = useState(0);
  /** Says what became of notes typed here, when it isn't simply that they were saved. */
  const tellNotes = useCallback((news: NoteNews) => {
    if (news) setChangedElsewhere(news === 'both' ? 'both-notes' : 'dropped');
  }, []);
  const [boardFilter, setBoardFilter] = useState<BoardFilter>(NO_FILTER);
  const [applicationsView, setApplicationsView] = useState<ApplicationsView>('list');
  const online = useOnline();
  const [interruptedHunt, setInterruptedHunt] = useState<HuntCheckpoint | null>(null);
  // Counts the times a record may have changed in another tab, so an open application reads its record again.
  const [recordsTick, setRecordsTick] = useState(0);

  // Keeps this tab in step with the others: ordered writes over the right revision, and
  // never a copy built before another tab's data was read in (tab-sync.ts).
  const sync = useRef<TabSync | null>(null);
  /**
   * Everything was deleted, here or in another tab: this tab starts over from `fresh`, and keeps nothing it held. A
   * hunt running here stops, and nothing of it is saved (huntWith asks TabSync.hold).
   */
  const startOver = useCallback((fresh: AppData) => {
    huntControl.current?.abort();
    typedNotes.current.clear();
    keys.current = {};
    unlocked.current = null;
    setKeyLock('none');
    setSavedKeys([]);
    // No word about a save from before: what it held was deleted.
    lastWriteFailed.current = false;
    setSaveFailed(false);
    setChangedElsewhere(false);
    loaded.current = fresh;
    setHunt(IDLE_HUNT);
    setData(fresh);
  }, []);
  if (!sync.current) {
    sync.current = new TabSync(
      { load: loadData, save: saveData, saveRecords: saveRecordEdits },
      {
        replace: (read, deleted) => {
          if (deleted) {
            flushSync(() => {
              startOver(read);
              setReloads((count) => count + 1);
              setStarts((count) => count + 1);
            });
            return;
          }
          // Notes typed here and not stored yet go on the copy read. It then differs from `loaded`, so it is saved.
          const { data: next, news } = typedNotes.current.onto(read);
          // Only another tab's hunt progress changed: take it in, but don't make the linked folder's card start over.
          const rekey = needsRekey(latest.current, next);
          loaded.current = read;
          // Rendered at once, as a restore is: what is queued behind the read (a change that changed nothing, made
          // on the copy this replaces) is answered 'dropped' right after it, and the screen that hears that answer
          // must already show the copy read, or it would say it over a copy that is about to go.
          flushSync(() => {
            setData(next);
            tellNotes(news);
            if (!rekey) return;
            setReloads((count) => count + 1);
            // Profile with unsaved changes keeps them (profile-follow.ts). Say so.
            if (unsavedScreen() === 'profile') setChangedElsewhere((current) => current || 'draft-kept');
          });
        },
        // A copy that only held notes lost nothing: they were put back. After a failed write it may have held more.
        // One that only held a saved profile is answered for by the form: it keeps what was typed, and says so.
        dropped: (copy) => {
          if (!spokenFor.current.has(copy) || lastWriteFailed.current) setChangedElsewhere('dropped');
        },
        // Another tab saved data in a newer format (FRD D24). This tab can't save any more, so a hunt
        // running here stops before it spends more than it could record, and the app asks for a reload.
        newer: () => {
          huntControl.current?.abort();
          setLoadFailed('newer');
        },
        // A change that wasn't saved came off the screen (TakeBack). Rendered at once, so no other change lands on
        // the copy it replaces; not re-keyed, so the caller's "not saved" sentence and typed words stay.
        restore: (next) => {
          loaded.current = next;
          flushSync(() => setData(typedNotes.current.again(next)));
        },
      },
    );
  }
  const tabSync = sync.current;

  /**
   * Takes in the keys record as stored. Sealed keys open only with the key this tab already
   * holds for that same record. When another tab set, changed or removed the passphrase,
   * that key no longer fits, so the keys here lock, and the app says so.
   */
  const takeKeys = useCallback(async (record: KeyRecord) => {
    if (record.kind === 'damaged') {
      unlocked.current = null;
      keys.current = {};
      setSavedKeys([]);
      setKeyLock('damaged');
      return;
    }
    if (record.kind === 'plain') {
      unlocked.current = null;
      keys.current = record.keys;
      setSavedKeys(keyIdsWith(record.keys));
      setKeyLock('none');
      return;
    }
    setSavedKeys(sealedKeyIds(record.sealed));
    const held = unlocked.current;
    if (held) {
      try {
        keys.current = await openKeys(record.sealed, held);
        setKeyLock('unlocked');
        return;
      } catch (error) {
        // The held key fits the record but an entry won't open: damaged, not changed elsewhere.
        if (!(error instanceof WrongPassphraseError)) return takeKeys({ kind: 'damaged' });
        setChangedElsewhere((current) => current || 'keys-locked');
      }
    }
    unlocked.current = null;
    keys.current = {};
    setKeyLock('locked');
  }, []);

  /** Reads the saved data and keys again, after another tab changed them. */
  const readAgain = useCallback(async () => {
    await tabSync.reload();
    await takeKeys(await loadKeyRecord());
  }, [tabSync, takeKeys]);

  /** What a write's outcome means here: the banner, and the other tabs told of a save. */
  const wrote = useCallback((outcome: WriteOutcome) => {
    if (outcome === 'saved') {
      lastWriteFailed.current = false;
      setSaveFailed(false);
      channel.current?.postMessage('saved');
    } else if (outcome === 'failed') {
      lastWriteFailed.current = true;
      setSaveFailed(true);
    }
  }, []);

  /**
   * Writes the data, and tells the other tabs: 'records' too when application records were written with it (a deleted
   * person, an import, a bank change, a saved CV), since an open application reads its record again only for that.
   * A copy another tab made stale is never written.
   */
  const write = useCallback(
    async (next: AppData, records?: RecordChange, takeBack?: TakeBack): Promise<WriteOutcome> => {
      const outcome = await tabSync.write(next, records, takeBack);
      wrote(outcome);
      if (outcome === 'saved' && records) channel.current?.postMessage('records');
      if (outcome === 'saved') typedNotes.current.stored(next);
      return outcome;
    },
    [tabSync, wrote],
  );

  /**
   * For a change that changed nothing: writes nothing, unless this tab's last write failed, when the copy is
   * written again (TabSync.settle). Only a write that happened clears the banner or tells the other tabs.
   */
  const settleWrite = useCallback(
    async (next: AppData): Promise<WriteOutcome> => {
      const settled = await tabSync.settle(next);
      if (settled.wrote) wrote(settled.outcome);
      if (settled.wrote && settled.outcome === 'saved') typedNotes.current.stored(next);
      return settled.outcome;
    },
    [tabSync, wrote],
  );

  /**
   * A copy goes to a write: it is what the next one is compared with. `carriesMore`: the write holds records, or its
   * caller says itself when it wasn't saved, so it is never taken for typed notes alone.
   */
  const handOver = useCallback((next: AppData, carriesMore: boolean) => {
    if (!carriesMore && onlyNotesChanged(loaded.current, next)) spokenFor.current.add(next);
    loaded.current = next;
  }, []);

  /** The first real save asks the browser to keep the data (AC-9.1), once. */
  const persistOnce = useCallback(() => {
    if (askedToPersist.current) return;
    askedToPersist.current = true;
    requestPersistence().then(setPersistence, () => setPersistence('unsupported'));
  }, []);

  // Application records for a session that can't store anything (memory-records.ts).
  const memoryRecords = useRef(new Map<string, ApplicationRecord>());

  // What pages left behind as they went is taken in before the first read, once per page load: the effect below runs
  // twice in development, and its second run must hear what came of the first's. When it fails, the records stay for
  // the next open, and the app opens as it would without them.
  const takenIn = useRef<Promise<NoteNews> | null>(null);

  // Read the saved data once.
  useEffect(() => {
    let active = true;
    let news: NoteNews = null;
    takenIn.current ??= takeLeftNotes().then(
      (taken) => {
        if (taken.wrote && typeof BroadcastChannel !== 'undefined') {
          // This tab's own channel opens only once the data is read.
          const tabs = new BroadcastChannel(CHANNEL);
          tabs.postMessage('saved');
          tabs.close();
        }
        return taken.news;
      },
      () => null,
    );
    takenIn.current
      .then((cameOfIt) => {
        news = cameOfIt;
        return loadData();
      })
      .then((saved) => {
        if (!active) return;
        const first = tabSync.start(saved);
        if (first) {
          loaded.current = first;
          setData(first);
          tellNotes(news);
        }
        // Keys are read only once the data opened, so a broken store shows one error, not two.
        return loadKeyRecord().then((record) => (active ? takeKeys(record) : undefined));
      })
      .catch(
        (error: unknown) =>
          active &&
          setLoadFailed(
            error instanceof NewerDataError ? 'newer' : error instanceof StorageBlockedError ? 'blocked' : 'broken',
          ),
      )
      .finally(() => active && setReady(true));
    readPersistence()
      .then((value) => active && setPersistence(value))
      .catch(() => active && setPersistence('unsupported'));
    return () => {
      active = false;
    };
  }, []);

  // Save after every change. The first real save also asks the browser to keep the data (AC-9.1). A copy a commit
  // made is written by that commit, with its records in the same transaction (FRD D24): this effect runs inside
  // the commit's flushSync, before the commit writes, so it must not write that copy too.
  useEffect(() => {
    if (!ready || loadFailed || savingOff || data === loaded.current || committed.current.made(data)) return;
    handOver(data, false);
    void write(data);
    persistOnce();
  }, [data, ready, loadFailed, savingOff, handOver, write, persistOnce]);

  // Other tabs: read the data again when one of them saves, and when this tab is shown
  // again, in case a message was missed. Changes save as they're made, so there's no
  // unsaved work here to lose by reading again.
  useEffect(() => {
    if (!ready || loadFailed || savingOff) return;
    const again = () => void readAgain().catch(() => {});
    const onShow = () => {
      if (document.visibilityState !== 'visible') return;
      again();
      setRecordsTick((tick) => tick + 1);
    };
    document.addEventListener('visibilitychange', onShow);
    const tabs = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(CHANNEL);
    // 'records': application records were written, with the data or on their own (a brief, which moves no data
    // revision). An open application reads its record again. A save of the data says so in its own message.
    if (tabs) tabs.onmessage = (event: MessageEvent) => (event.data === 'records' ? setRecordsTick((tick) => tick + 1) : again());
    channel.current = tabs;
    return () => {
      document.removeEventListener('visibilitychange', onShow);
      tabs?.close();
      channel.current = null;
    };
  }, [ready, loadFailed, savingOff, readAgain]);

  /** The page is going: leaves every typed note that no write has stored yet. Called again, it leaves them all again. */
  const leaveOwed = useCallback(() => {
    if (canSave.current) left.leave(typedNotes.current.all(), tabSync.currentRevision());
  }, [left, tabSync]);

  // No save is started as the page goes. It could not land, and while another tab is saving, the wait for the store
  // makes the browser end the page before its words are left. A box leaves its own last words (leaveNotes). This is for
  // words a box has handed over already whose save hasn't landed.
  useEffect(() => {
    const onBack = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      if (left.back() === 'mine') {
        // Nothing was saved as it went, so the words go on the data now, and are saved with it.
        setData((current) => typedNotes.current.again(current));
        return;
      }
      typedNotes.current.clear();
      void readAgain().catch(() => {});
    };
    window.addEventListener('pagehide', leaveOwed);
    window.addEventListener('pageshow', onBack);
    return () => {
      window.removeEventListener('pagehide', leaveOwed);
      window.removeEventListener('pageshow', onBack);
    };
  }, [left, leaveOwed, readAgain]);

  // Keep the clock moving, so ages and "today" stay right while the tab is open.
  useEffect(() => {
    const tick = () => setNow(new Date());
    const timer = setInterval(tick, CLOCK_MS);
    document.addEventListener('visibilitychange', tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', tick);
    };
  }, []);

  // The two moves the app makes on its own (FRD §8.2 rule 6) and retention (FR-9.7): on open, when the date
  // changes, and when their settings change. A guarded save from Settings has already made them in its own update
  // (saveSettingsIf), so this finds nothing left to do then.
  useEffect(() => {
    if (!ready) return;
    const moment = new Date();
    setData((current) => settled(current, today, moment));
  }, [ready, today, data.settings.cadence, data.settings.retentionDays]);

  // Theme and text size follow the settings. The fast copy is kept only when saving is on (display.ts).
  const display = data.settings.display;
  useEffect(() => {
    if (!ready) return;
    applyDisplay(display);
    if (savingOff || loadFailed) return;
    // Kept only when it differs from the defaults, so after "Delete everything" nothing is left behind.
    if (display.theme === DEFAULT_DISPLAY.theme && display.textSize === DEFAULT_DISPLAY.textSize) clearDisplayCopy();
    else writeDisplayCopy(display);
  }, [ready, display, savingOff, loadFailed]);

  // Stop a running hunt if the app goes away.
  useEffect(() => () => huntControl.current?.abort(), []);

  // True while changes are saved (see the save effect), for code that runs outside a render.
  const canSave = useRef(false);
  canSave.current = ready && !loadFailed && !savingOff;

  /**
   * Applies a change at once and writes it to storage, resolving when it's written. A
   * hunt holds the cross-tab lock until its run is saved, so another tab that takes the
   * lock next reads it (hunt-lock.ts).
   */
  const commit = useCallback(
    (
      change: (current: AppData) => AppData,
      /**
       * Application records to write in the same transaction (FRD D24). A function is called after the
       * change, so it can use what the change worked out from the newest data.
       */
      records?: RecordChange | (() => RecordChange | undefined),
      /**
       * For a change whose caller tells the user when it wasn't saved: then the change comes off the screen, and no
       * copy holding it is ever written (TakeBack). Without it, a failed write is retried by the next one.
       */
      ifNotSaved?: 'take-back',
    ): Promise<CommitOutcome> => {
      const next: { data: AppData | null; before: AppData | null; unchanged: boolean } = { data: null, before: null, unchanged: false };
      // Opened only when this commit will write, so a copy it can't write is left to the save effect, as before.
      const entry = !savingOffRef.current && canSave.current ? committed.current.open() : null;
      try {
        flushSync(() =>
          setData((current) => {
            // Set by every run: React runs the change twice in development, and again in a later render when an
            // update before it was skipped (that run comes after the entry closed, so the save effect writes it).
            const made = change(current);
            next.data = made;
            next.before = current;
            next.unchanged = made === current;
            entry?.note(made, current);
            return made;
          }),
        );
      } finally {
        entry?.close();
      }
      // Read now: a run of the change after flushSync returned (a rebase) sets the holder again.
      const made = next.data;
      const before = next.before;
      const takingBack = ifNotSaved === 'take-back' && !next.unchanged && before !== null;
      const recordChange = typeof records === 'function' ? records() : records;
      if (savingOffRef.current) {
        // Nothing can be stored: the records stay in memory beside the data, as the rows do.
        if (!recordChange) return Promise.resolve('memory');
        return Promise.resolve(applyInMemory(memoryRecords.current, recordChange) ? 'memory' : 'dropped');
      }
      if (!canSave.current || !made) {
        if (takingBack) flushSync(() => setData(before));
        return Promise.resolve('failed');
      }
      // A change that changed nothing writes nothing, so the other tabs aren't made to read again. It still waits
      // for the writes before it, and writes this tab's copy if the last write failed (TabSync.settle). A copy a
      // read replaced or a take-back dropped meanwhile is answered 'dropped', never 'saved'. It leaves
      // `loaded` alone: the copy may come from a plain setData whose save effect hasn't run yet, and that effect
      // must still find the copy unwritten and write it.
      if (next.unchanged && !recordChange) return settleWrite(made);
      // `unstored`: no write was handed the copy the change was made on (read before `loaded` moves on).
      const takeBack = takingBack ? { to: before, unstored: loaded.current !== before } : undefined;
      // Written here, with its records, so the lock is held until it lands. The save effect left this copy alone.
      handOver(made, Boolean(recordChange) || takingBack);
      const writing = write(made, recordChange, takeBack);
      persistOnce();
      return writing;
    },
    [handOver, write, settleWrite, persistOnce],
  );

  /**
   * For a change that is answered for when it is refused: by its own screen (a saved profile), or by being made again
   * (keep.ts). The app's "wasn't saved" banner then leaves it out, unless the copy holds more that could be lost.
   */
  const answeredFor = useCallback(
    (change: Change): Change =>
      (current) => {
        const next = change(current);
        // Made on a copy already handed to a write, so this change is all it holds that could be lost.
        if (next !== current && loaded.current === current) spokenFor.current.add(next);
        return next;
      },
    [],
  );

  /** Saves of the app's own, for one piece of work (keep.ts). */
  const keeps = useCallback(
    (stands: () => boolean) => keeper((change, say) => commit(say ? change : answeredFor(change)), stands),
    [commit, answeredFor],
  );

  /** One hunt, from loading the runner to saving what it found. Resolves once its run is written. */
  const huntWith = useCallback(
    (
      control: AbortController,
      sample: boolean,
      provider: ProviderId | null,
      key: string | undefined,
      profile: Profile | null,
      leads: readonly Lead[],
      cap: CapState | null,
      /** The Firecrawl key, when one is saved: funding news reads pages with it (FR-2.3). */
      readerKeyValue: string | undefined,
    ): Promise<void> => {
      const real = !sample && Boolean(provider && key && profile);
      // False once everything was deleted: from then on nothing of this hunt is shown or saved.
      const stands = tabSync.hold();
      const keep = keeps(stands);
      const started = new Date();
      const startedAt = started.toISOString();
      if (real && provider) {
        // Saved before any call, so a tab that closes mid-hunt is found on the next open (FR-4.15).
        const marker = { at: startedAt, date: localDate(started), provider, steps: waitingSteps(), leads: [], dropped: [], usage: NO_USAGE, chargedUsd: 0 };
        void keep((current) => markHunt(current, marker));
      }
      // What it has found and spent is saved when a model call lands: the cost changes only then,
      // and the leads of that call come with it. That's about 10 saves a hunt, so other open tabs
      // aren't made to read the data again every second. Step states stay in memory.
      let lastCalls = 0;
      const checkpoint = (progress: HuntProgress) => {
        const data = progress.checkpoint;
        if (!real || !data || data.usage.calls === lastCalls) return;
        lastCalls = data.usage.calls;
        void keep((current) => markProgress(current, startedAt, data, progress.steps));
      };
      // Keep the screen awake while a real hunt runs (FR-4.15). The browser lets go of it when the
      // tab is hidden, so it's asked for again when the tab is shown. Where it's missing, nothing happens.
      let wake: WakeLockSentinel | null = null;
      const keepAwake = () => {
        if (!real || document.visibilityState !== 'visible' || !('wakeLock' in navigator)) return;
        navigator.wakeLock.request('screen').then(
          (sentinel) => {
            wake = sentinel;
          },
          () => {},
        );
      };
      keepAwake();
      document.addEventListener('visibilitychange', keepAwake);

      // The real hunt and the AI SDK load only now, so the first page load doesn't pay for them.
      const runner: Promise<HuntRunner> =
        sample || !provider || !key || !profile
          ? Promise.resolve(createSampleHunt(pause))
          : import('@/core/real-hunt').then(({ createRealHunt }) =>
              createRealHunt({
                provider,
                key,
                profile,
                fetch: window.fetch.bind(window),
                knownKeys: new Set(leads.map((lead) => lead.key)),
                blockList: latest.current.doNotContact,
                // The user's own switches (FR-10.3). Funding news and fresh posts run only with a
                // Firecrawl key (FRD §19, D26); without one, core says each needs it, not that it is off.
                sources: { ...latest.current.settings.sources },
                // The listings of the regions switched on (FR-10.3). None: core says no region is on.
                fundingListings: fundingListings(latest.current.settings.fundingRegions),
                ...(readerKeyValue ? { pageReader: { key: readerKeyValue } } : {}),
                // Checked before every model call. A free model has no cap to reach.
                ...(cap && cap.kind === 'ok' ? { cap: { usd: cap.cap, spentUsd: cap.spent.usd } } : {}),
              }),
            );

      return runner
        .then((run) =>
          run({
            now: new Date(),
            signal: control.signal,
            onProgress: (progress) => {
              if (!stands()) return;
              setHunt((current) => ({ ...current, progress }));
              checkpoint(progress);
            },
          }),
        )
        .then((result) => {
          if (!stands()) return;
          const finishedAt = new Date();
          const known = new Set(latest.current.leads.map((lead) => lead.key));
          const added = result.leads.filter((lead) => !known.has(lead.key)).length;
          const saved = keep((current) => addFoundOnce(current, result, finishedAt, sample, provider)).then(() => undefined);
          setHunt((current) => ({
            ...current,
            running: false,
            progress: { steps: result.steps, kept: result.leads.length, dropped: result.dropped.length },
            message: huntMessage(result, added, provider, latest.current, localDate(finishedAt)),
            failed: result.status === 'failed',
          }));
          return saved;
        })
        .catch((error: unknown) => {
          if (!stands()) return;
          // The hunt couldn't even load (offline, say). It still gets a run and a report (AC-8.1).
          const problem = classifyProviderError(error);
          // The same rule as real-hunt.ts (stepsWhenLoadFailed).
          const steps = stepsWhenLoadFailed(latest.current.settings.sources, Boolean(readerKeyValue), latest.current.settings.fundingRegions);
          const failedAt = new Date();
          const saved = keep((current) => addFoundOnce(current, { status: 'failed', problem, leads: [], dropped: [], steps }, failedAt, sample, provider)).then(
            () => undefined,
          );
          setHunt((current) => ({
            ...current,
            running: false,
            failed: true,
            message: strings.hunt.failed(problem, providerName(provider), 0),
          }));
          return saved;
        })
        .finally(() => {
          huntControl.current = null;
          document.removeEventListener('visibilitychange', keepAwake);
          void wake?.release().catch(() => {});
        });
    },
    [],
  );

  /**
   * Starts a hunt. `auto` is run on open (FR-4.2): it starts only with the hunt lock, and
   * only when the saved data, read again inside the lock, shows no real hunt today.
   */
  const startHunt = useCallback((auto: boolean) => {
    // A second click while a hunt runs does nothing (AC-4.1).
    if (huntControl.current) return;
    const { settings, profile, leads } = latest.current;
    const sample = settings.sampleMode;
    const provider = settings.provider;
    const key = provider ? keys.current[provider] : undefined;
    const readerKeyValue = keys.current.firecrawl;
    // A real hunt needs a provider with a saved key and a complete profile (FR-3.6).
    if (!sample && (!provider || !key || !profile || missingFields(profile).length > 0)) return;
    // Every source off: a real hunt would search nothing, so it doesn't start. Today says why.
    if (!sample && !anySourceOn(settings, Boolean(readerKeyValue))) return;
    // A real hunt that could go past this month's cap doesn't start (AC-4.13). Today says why.
    const today = localDate(new Date());
    const running = huntSources(settings, Boolean(readerKeyValue));
    const cap = !sample && provider ? capState(latest.current, provider, today, huntListings(settings, Boolean(readerKeyValue)), running.posts) : null;
    if (cap && !capAllowsStart(cap)) return;

    // Taken now, so a second click while the lock is asked for does nothing either.
    const control = new AbortController();
    huntControl.current = control;
    const giveUp = (message: string | null) => {
      if (huntControl.current === control) huntControl.current = null;
      if (message) setHunt({ ...IDLE_HUNT, message });
    };

    const hunt = (): Promise<void> => {
      setHunt({ running: true, sample, progress: null, message: null });
      return huntWith(control, sample, provider, key, profile, leads, cap, sample ? undefined : readerKeyValue);
    };

    // One hunt at a time across tabs (hunt-lock.ts). Without the Web Locks API a click still
    // hunts, as before, but nothing starts on its own.
    const locks = browserLocks();
    if (!locks) {
      if (auto) giveUp(null);
      else void hunt();
      return;
    }
    withHuntLock(locks, async () => {
      if (auto) {
        // Another tab may have hunted since this one loaded: ask the saved data, not this tab's copy.
        const fresh = await loadData().catch(() => null);
        if (!fresh || !shouldRunOnOpen(fresh, keyIdsWith(keys.current), localDate(new Date()))) return giveUp(null);
      }
      // Stopped, or everything deleted, while the lock or the read was waited for.
      if (control.signal.aborted) return giveUp(null);
      await hunt();
    }).then(
      (outcome) => outcome === 'busy' && giveUp(strings.hunt.otherTab),
      () => giveUp(null),
    );
  }, []);

  // Run on open (FR-4.2): once per page load, after the saved data and keys are read.
  // Turning the setting on later doesn't start a hunt until the next open.
  const openChecked = useRef(false);
  useEffect(() => {
    // Locked keys, or offline: wait. Run on open checks again once unlocked (FR-10.4) or back
    // online: a hunt started offline would only fail, and its run would use up the day.
    if (!ready || openChecked.current || keyLock === 'locked' || !online) return;
    openChecked.current = true;
    if (loadFailed || savingOff) return;
    const go = () => {
      // Only keys this tab can use count: none while locked.
      if (shouldRunOnOpen(latest.current, keyIdsWith(keys.current), localDate(new Date()))) startHunt(true);
    };
    // A page the browser loads ahead of a visit (prerendering) waits until it's really opened.
    const page = document as Document & { prerendering?: boolean };
    if (page.prerendering) document.addEventListener('prerenderingchange', go, { once: true });
    else go();
  }, [ready, loadFailed, savingOff, keyLock, keyProviders, readerKey, startHunt, online]);

  // A saved hunt in progress, with no hunt running here and no tab holding the hunt lock,
  // stopped partway (FR-4.15). Without the Web Locks API it can't be told apart, so it counts.
  const checkpointAt = data.huntInProgress?.at ?? null;
  useEffect(() => {
    if (!ready || loadFailed || savingOff || !checkpointAt || huntControl.current) {
      setInterruptedHunt(null);
      return;
    }
    let active = true;
    const found = () => active && !huntControl.current && setInterruptedHunt(latest.current.huntInProgress ?? null);
    if (typeof navigator !== 'undefined' && navigator.locks?.query) {
      navigator.locks.query().then(
        (state) => {
          if (!(state.held ?? []).some((lock) => lock.name === HUNT_LOCK)) found();
        },
        found,
      );
    } else found();
    return () => {
      active = false;
    };
  }, [ready, loadFailed, savingOff, checkpointAt, hunt.running]);

  // Closing the tab during a real hunt asks first (FRD §10.2). A sample hunt loses nothing.
  useEffect(() => {
    if (!hunt.running || hunt.sample) return;
    const onUnload = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', onUnload);
    return () => window.removeEventListener('beforeunload', onUnload);
  }, [hunt.running, hunt.sample]);

  const actions = useMemo<Actions>(() => {
    /** Every application record as held now: in memory with saving off, else read from storage. */
    const heldRecords = async (): Promise<ApplicationRecord[]> =>
      savingOffRef.current ? [...memoryRecords.current.values()] : await tabSync.reading(loadApplicationRecords);
    const update = (key: string, change: (lead: Lead, moment: Date) => Lead) =>
      setData((current) => {
        const moment = new Date();
        return replaceLead(current, key, (lead) => change(lead, moment));
      });

    /** Notes typed over `from`, saved through `apply`. What they meet, and what is said, is worked out once, here. */
    const typeNotes = (home: NoteHome, notes: string, from: string, apply: (change: (current: AppData) => AppData) => void) => {
      const typed = typedNotes.current.typed(latest.current, home, notes, from);
      apply(typed.change);
      tellNotes(typed.news);
      return typed.notes;
    };

    /** Stores the keys: sealed with the passphrase when one is set, else plain. Never while locked. */
    const storeKeys = async (next: StoredKeys) => {
      if (keyLockRef.current === 'locked' || keyLockRef.current === 'damaged') throw new Error('Unlock the keys first');
      if (savingOffRef.current) return;
      const held = unlocked.current;
      const record = held ? await sealKeys(next, held) : null;
      await tabSync.run(() => (record ? saveSealedKeys(record) : saveKeys(next)));
      channel.current?.postMessage('saved');
    };

    return {
      finishWelcome: () =>
        setData((current) => ({ ...current, settings: { ...current.settings, welcomeDone: true } })),

      startSampleMode: () =>
        setData((current) => {
          if (current.settings.sampleMode) return current;
          const known = new Set(current.leads.map((lead) => lead.key));
          const pipeline = buildSamplePipeline(new Date()).filter((lead) => !known.has(lead.key));
          return {
            ...current,
            leads: [...current.leads, ...pipeline],
            settings: { ...current.settings, sampleMode: true },
          };
        }),

      clearSampleData: () => {
        huntControl.current?.abort();
        setHunt(IDLE_HUNT);
        setData((current) => ({
          ...current,
          leads: current.leads.filter((lead) => !lead.sample),
          runs: current.runs.filter((run) => !run.sample),
          settings: { ...current.settings, sampleMode: false },
        }));
      },

      runHunt: () => startHunt(false),
      cancelHunt: () => huntControl.current?.abort(),

      markEmailed: (key, personIndex) =>
        update(key, (lead, moment) => markEmailed(lead, personIndex, localDate(moment), moment)),
      unmarkEmailed: (key, personIndex) => update(key, (lead, moment) => unmarkEmailed(lead, personIndex, moment)),
      setNotes: (key, notes, from) => typeNotes({ kind: 'lead', key }, notes, from, setData),
      leaveNotes: (key, notes, from) => typeNotes({ kind: 'lead', key }, notes, from, leaveOwed),
      setApplicationNotes: (folder, notes, from) => typeNotes({ kind: 'application', folder }, notes, from, setData),
      leaveApplicationNotes: (folder, notes, from) => typeNotes({ kind: 'application', folder }, notes, from, leaveOwed),
      markFollowupSent: (key, personIndex) =>
        update(key, (lead, moment) => markFollowupSent(lead, personIndex, localDate(moment))),
      setStatus: (key, status, options) => {
        const before = latest.current.leads.find((lead) => lead.key === key) ?? null;
        if (!before || before.status === status) return null;
        // One moment for the move, so Undo can find the move's own history entry.
        const moment = new Date();
        setData((current) => replaceLead(current, key, (lead) => setStatus(lead, status, localDate(moment), moment, options)));
        return { key, before, entry: { status, at: moment.toISOString() } };
      },

      // The update runs at once (flushSync), so the result says whether the inverse
      // really applied to the lead as it is, never a guess from a moment before.
      undoStatus: (move) => {
        let applied = false;
        flushSync(() =>
          setData((current) =>
            replaceLead(current, move.key, (lead) => {
              const undone = undoStatus(lead, move.before, move.entry);
              applied = undone !== null;
              return undone ?? lead;
            }),
          ),
        );
        return applied;
      },

      saveProfile: async (profile) => {
        const clean = cleanProfile(profile);
        const outcome = await commit(answeredFor((current) => ({ ...current, profile: clean })), undefined, 'take-back');
        return outcome === 'saved' || outcome === 'memory';
      },

      draftProfile: async (document, signal, provider) => {
        if (keyLockRef.current === 'locked' || keyLockRef.current === 'damaged') return { kind: 'locked' };
        const key = provider ? keys.current[provider] : undefined;
        if (!provider || !key) return { kind: 'no-key' };
        const today = localDate(new Date());
        const model = PROVIDERS[provider].model;
        const stands = tabSync.hold();
        // The same check as a hunt's: this month's spending, then the call's bound against the cap.
        const budget = new Budget(model, latest.current.settings.monthlyCap, spentThisMonth(spendRecords(latest.current), today).usd);
        let result: DraftResult;
        try {
          // In this order: the provider package builds Zod schemas as it loads, after loadSdk sets Zod up.
          const sdk = await loadSdk();
          const loaded = await loadModel(provider, key, window.fetch.bind(window));
          const { draftProfile } = await import('@/core/profile-draft');
          result = await draftProfile(document, { sdk, model: loaded, signal, allows: (bound) => budget.allows(bound, NO_USAGE) });
        } catch (error) {
          return signal.aborted ? { kind: 'cancelled' } : { kind: 'failed', problem: classifyProviderError(error) };
        }
        if (result.kind === 'ok') {
          // A call that didn't say what it used is charged at its bound, never at $0.
          if (result.usage.unreported > 0) budget.chargeUnreported(result.bound);
          const record = { date: today, sample: false, listCost: budget.runCost(result.usage), unreported: result.usage.unreported };
          void keeps(stands)((current) => addExtraSpend(current, record));
        }
        return result;
      },

      readPortfolio: async (url, signal, provider) => {
        if (keyLockRef.current === 'locked' || keyLockRef.current === 'damaged') return { kind: 'locked' };
        if (!provider || !keys.current[provider]) return { kind: 'no-key' };
        const key = keys.current.firecrawl;
        if (!key) return { kind: 'no-reader' };
        const today = localDate(new Date());
        const budget = new Budget(PROVIDERS[provider].model, latest.current.settings.monthlyCap, spentThisMonth(spendRecords(latest.current), today).usd);
        let loaded: [typeof import('@/core/firecrawl'), typeof import('@/core/page-text'), typeof import('@/core/profile-draft')];
        try {
          loaded = await Promise.all([import('@/core/firecrawl'), import('@/core/page-text'), import('@/core/profile-draft')]);
        } catch {
          // The code didn't load: nothing was asked of Firecrawl.
          return signal.aborted ? { kind: 'cancelled', credits: 0 } : { kind: 'not-loaded' };
        }
        const [{ readPage }, { pageDocument }, { pageDraftBound }] = loaded;
        if (!budget.allows(pageDraftBound(), NO_USAGE)) return { kind: 'cap-reached' };
        // maxAge 0: the user may have just changed the page. A fresh read costs what a cached one does.
        const read = await readPage({ key, url, maxAgeMs: 0, ownPage: true, fetch: window.fetch.bind(window), signal });
        if (read.kind !== 'ok') return read;
        return { kind: 'ok', document: pageDocument(read.page), credits: read.credits };
      },

      updateSettings: (change) => setData((current) => ({ ...current, settings: { ...current.settings, ...change } })),

      saveSettingsIf: (change, keep) => {
        // Taken once, outside the update, so the check and the save use one clock, and React's second call of an
        // updater in development gets the same answer as the first.
        const moment = new Date();
        const day = localDate(moment);
        // flushSync runs the updater before it returns, so `current` is always the data the check saw.
        const seen: { current: AppData; next: AppData | null } = { current: latest.current, next: null };
        flushSync(() =>
          setData((current) => {
            seen.current = current;
            seen.next = guardedSave(current, change, keep, day, moment);
            return seen.next ?? current;
          }),
        );
        if (seen.next) return { saved: true };
        return { saved: false, current: seen.current, today: day, moment };
      },

      // A functional update, so a change already queued (a hunt finishing, a lead marked
      // emailed) is never overwritten.
      block: (entries) => setData((current) => applyBlocks(current, entries).data),
      blockIf: (entry, removes) => {
        let done = false;
        // Counted inside the change, which flushSync runs before it returns.
        flushSync(() =>
          setData((current) => {
            const made = applyBlocks(current, [entry]);
            done = made.removed === removes;
            return done ? made.data : current;
          }),
        );
        return done;
      },

      deletePerson: async (key, personIndex, name, block, dropReports = []) => {
        // Worked out on the newest data, with the job posts changed in the same transaction (FRD D24).
        let found = false;
        let posts: ReturnType<typeof postingErasure> = null;
        // The longer addresses the delete left, each once, gathered from the data and from every post as it is written.
        const left = new Set<string>();
        let reportsDeleted = 0;
        let reportsStill: { date: string; reportName: string }[] = [];
        const today = localDate(new Date());
        const outcome = await commit(
          (current) => {
            left.clear();
            posts = postingErasure(current, key, personIndex, name, today, left);
            const addresses = addressesAt(current, key, personIndex, name);
            const find = personToFind(current, key, personIndex, name);
            const erased = deletePerson(current, key, personIndex, name);
            found = erased !== null;
            if (!erased || !find) return current;
            // Only the reports the user saw and ticked, and only while each is still the one shown.
            const dropped = deleteShownReports(current, erased, find, dropReports);
            reportsDeleted = dropped.deleted;
            reportsStill = reportsNaming(dropped.data, find);
            // Counted after the reports are deleted, so a deleted report adds nothing to the count.
            for (const word of longerLeft(dropped.data, key, addresses)) left.add(word);
            return block ? applyBlocks(dropped.data, [block]).data : dropped.data;
          },
          () => (posts ? { each: posts } : undefined),
          'take-back',
        );
        if (!found) return { outcome: 'gone', longerLeft: 0, reportsDeleted: 0, reportsStill: [] };
        const done = outcome === 'saved' || outcome === 'memory';
        return done
          ? { outcome: 'deleted', longerLeft: left.size, reportsDeleted, reportsStill }
          : { outcome: 'not-saved', longerLeft: 0, reportsDeleted: 0, reportsStill: [] };
      },

      unblock: (entry) =>
        setData((current) => ({ ...current, doNotContact: current.doNotContact.filter((known) => !sameEntry(known, entry)) })),

      // The backup code loads only when it's used, so the first page load doesn't pay for it.
      exportBackup: async () => {
        const now = new Date();
        let cvsLeftOut: number;
        // Caught up to the download and no further: until then no file was given, so it is true that none was made.
        try {
          const { backupFileName, backupZip, cvsNotInBackup } = await import('./backup');
          // The rows and the posts come from one read of what is saved, so a backup holds one save and never
          // mixes two. With saving off, both are in memory.
          const saved = savingOffRef.current ? null : await tabSync.reading(loadSavedState);
          const records = saved ? saved.records : [...memoryRecords.current.values()];
          const bytes = backupZip(saved?.data ?? latest.current, now, records);
          cvsLeftOut = cvsNotInBackup(records);
          downloadBlob(backupFileName(localDate(now)), new Blob([new Uint8Array(bytes)], { type: 'application/zip' }));
        } catch {
          return { kind: 'not-made' };
        }
        setData((current) => ({ ...current, settings: { ...current.settings, lastBackupOn: localDate(now) } }));
        return { kind: 'made', cvsLeftOut };
      },

      // Loaded with the screen that uses them, so the first page load doesn't pay for the bank's code.
      acceptSuggestion: async (entry, acceptance) => {
        // Only this first step is caught: nothing has changed yet, so it is true that the change wasn't applied.
        let screen: typeof import('./bank-screen');
        let repair: typeof import('./evidence-repair');
        let held: ApplicationRecord[];
        try {
          [screen, repair] = await Promise.all([import('./bank-screen'), import('./evidence-repair')]);
          held = await heldRecords();
        } catch {
          return { kind: 'invalid', problems: [strings.bank.import.notApplied] };
        }
        const { acceptInto } = screen;
        const { evidenceFactIds, bankRepair } = repair;
        const reserved = evidenceFactIds(held);
        // Worked out on the data React holds as it applies the change (commit), so the answer the screen
        // shows is the one that was applied, even when another tab's save landed a moment before.
        let result: AcceptResult | null = null;
        const banks: { before: FactBank | null; after: FactBank | null } = { before: null, after: null };
        const outcome = await commit(
          (current) => {
            const change = acceptInto(current, entry, acceptance, reserved);
            result = change.result;
            // An add that gives the same bank comes back as the data it was given. The banks stay unset then: a
            // repair of the stored briefs is itself a write, and commit would make one for it.
            if (change.result.kind === 'ok' && change.data !== current) {
              banks.before = current.bank ?? emptyBank();
              banks.after = change.data.bank ?? null;
            }
            return change.data;
          },
          () => bankRepair(banks.before, banks.after),
          'take-back',
        );
        const accepted = result as AcceptResult | null;
        // Not saved: the entry came off the screen with the rest of the change, so it is never said to be added.
        if (!accepted || (accepted.kind === 'ok' && outcome !== 'saved' && outcome !== 'memory')) {
          return { kind: 'invalid', problems: [strings.bank.import.notApplied] };
        }
        return accepted;
      },

      applicationsNaming: async (skill) => {
        const held = await heldRecords();
        return held.filter((record) => record.brief?.requirements.some((requirement) => requirement.skills.includes(skill))).length;
      },

      applicationsLinking: async (factIds) => {
        const wanted = new Set(factIds);
        const held = await heldRecords();
        return held.filter((record) => record.brief?.evidence?.some((link) => link.factIds.some((id) => wanted.has(id)))).length;
      },

      editBank: async (change) => {
        // Only this first step is caught, as in acceptSuggestion.
        let repair: typeof import('./evidence-repair');
        let held: ApplicationRecord[];
        try {
          repair = await import('./evidence-repair');
          held = await heldRecords();
        } catch {
          return { kind: 'not-read' };
        }
        const { evidenceFactIds, bankRepair, repairedRecord } = repair;
        const reserved = evidenceFactIds(held);
        let result: EditResult | null = null;
        const banks: { before: FactBank | null; after: FactBank | null } = { before: null, after: null };
        const outcome = await commit(
          (current) => {
            const before = current.bank ?? emptyBank();
            const applied = change(before, reserved);
            result = applied;
            // A refused edit, or one that gives the same bank (a rename to the same name, a skill's own group, a
            // form saved unchanged), changed nothing: nothing is written. With no bank yet, none is made.
            if (applied.kind !== 'ok' || sameBank(before, applied.bank)) return current;
            banks.before = before;
            banks.after = applied.bank;
            return { ...current, bank: applied.bank };
          },
          // Stored briefs follow the bank in the same transaction: evidence, then requirements' skills (FRD D24).
          () => bankRepair(banks.before, banks.after),
          'take-back',
        );
        const applied = result as EditResult | null;
        if (!applied) return { kind: 'not-saved' };
        if (applied.kind === 'ok' && outcome !== 'saved' && outcome !== 'memory') return { kind: 'not-saved' };
        if (applied.kind !== 'ok') return applied;
        // Counted from the records as read before the save, by the same rule the save applied.
        const { before, after } = banks;
        const applicationsChanged = before && after ? held.filter((record) => repairedRecord(record, before, after)?.skills).length : 0;
        return { ...applied, applicationsChanged };
      },

      settleConflict: async (conflict, pick) => {
        const { settleInto } = await import('./bank-screen');
        let result: SettleResult | null = null;
        // No records: a settle changes one role's dates, or one role's or project's link, and stored briefs follow
        // only the bank's facts and skill names (evidence-repair.ts). A pick that gives the same bank comes back from
        // settleInto as the data it was given, so commit writes nothing for it (as for editBank above).
        const outcome = await commit(
          (current) => {
            const change = settleInto(current, conflict, pick);
            result = change.result;
            return change.data;
          },
          undefined,
          'take-back',
        );
        const settled = result as SettleResult | null;
        // Not saved: the pick came off the screen with the rest of the change, so it is never said to be saved.
        if (!settled || (settled.kind === 'ok' && outcome !== 'saved' && outcome !== 'memory')) {
          return { kind: 'invalid', problem: strings.bank.import.notApplied };
        }
        return settled;
      },

      importBackup: async (incoming, replaceProfile, replaceBank, replaceApplications = false) => {
        // Only this first step is caught, as in acceptSuggestion: nothing has changed yet.
        let mergeBackup: typeof import('./backup')['mergeBackup'];
        let held: ApplicationRecord[];
        try {
          ({ mergeBackup } = await import('./backup'));
          held = await heldRecords();
        } catch {
          return { saved: false, notRead: true };
        }
        let result: ReturnType<typeof mergeBackup> | null = null;
        const outcome = await commit(
          (current) => {
            result = mergeBackup(current, incoming, replaceProfile, replaceBank, { records: held, replace: replaceApplications });
            return result.data;
          },
          () => result?.records,
          'take-back',
        );
        // The merge always runs inside commit; this only satisfies the type.
        if (!result) throw new Error('The backup could not be merged');
        return { ...(result as ReturnType<typeof mergeBackup>).summary, saved: outcome === 'saved' || outcome === 'memory' };
      },

      createApplication: async (input) => {
        const now = new Date();
        const made = newPosting({ text: input.text, link: input.link, source: 'paste', receivedAt: now.toISOString() });
        if (made.kind !== 'ok') return { kind: 'invalid', problem: made.problem };
        const today = localDate(now);
        // A folder must be free of rows and of records, a record with no row included. Only this read is caught, as
        // in acceptSuggestion: nothing has changed yet.
        let records: string[];
        try {
          records = (await heldRecords()).map((record) => record.folder);
        } catch {
          return { kind: 'not-read' };
        }
        let folder = '';
        let tie: 'none' | 'tied' | 'untied' | 'gone' = 'none';
        const outcome = await commit(
          (current) => {
            const rows = current.applications ?? [];
            // A removed application's name stays taken, allowed again or not: a file may still hold it (FR-19.8).
            folder = applicationFolder(today, input.company, input.role, [...rows.map((application) => application.row.folder), ...records, ...reservedFolders(current)]);
            // The lead as it is now: one that left since the form opened ties nothing. Only read, never changed.
            const lead = input.leadKey === undefined ? null : (current.leads.find((known) => known.key === input.leadKey && !known.sample) ?? null);
            const row = newApplicationRow({ createdOn: today, company: input.company, role: input.role, postingUrl: made.posting.link, foundVia: input.foundVia, folder, lead });
            tie = input.leadKey === undefined ? 'none' : !lead ? 'gone' : row.lead_source_url ? 'tied' : 'untied';
            return { ...current, applications: [...rows, { row, extraFields: [], needsReview: [] }] };
          },
          () => ({ create: [{ folder, posting: made.posting }] }),
          // Not saved: the row comes off the screen, so it is never saved later without its post.
          'take-back',
        );
        if (outcome === 'saved' || outcome === 'memory') return { kind: 'ok', folder, lead: tie };
        return { kind: 'not-saved' };
      },

      moveApplication: async (folder, to) => {
        const holder: { result: ApplicationMoved } = { result: { kind: 'refused', reason: strings.applications.gone } };
        const outcome = await commit(
          (current) => {
            const moved = moveIn(current, folder, to, localDate(new Date()));
            holder.result = moved.result;
            return moved.data;
          },
          undefined,
          'take-back',
        );
        if (holder.result.kind === 'ok' && outcome !== 'saved' && outcome !== 'memory') return { kind: 'refused', reason: strings.applications.notSaved };
        return holder.result;
      },

      undoApplicationMove: async (record) => {
        const holder: { result: 'undone' | 'changed' | 'gone' } = { result: 'gone' };
        const outcome = await commit(
          (current) => {
            const undone = undoMoveIn(current, record);
            holder.result = undone.result;
            return undone.data;
          },
          undefined,
          'take-back',
        );
        if (holder.result === 'undone' && outcome !== 'saved' && outcome !== 'memory') return 'not-saved';
        return holder.result;
      },

      setNextAction: async (folder, day) => {
        const holder: { result: NextActionResult } = { result: { kind: 'refused', reason: strings.applications.gone } };
        const outcome = await commit(
          (current) => {
            const index = (current.applications ?? []).findIndex((application) => application.row.folder === folder);
            const application = current.applications?.[index];
            if (!application) return current;
            const result = setNextActionOn(application, day, localDate(new Date()));
            holder.result = result;
            if (result.kind !== 'ok') return current;
            const { row, needsReview } = result;
            return { ...current, applications: (current.applications ?? []).map((known, at) => (at === index ? { ...known, row, needsReview } : known)) };
          },
          undefined,
          'take-back',
        );
        if (holder.result.kind !== 'ok') return holder.result;
        if (outcome !== 'saved' && outcome !== 'memory') return { kind: 'refused', reason: strings.applications.notSaved };
        return { kind: 'ok', day: holder.result.row.next_action_on };
      },

      removalSentence: async (target) => removeSentence(latest.current.applications ?? [], target, await folderLinked()),

      removeApplication: async (target, shown) => {
        const linked = await folderLinked();
        type Result = Awaited<ReturnType<Actions['removeApplication']>>;
        const holder: { result: Result; removal: Removal | null } = { result: { kind: 'gone' }, removal: null };
        const outcome = await commit(
          (current) => {
            // The sentence the user said yes to must still be the one for the newest data, in this same step.
            const said = removeIfSaid(current, target, linked, shown);
            holder.removal = said.kind === 'ok' ? said.removal : null;
            holder.result = said.kind === 'ok' ? { kind: 'ok', listed: said.removal.kind === 'listed' } : said;
            return said.kind === 'ok' ? said.removal.data : current;
          },
          // The record goes in the data's transaction, so a refused save deletes nothing.
          () => (holder.removal && holder.removal.records.length > 0 ? { remove: holder.removal.records } : undefined),
          // Not saved: the row comes back on screen and its name off the list, as storage still holds them.
          'take-back',
        );
        if (!holder.removal || outcome === 'saved' || outcome === 'memory') return holder.result;
        return { kind: 'not-saved' };
      },

      allowApplicationAgain: async (folder) => {
        const outcome = await commit((current) => allowAgainIn(current, folder), undefined, 'take-back');
        return outcome === 'saved' || outcome === 'memory';
      },

      folderLinked,

      savedSnapshot: async () => {
        const stands = tabSync.hold();
        if (savingOffRef.current) return { data: latest.current, records: [...memoryRecords.current.values()], stands };
        const saved = await tabSync.reading(loadSavedState);
        return { data: saved.data ?? latest.current, records: saved.records, stands };
      },

      saveBrief: async (folder, readAt, brief) => {
        const edits = [{ folder, readAt, brief }];
        if (savingOffRef.current) {
          const ok = editInMemory(memoryRecords.current, edits);
          return { outcome: ok ? 'saved' : 'stale', writtenAt: ok ? readAt + 1 : readAt };
        }
        const outcome = await tabSync.writeRecords(edits);
        if (outcome === 'saved') channel.current?.postMessage('records');
        return { outcome, writtenAt: outcome === 'saved' ? readAt + 1 : readAt };
      },

      saveCv: async (folder, read, cv, kind) => {
        // Loaded when first used: the checks bring the CV core with them, and the first page load doesn't pay for it.
        const { saveCvThrough } = await import('./cv-store');
        return saveCvThrough({ bank: () => latest.current.bank, commit }, folder, read, cv, kind);
      },

      readApplication: async (folder) => {
        if (savingOffRef.current) return memoryRecords.current.get(folder) ?? null;
        // The record and the data are read together. When another tab saved since this tab last read, read
        // again after taking that save in, so the row on screen and its post come from the same save.
        for (let tries = 0; tries < 3; tries++) {
          const { revision, record } = await loadApplicationRecord(folder);
          if (revision === tabSync.currentRevision()) return record;
          await tabSync.reload();
        }
        return (await loadApplicationRecord(folder)).record;
      },

      // Skips the welcome screens: their last step says data is saved, which isn't true now.
      continueWithoutSaving: () => {
        savingOffRef.current = true;
        setSavingOff(true);
        setLoadFailed(false);
        setData((current) => ({ ...current, settings: { ...current.settings, welcomeDone: true } }));
      },

      saveKey: async (id, key) => {
        const next = { ...keys.current, [id]: key.trim() };
        await storeKeys(next);
        keys.current = next;
        setSavedKeys(keyIdsWith(next));
        // Firecrawl reads pages for the hunt, but the hunt still runs on the AI provider.
        if (isProviderId(id)) setData((current) => ({ ...current, settings: { ...current.settings, provider: id } }));
      },

      removeKey: async (id) => {
        const next = { ...keys.current };
        delete next[id];
        await storeKeys(next);
        keys.current = next;
        setSavedKeys(keyIdsWith(next));
        const left = providersWithKeys(next);
        // Hunts move to another provider that still has a key, if there is one.
        setData((current) =>
          current.settings.provider === id
            ? { ...current, settings: { ...current.settings, provider: left[0] ?? null } }
            : current,
        );
      },

      dismissChangedElsewhere: () => setChangedElsewhere(false),
      setBoardFilter,
      setApplicationsView,
      settleInterrupted: (runAgain) => {
        setInterruptedHunt(null);
        void commit((current) => settleInterrupted(current)).then(() => {
          if (runAgain) startHunt(false);
        });
      },

      unlockKeys: async (passphrase) => {
        const record = await loadKeyRecord();
        if (record.kind !== 'sealed') {
          await takeKeys(record);
          return record.kind === 'damaged' ? 'damaged' : 'unlocked';
        }
        let held: Unlocked;
        try {
          held = await unlock(record.sealed, passphrase);
        } catch (error) {
          if (error instanceof WrongPassphraseError) return 'wrong';
          await takeKeys({ kind: 'damaged' });
          return 'damaged';
        }
        // The check entry proved the passphrase right, so any failure from here is damage.
        try {
          keys.current = await openKeys(record.sealed, held);
          unlocked.current = held;
        } catch {
          await takeKeys({ kind: 'damaged' });
          return 'damaged';
        }
        setSavedKeys(sealedKeyIds(record.sealed));
        setKeyLock('unlocked');
        return 'unlocked';
      },

      setPassphrase: async (passphrase) => {
        if (keyLockRef.current === 'locked' || keyLockRef.current === 'damaged') throw new Error('Unlock the keys first');
        const held = await newPassphrase(passphrase);
        const sealed = await sealKeys(keys.current, held);
        if (!savingOffRef.current) {
          await tabSync.run(() => saveSealedKeys(sealed));
          channel.current?.postMessage('saved');
        }
        unlocked.current = held;
        setKeyLock('unlocked');
      },

      removePassphrase: async () => {
        if (keyLockRef.current !== 'unlocked') throw new Error('Unlock the keys first');
        const plain = keys.current;
        if (!savingOffRef.current) {
          await tabSync.run(() => saveKeys(plain));
          channel.current?.postMessage('saved');
        }
        unlocked.current = null;
        setKeyLock('none');
      },

      lockKeys: () => {
        if (keyLockRef.current !== 'unlocked') return;
        unlocked.current = null;
        keys.current = {};
        setKeyLock('locked');
      },

      forgetKeys: async () => {
        if (!savingOffRef.current) {
          await tabSync.run(() => saveKeys({}));
          channel.current?.postMessage('saved');
        }
        unlocked.current = null;
        keys.current = {};
        setSavedKeys([]);
        setKeyLock('none');
        setData((current) => ({ ...current, settings: { ...current.settings, provider: null } }));
      },

      deleteEverything: async () => {
        // With saving off there is nothing stored, and storage would refuse the request anyway.
        await tabSync.clear(savingOffRef.current ? async () => {} : clearData);
        // The other tabs read again, find nothing, and start over too.
        if (!savingOffRef.current) channel.current?.postMessage('saved');
        const fresh = tabSync.stamp(emptyData());
        // With saving off, the posts, briefs and CV versions held in memory go too.
        memoryRecords.current.clear();
        // The theme and text size copy goes too: Delete everything wipes all app data (FR-9.5).
        clearDisplayCopy();
        // Words a closing page left (left-notes.ts). Only now: a delete that fails must change nothing.
        clearLeftNotes();
        // With saving off, the welcome screens stay skipped: their last step says data is saved.
        if (savingOffRef.current) fresh.settings.welcomeDone = true;
        startOver(fresh);
      },
    };
  }, [startHunt, tabSync, takeKeys, commit, answeredFor, keeps, leaveOwed]);

  const state = useMemo<AppState>(
    () => ({ ready, data, now, today, persistence, saveFailed, loadFailed, savingOff, changedElsewhere, keyLock, reloads, starts, boardFilter, applicationsView, interruptedHunt, recordsTick, keyProviders, readerKey, hunt, actions }),
    [ready, data, now, today, persistence, saveFailed, loadFailed, savingOff, changedElsewhere, keyLock, reloads, starts, boardFilter, applicationsView, interruptedHunt, recordsTick, keyProviders, readerKey, hunt, actions],
  );

  return <AppContext.Provider value={state}>{children}</AppContext.Provider>;
}
