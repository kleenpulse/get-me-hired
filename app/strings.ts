// Every piece of interface text lives in this file (NFR-9), in plain English at
// about an 8th-grade level. Explain a term the first time it shows up. Keep the
// primary button labels to 4 words or fewer: they are shown in capitals.

import type { DropReason, FundingSkip, HuntStepId, PostSkip } from '@/core/hunt';
import type { Attention, ContactLabel, LeadStatus, Signal, Tier } from '@/core/lead';
import type { RemotePreference, RequiredField } from '@/core/profile';
import type { DraftField } from '@/core/profile-draft';
import type { HuntProblem } from '@/core/hunt';
import type { CheckResult, KeyProblem, ProviderChecks, ProviderId } from '@/core/providers';
import type { NewGroup, TodayGroup } from '@/core/ranking';
import type { FactSource, RoleKind } from '@/core/bank';
import type { ApplicationRow, ApplicationStatus } from '@/core/applications';
import type { CvSkip, SkippedFile, TargetProblem } from './bank-screen';

type FoundVia = Exclude<ApplicationRow['found_via'], ''>;

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;
/** Words cut to `max` characters with "…" (in names for screen readers, never in what is drawn). */
const cutAt = (text: string, max: number) => {
  const chars = [...text.trim()];
  return chars.length <= max ? chars.join('') : `${chars.slice(0, max - 1).join('').trimEnd()}…`;
};

/** "a", "a and b", "a, b and c". */
export const listWords = (items: readonly string[]) =>
  items.length <= 1 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;

/** The first letter in upper case: "fresh posts and funding news" starts a sentence. */
const capitalised = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** A fact's source other than the user's own typing: the file its words came from. */
export type FileSource = Exclude<FactSource, 'self'>;
const fileOwner: Record<FileSource, string> = { portfolio: 'the write-up’s', cv: 'the CV’s', profile: 'the profile’s' };
/** The sources a hunt can read, as a sentence names them, in the steps' order. */
const SOURCE_ORDER = ['posts', 'funding', 'community'] as const;
type HuntSource = (typeof SOURCE_ORDER)[number];
const sourceNames: Record<HuntSource, string> = {
  posts: 'fresh hiring posts',
  funding: 'funding news',
  community: 'the Hacker News hiring thread',
};
const readerStepNames: Record<'posts' | 'funding', string> = { posts: 'fresh posts', funding: 'funding news' };

const fieldNames: Record<RequiredField, string> = {
  roles: 'the roles you want',
  skills: 'your skills',
  location: 'where you live',
  floor: 'your pay floor',
};

/** "the roles you want and your pay floor", for the fields still empty (AC-3.6). */
const missingWords = (fields: readonly RequiredField[]) => listWords(fields.map((field) => fieldNames[field]));

/**
 * The sentences, after files are brought in, that name where the files came from: a backup ZIP or the linked
 * folder (FR-9.2, FR-9.3). Built once and called for each, so the two can’t drift apart in the words they
 * share. Only the words in `from` differ.
 */
const broughtInFrom = (from: { place: string; its: string; Its: string; again: string; retry: string }) => ({
  notSaved: `Nothing was brought in: another tab saved changes at the same moment, or this browser couldn’t save. ${from.again}`,
  // Nothing was merged: what this browser holds couldn’t be read, or the code for it didn’t load. No cause is named.
  notRead: `Nothing was brought in. ${from.again}`,
  applicationsDone: (a: { added: number; same: number; kept: number; replaced: number; orphans: number; refused: number }) =>
    [
      a.added > 0 ? `${plural(a.added, 'application was', 'applications were')} added.` : '',
      a.replaced > 0 ? `${plural(a.replaced, 'application was', 'applications were')} replaced by ${from.its}.` : '',
      a.kept > 0
        ? `${plural(a.kept, `application in ${from.place} differs`, `applications in ${from.place} differ`)} from yours and ${a.kept === 1 ? 'was' : 'were'} not brought in: yours ${a.kept === 1 ? 'was' : 'were'} kept.`
        : '',
      a.orphans > 0 ? `${plural(a.orphans, 'job post with no application was', 'job posts with no application were')} brought in.` : '',
      a.refused > 0 ? `${plural(a.refused, 'application file couldn’t be read and was', 'application files couldn’t be read and were')} left out.` : '',
    ]
      .filter(Boolean)
      .join(' '),
  bankDone: {
    added: 'The fact bank was added.',
    replaced: 'Your fact bank was replaced.',
    kept: `Your fact bank was kept. ${from.Its} is different, and wasn’t brought in.`,
    same: '',
    none: '',
    newer: `${from.Its} fact bank is from a newer version of Get Me Hired, so it wasn’t brought in. Update the app first.`,
    damaged: `${from.Its} fact bank is damaged, so it wasn’t brought in. Everything else was.`,
  },
  // CV versions that came in (FR-14.1, FRD D24). A CV of the user’s that was written over is always counted apart
  // from those brought in: it can’t be undone.
  cvsReplaced: (count: number) => `${plural(count, 'of your CVs was', 'of your CVs were')} replaced by ${from.its}.`,
  cvsToCheck: (count: number) =>
    `Check ${plural(count, 'CV', 'CVs')} from ${from.place} before you use ${count === 1 ? 'it: it was' : 'them: they were'} made with facts or a brief that differ from yours.`,
  cvsNewer: (count: number) =>
    `${plural(count, `CV in ${from.place} is`, `CVs in ${from.place} are`)} from a newer version of Get Me Hired, so ${count === 1 ? 'it wasn’t' : 'they weren’t'} brought in. Update the app first.`,
  // Applications a file holds under a name on the list of removed applications (FR-19.8): left out, and said by name.
  removedLeftOut: (names: readonly string[]) =>
    `${plural(names.length, 'application was', 'applications were')} left out, because ${names.length === 1 ? 'its name is' : 'their names are'} on your list of removed applications (${names.join(', ')}). To bring ${names.length === 1 ? 'it' : 'them'} in, allow ${names.length === 1 ? 'it' : 'them'} again under Removed in Applications, then ${from.retry}.`,
});
const fromBackup = broughtInFrom({ place: 'the backup', its: 'the backup’s', Its: 'The backup’s', again: 'Open the backup again.', retry: 'bring the file in again' });
const fromFolder = broughtInFrom({ place: 'your folder', its: 'the folder’s', Its: 'The folder’s', again: 'Read the folder again.', retry: 'read the folder again' });
export const strings = {
  appName: 'Get Me Hired',
  pwa: {
    name: 'Get Me Hired',
    shortName: 'Get Me Hired',
    description: 'Finds about 20 people worth emailing each day. Your data stays in your browser.',
  },
  offline: 'You’re offline. You can read and update leads, but hunts need a connection.',
  update: { ready: 'A new version of the app is ready.', reload: 'Reload' },
  skipToContent: 'Skip to the main content',
  loading: 'Loading your leads…',
  loadingScreen: 'Loading…',
  unknown: 'unknown',

  nav: {
    label: 'Main',
    today: 'Today',
    board: 'Board',
    drafts: 'Draft checker',
    history: 'History',
    applications: 'Applications',
    bank: 'Bank',
    profile: 'Profile',
    data: 'Data',
    settings: 'Settings',
    more: 'More',
    // The readouts at the foot of the rail.
    noKey: 'No key',
    keySaved: 'Key saved',
    keysLocked: 'Keys locked',
    storageKept: 'Storage kept',
    storageNotKept: 'Storage not kept',
    offline: 'Offline',
  },

  settings: {
    title: 'Settings',
    day: {
      title: 'Your day',
      caption: 'How many people to write to, and when to follow up. Changes save as you make them.',
      target: 'People to write to each day',
      targetHelp: (min: number, max: number) => `A number from ${min} to ${max}. Today's list stops there.`,
      targetBad: (min: number, max: number) => `Use a whole number from ${min} to ${max}.`,
      runOnOpen: 'Run the hunt when you open the app',
      runOnOpenChoices: { off: 'Off', on: 'On' },
      runOnOpenHelp:
        'When it’s on, opening the app starts today’s hunt on its own if it hasn’t run yet today. Like a hunt you start, it sends your profile to your AI provider and counts toward your monthly cap. The app can’t run while its tab is closed.',
      followups: 'Follow-ups',
      followupsHelp: 'How many short follow-ups to send when someone hasn’t replied.',
      followupCount: (count: number) => (count === 0 ? 'None' : String(count)),
      delay: (number: number) => `Working days before follow-up ${number}`,
      closeAfter: 'Working days after the last email before a lead moves to No reply',
      daysHelp: (min: number, max: number) => `${min} to ${max} working days (Monday to Friday).`,
      daysBad: (min: number, max: number) => `Use a whole number from ${min} to ${max}.`,
      save: 'Save follow-up rules',
      saved: 'Follow-up rules saved.',
      closes: (count: number) =>
        `With these rules, ${plural(count, 'emailed lead', 'emailed leads')} would move to No reply today. Save anyway?`,
    },
    passphrase: {
      title: 'Key passphrase',
      account: 'Get Me Hired keys',
      caption: 'Optional. It encrypts the keys stored in this browser.',
      what: 'Someone who later reads this browser’s storage, as on a shared computer, can’t use your keys without it. It doesn’t protect a tab while it’s unlocked.',
      perTab: 'You enter it once in each tab. Reloading the page asks again.',
      dontSave: 'On a shared computer, don’t let your browser save this passphrase. A saved one fills itself in, and anyone could unlock your keys.',
      noRecovery: 'There’s no way to get it back. If you forget it, you’ll have to remove your keys and add them again.',
      none: 'Your keys are stored without a passphrase.',
      locked: 'Your keys are encrypted and locked in this tab.',
      unlockedNote: 'Your keys are encrypted. They’re unlocked in this tab.',
      label: 'Passphrase',
      confirm: 'Type it again',
      newLabel: 'New passphrase',
      tooShort: (min: number) => `Use at least ${min} characters.`,
      different: 'The two don’t match.',
      set: 'Encrypt my keys',
      change: 'Change passphrase',
      unlock: 'Unlock',
      unlocking: 'Checking…',
      wrong: 'That passphrase isn’t right.',
      lockNow: 'Lock now',
      remove: 'Remove passphrase',
      removeConfirm: 'Store your keys without a passphrase? Anyone who can read this browser’s storage could then use them.',
      forgot: 'I forgot it',
      forgotConfirm: 'Remove every stored key? They can’t be unlocked without the passphrase. You can add them again from each provider.',
      saved: 'Your keys are encrypted.',
      changed: 'Passphrase changed.',
      removed: 'Your keys are stored without a passphrase now.',
      forgotten: 'Your keys were removed.',
      failed: 'That didn’t work, and nothing was changed. Try again.',
      savingOff: 'Nothing is stored in this browser right now, so there are no keys to encrypt.',
      damaged: 'Your stored keys are damaged and can’t be opened, even with the right passphrase. Remove them, then add your keys again.',
      damagedConfirm: 'Remove the damaged keys? You can add them again from each provider.',
      removeDamaged: 'Remove the damaged keys',
      damagedKeyCard: 'Your stored keys are damaged. Remove them in the Key passphrase card, then add your key again.',
      lockedKeyCard: 'Your keys are locked. Unlock them in the Key passphrase card to test, add or remove a key.',
    },
    retention: {
      title: 'Keeping data',
      caption: 'How long the app keeps details about people on leads that ended.',
      save: 'Save',
      saved: 'Saved.',
      days: 'Days to keep them',
      daysHelp: (min: number, max: number) => `A whole number from ${min} to ${max}.`,
      daysBad: (min: number, max: number) => `Use a whole number from ${min} to ${max}.`,
      what: (days: number) =>
        `${days} days after a lead is skipped, rejected or gets no reply, the names and contact details of its people are removed, here and in your saved reports. The company and how it ended stay. Reports older than ${days} days are deleted, and their counts stay in History.`,
      blockList: 'Your do-not-contact list is kept until you remove an entry.',
      backups: 'A backup you downloaded earlier still holds what it held then.',
      confirm: (leads: number, reports: number) =>
        `With ${leads} ${leads === 1 ? 'closed lead' : 'closed leads'} and ${reports} ${reports === 1 ? 'report' : 'reports'} past this period, they would be cleared now. Go ahead?`,
    },
    sources: {
      title: 'Sources',
      caption: 'Where a hunt looks. It saves as you choose.',
      community: 'Hacker News “Who is hiring?” thread',
      choices: { off: 'Off', on: 'On' },
      communityHelp: 'Openings posted in this month’s thread, checked against your profile.',
      needsKey: 'Needs a Firecrawl key',
      funding: 'Funding news',
      fundingHelp:
        'Startups that just raised a seed or pre-seed round. Firecrawl reads each news page, and the app checks every round against the page and its own article.',
      fundingWhy: 'Add a Firecrawl key above to turn this on. Firecrawl reads the news pages, so the app can check each round itself.',
      posts: 'Fresh hiring posts',
      postsHelp:
        'Hiring posts on LinkedIn and X from the last 24 hours. Firecrawl searches for them, and the app reads only each search result’s short preview, so it can’t see the whole post or how many reactions it has.',
      postsWhy: 'Add a Firecrawl key above to turn this on. Firecrawl searches for the posts.',
      regions: 'Regions',
      regionsHelp: 'Which news pages funding news reads. Each page is 1 more Firecrawl credit a hunt.',
      regionNames: { worldwide: 'Worldwide', uk: 'UK', france: 'France' },
      regionPages: {
        worldwide: 'thesaasnews.com and finsmes.com’s front page. They list rounds from every country, the UK and France included.',
        uk: 'finsmes.com’s UK page.',
        france: 'finsmes.com’s France page.',
      },
      noRegion: 'No region is on, so a hunt reads no funding news.',
    },
    spend: {
      title: 'Spending',
      caption: 'A limit on what your AI can cost each month: hunts, and filling in your profile from a CV. It saves as you type.',
      cap: 'Monthly cap in US dollars',
      capHelp: (min: number, max: number) => `A whole number from ${min} to ${max}. A hunt stops before it could go past it.`,
      capBad: (min: number, max: number) => `Use a whole number from ${min} to ${max}.`,
      billing: (checkedOn: string) =>
        `Costs are worked out at each provider's list price, from prices checked on ${checkedOn}. The app can't see whether your key is billed. On a free tier you pay nothing, but hunts still count toward the cap here.`,
      month: (spent: string, cap: string) => `This month so far: about ${spent} of your ${cap} cap.`,
      partial: 'Some calls didn’t report what they used, so the real total may be higher.',
    },
    look: {
      title: 'Look',
      caption: 'Saved in this browser.',
      theme: 'Theme',
      themes: { system: 'Match this device', light: 'Light', dark: 'Dark' },
      textSize: 'Text size',
      textSizes: { normal: 'Normal', large: 'Large', larger: 'Larger' },
    },
    provider: {
      title: 'AI provider',
      caption: 'The service that searches and reads web pages for your hunts. You connect it with your own key.',
      using: (name: string) => `Hunts use ${name}.`,
      none: 'No provider is connected yet.',
      listLabel: 'Choose a provider',
      about: {
        gemini: 'Recommended. Free, but web search needs billing on.',
        openrouter: 'Many models, some free. Web search costs credit.',
        anthropic: 'Coming later',
        openai: 'Coming later',
      } satisfies Record<ProviderId, string>,
      keySaved: 'Key saved',
      inUse: 'In use',
      checks: {
        title: 'What it can do',
        names: {
          browser: 'Works straight from this browser',
          structured: 'Returns lead data the app can check',
          search: 'Searches the web for fresh posts',
        } satisfies Record<keyof ProviderChecks, string>,
        results: {
          yes: 'Yes',
          paid: 'Paid only',
          'paid-untested': 'Needs billing. Not checked yet',
          untested: 'Not checked yet',
        } satisfies Record<CheckResult, string>,
        searchNote: {
          gemini:
            "Gemini's free tier has no web search. Google says it needs billing turned on, with 5,000 searches a month free, then a charge. We haven't tested it with billing on yet. Hunts don't use it yet: fresh LinkedIn and X posts and funding news come through a Firecrawl key.",
          openrouter:
            'Each web search costs about 1 cent of OpenRouter credit. Hunts don’t use it yet: fresh LinkedIn and X posts and funding news come through a Firecrawl key.',
          anthropic: '',
          openai: '',
        } satisfies Record<ProviderId, string>,
      },
      notOffered: (names: readonly string[]) =>
        `${listWords(names)} ${names.length === 1 ? 'is' : 'are'} not offered yet. We have not confirmed that ${names.length === 1 ? 'it works' : 'they work'} from a browser with a real key.`,
    },
    key: {
      title: (name: string) => `Your ${name} key`,
      steps: {
        gemini: [
          'Open Google AI Studio and sign in with your Google account.',
          'Press "Create API key", then copy the key.',
          'Paste it below and press Test key.',
        ],
        openrouter: [
          'Open OpenRouter and sign in.',
          'Create a key, then copy it.',
          'Paste it below and press Test key.',
        ],
        anthropic: [],
        openai: [],
      } satisfies Record<ProviderId, readonly string[]>,
      openKeyPage: (name: string) => `Get a key from ${name}`,
      opensNewTab: '(opens in a new tab)',
      label: 'Key',
      replaceLabel: 'New key',
      /** Read after the label by screen readers, so two key fields on one screen have different names. */
      labelFor: (name: string) => ` for ${name}`,
      show: 'Show key',
      hide: 'Hide key',
      paste: 'Paste',
      pasteFailed: 'This browser did not allow pasting. Paste into the box with your keyboard instead.',
      test: 'Test key',
      testing: 'Testing…',
      testNote: (name: string) =>
        `The test sends one tiny request to ${name}. On a free tier it costs nothing. The key is saved only if it works.`,
      empty: 'Paste a key first.',
      connected: (name: string) => `Connected. Your ${name} key works, and it is saved in this browser.`,
      connectedForNow: (name: string) =>
        `Connected. Your ${name} key works. Saving is off, so it is kept only until you close this tab.`,
      problems: {
        'wrong-key': (name: string) => `This key didn't work with ${name}. Check that you copied all of it.`,
        'no-credit': (name: string) => `Your ${name} account is out of credit.`,
        'rate-limited': (name: string) => `${name} asked us to slow down. Wait a minute, then try again.`,
        'provider-down': (name: string) => `${name} isn't answering right now. Try again in a few minutes.`,
        'missing-capability': (name: string) => `${name} can't do what a hunt needs with this key.`,
        'no-connection': (name: string) => `We couldn't reach ${name}. Check your internet connection.`,
        timeout: (name: string) => `${name} didn't answer within 10 seconds. Try again.`,
        unknown: (name: string) => `The test with ${name} failed, and we couldn't tell why. Try again.`,
      } satisfies Record<KeyProblem, (name: string) => string>,
      saveFailed: 'The key works, but this browser would not save it. Try again.',
      remove: 'Remove key',
      removed: (name: string) => `Your ${name} key was removed from this browser.`,
      removeFailed: 'The key could not be removed. Try again.',
      privacy: (name: string) =>
        `Your key stays in this browser. It is sent only to ${name}, never to us, and it is never put in a backup file.`,
      optional: 'Optional',
      shared: 'On a shared computer, anyone who uses this browser can use your key. Remove it when you are done.',
    },
    /** The Firecrawl key (FR-2.3): the page reader that funding news, fresh posts and a portfolio page need. */
    reader: {
      caption:
        'Firecrawl searches the web for fresh hiring posts, and reads news pages for funding news with each item’s own link, so the app can check every round itself. Without it, hunts read only the Hacker News thread. On your profile, it can also read your portfolio page to fill in the form.',
      steps: [
        'Open Firecrawl and sign in. It has a free plan.',
        'Copy your API key.',
        'Paste it below and press Test key.',
      ],
      credits: (searches: number, pages: number) =>
        pages > 0
          ? `A search uses about 2 Firecrawl credits, and a page read 1. A hunt runs up to ${searches} searches for fresh posts, and reads up to ${pages} pages for funding news: the news lists, then one article for each new round. The searches carry your profile’s roles and skills. Reading your portfolio page usually uses 1 credit.`
          : `A search uses about 2 Firecrawl credits, and a page read 1. A hunt runs up to ${searches} searches for fresh posts. It reads no pages for funding news while funding news is off or no region is on. The searches carry your profile’s roles and skills. Reading your portfolio page usually uses 1 credit.`,
      testNote: 'The test asks Firecrawl for your credit balance. It uses no credits. The key is saved only if it works.',
    },
  },

  welcome: {
    stepOf: (step: number, total: number) => `Step ${step} of ${total}`,
    continue: 'Continue',
    back: 'Back',
    start: 'Get started',
    does: {
      title: 'Find about 20 people worth emailing, every day',
      lead: 'Job boards put you in a pile of hundreds. Get Me Hired looks where the pile is small.',
      points: [
        'Fresh hiring posts: under a day old, before the crowd arrives.',
        'Startups that just raised money. This is called a seed round, and it is usually when they start hiring.',
        'For each one: who to write to, how sure we are of their address, and facts worth mentioning.',
      ],
    },
    wont: {
      title: 'What it will never do',
      lead: 'These rules are built in. There is no setting to turn them off.',
      points: [
        'It never writes or sends your emails. A short email in your own words works better.',
        'It never logs in to LinkedIn or X to read posts.',
        'It never uses leaked or bought contact lists.',
        'It never tests an address by talking to a mail server.',
      ],
    },
    cost: {
      title: 'What it costs, and where your data lives',
      costTitle: 'Cost',
      cost: 'The app is free. Searching uses an AI service that you connect with your own key, which is a password-like code from that service. You pay them directly, and the app shows the cost before each search.',
      storageTitle: 'Your data',
      storage: (browser: string) =>
        `Everything is saved in ${browser} on this device, and nowhere else. If you clear this browser's data, your leads are deleted too.`,
      contactsNote:
        'You decide how to use the contact details you find. Follow the laws where you and they live, for example GDPR in Europe.',
    },
  },

  today: {
    title: 'Today',
    counterLabel: 'Emailed today',
    counter: (done: number, target: number) => `${done} of ${target}`,
    counterCaption: 'people emailed today',
    notRun: 'Not run today',
    hunting: 'Hunting…',
    hunted: (time: string) => `Hunted ${time}`,
    groupsLabel: 'Show',
    all: 'Everyone',
    groups: {
      followup: 'Follow-ups',
      attention: 'Back on your list',
      post: 'Fresh posts',
      funding: 'Just raised',
      community: 'Community',
    } satisfies Record<TodayGroup, string>,
    people: (count: number) => plural(count, 'person', 'people'),
    runHunt: "Run today's hunt",
    runSampleHunt: 'Run a sample hunt',
    huntNeedsProfile: (fields: readonly RequiredField[]) =>
      `Before a hunt can run, add ${missingWords(fields)} to your profile.`,
    huntNeedsKey: 'To run a real hunt, add an AI key in Settings. Or run a sample hunt to see how it works.',
    /**
     * What a hunt will read: the sources that will run (at least one does), then those switched off, then those
     * switched on that need a Firecrawl key.
     */
    huntReady: (running: Record<HuntSource, boolean>, switches: Record<HuntSource, boolean>, readerKey: boolean) => {
      const reads = SOURCE_ORDER.filter((id) => running[id]).map((id) => sourceNames[id]);
      const off = SOURCE_ORDER.filter((id) => !switches[id]).map((id) => sourceNames[id]);
      const needKey = readerKey ? [] : SOURCE_ORDER.filter((id) => id !== 'community' && switches[id]).map((id) => sourceNames[id]);
      // Switched on with a key, yet not running: every funding region is off (FR-10.3).
      const noRegion = readerKey && switches.funding && !running.funding;
      return [
        `This hunt reads ${listWords(reads)}.`,
        // Said with no verb that must agree with a source's name ("fresh hiring posts" is plural).
        off.length > 0 ? `Turned off in Settings: ${listWords(off)}.` : '',
        needKey.length > 0 ? `To read ${listWords(needKey)}, add a Firecrawl key in Settings.` : '',
        noRegion ? 'Funding news: no region is on in Settings.' : '',
      ]
        .filter(Boolean)
        .join(' ');
    },
    sampleHuntNote: 'A sample hunt searches nothing and sends nothing to any service.',
    /**
     * Every source is off for this hunt. `noRegion`: funding news is switched on with a key, but no region is on
     * (FR-10.3), so the switch that shows On is named, never only "every source is off".
     */
    sourcesOff: (noRegion: boolean) =>
      noRegion ? 'Funding news has no region on, and the other sources are off. Turn one on in Settings.' : 'Every source is off. Turn one on in Settings.',
    offline: 'You’re offline. Hunts need a connection.',
    interrupted: {
      body: (found: number, cost: string | null) =>
        [
          'Your last hunt stopped partway.',
          found === 0 ? 'It hadn’t found any leads yet.' : found === 1 ? 'The 1 lead it found is kept.' : `The ${found} leads it found are kept.`,
          cost === null ? '' : `The ${cost} it cost at the list price counts toward your cap.`,
        ]
          .filter(Boolean)
          .join(' '),
      note: 'Running it again searches from the start and counts toward your monthly cap again.',
      runAgain: 'Run it again',
      dismiss: 'Dismiss',
    },
    keysLocked: 'Your keys are locked. Enter your passphrase in Settings to hunt.',
    huntCost: (estimate: string, spent: string, cap: string) =>
      `A hunt costs about ${estimate} at the list price, if your key is billed. This month so far: ${spent} of your ${cap} cap.`,
    huntCostFree: 'This model is free, so hunts don’t count toward your monthly cap.',
    capReached: (cap: string) => `You've reached this month's cap of ${cap}. Raise it in Settings, or wait for next month.`,
    overCap: (cap: string) =>
      `This hunt could go past this month's cap of ${cap}. Raise the cap in Settings, or wait for next month.`,
    noPrice: "This model's cost isn't known, so your monthly cap can't be kept. Choose another provider in Settings.",
    leftOut: (count: number) =>
      `${plural(count, 'more lead is', 'more leads are')} waiting. They will show once you get through today's list.`,
    empty: {
      noProfile: {
        title: "Let's set up your profile first",
        body: 'The hunt uses it to find leads that fit you. You can also look around with invented sample leads.',
        action: 'Set up profile',
        sample: 'Try with sample data',
      },
      first: {
        title: 'Nothing here yet',
        body: 'Add an AI key in Settings to run your first hunt. Or look around with sample leads: they are invented, and always labelled.',
        action: 'Try with sample data',
        settings: 'Add a key',
      },
      nothingYet: {
        title: 'No leads yet',
        body: 'The hunt found nothing that fits your profile. Try adding more roles or skills, or run it again tomorrow: the thread grows every day.',
        action: 'Edit profile',
      },
      readyToHunt: {
        title: 'Run your first hunt',
        body: 'Press "Run today\'s hunt". It reads the Hacker News hiring thread and keeps the openings that fit your profile.',
      },
      sampleReady: {
        title: 'Run your first sample hunt',
        body: 'It plays back invented results, so you can see how a hunt works before you add a key.',
      },
      done: {
        title: 'You are done for today',
        body: (emailed: number, followups: number) =>
          `${plural(emailed, 'person', 'people')} emailed, ${plural(followups, 'follow-up', 'follow-ups')} sent.`,
        action: 'View the Board',
      },
      filtered: {
        title: 'Nobody in this group today',
        action: 'Show everyone',
      },
    },
    sampleBanner: 'These are sample leads. The companies, people and addresses are invented.',
    clearSample: 'Remove sample data',
  },

  hunt: {
    title: 'Hunt in progress',
    sampleTitle: 'Sample hunt in progress',
    steps: {
      posts: 'Searching for fresh hiring posts',
      freshness: 'Checking each post is under a day old',
      funding: 'Looking for startups that just raised money',
      community: 'Reading community job threads',
      contacts: 'Finding people and how to reach them',
    } satisfies Record<HuntStepId, string>,
    stepCount: (count: number) => `${count} checked`,
    stepStates: { waiting: 'Waiting', running: 'Running now', done: 'Done', failed: 'Failed', skipped: 'Skipped' },
    skipReasons: {
      'needs-search': 'Needs web search',
      'not-built': 'Not built yet',
      'needs-page-reader': 'Needs a Firecrawl key',
      'switched-off': 'Off for now',
      'no-cost-bound': "Its cost can't be kept under your cap",
      'no-region': 'No region on',
    },
    tally: (kept: number, dropped: number) => `Kept ${kept} · Dropped ${dropped}`,
    cancel: 'Cancel',
    finished: (kept: number) => `Hunt finished. ${plural(kept, 'new lead', 'new leads')} added.`,
    cancelled: (kept: number) => `Hunt cancelled. ${plural(kept, 'lead', 'leads')} found so far ${kept === 1 ? 'was' : 'were'} kept.`,
    nothingNew: 'Hunt finished. Nothing new today.',
    otherTab: 'A hunt is already running in another tab of this app. Wait for it to finish there.',
    yourProvider: 'your AI provider',
    seeReport: 'See the report',
    failedSources: (hosts: readonly string[]) => `We couldn't search ${listWords(hosts)} today.`,
    /** Why Firecrawl stopped, for the stages that met the same problem. The rest of the hunt still ran. */
    readerFailed: (steps: readonly ('posts' | 'funding')[], problem: KeyProblem) =>
      `${capitalised(listWords(steps.map((step) => readerStepNames[step])))} stopped early: ${
        problem === 'wrong-key'
          ? 'your Firecrawl key didn’t work. Check it in Settings.'
          : problem === 'no-credit'
            ? 'your Firecrawl plan is out of credits.'
            : problem === 'rate-limited'
              ? 'Firecrawl asked us to slow down. Try again in a few minutes.'
              : problem === 'no-connection'
                ? 'we couldn’t reach Firecrawl. Check your internet connection.'
                : 'something went wrong with Firecrawl. Try again later.'
      }`,
    unread: (count: number) =>
      `We couldn't check ${plural(count, 'possible lead', 'possible leads')} this time. Run the hunt again later to try them.`,
    /** Why a hunt stopped, in one or two sentences. Shared by the banner and the run report. */
    failedWhy: (problem: HuntProblem, provider: string, cap?: { usd: string; partial: boolean }) =>
      problem === 'cap-reached'
        ? [
            cap ? `You've reached this month's cap of ${cap.usd}.` : "You've reached this month's spending cap.",
            cap?.partial ? 'Some calls didn’t report what they used, so the real total may be higher.' : '',
            'Raise it in Settings, or wait for next month.',
          ]
            .filter(Boolean)
            .join(' ')
        : problem === 'hn-down'
        ? "Hacker News isn't answering right now. Try again later."
        : problem === 'rate-limited'
          ? `${provider} asked us to slow down. Try again in a few minutes.`
          : problem === 'wrong-key'
            ? `This key didn't work with ${provider}. Check it in Settings.`
            : problem === 'no-credit'
              ? `Your ${provider} account is out of credit.`
              : problem === 'no-connection'
                ? `We couldn't reach ${provider}. Check your internet connection.`
                : `Something went wrong with ${provider}. Try again.`,
    keptBeforeStop: (kept: number) => `${plural(kept, 'lead', 'leads')} found before it stopped ${kept === 1 ? 'was' : 'were'} kept.`,
    failed: (problem: HuntProblem, provider: string, kept: number, cap?: { usd: string; partial: boolean }) =>
      [`The hunt stopped.`, strings.hunt.failedWhy(problem, provider, cap), kept > 0 ? strings.hunt.keptBeforeStop(kept) : '']
        .filter(Boolean)
        .join(' '),
  },

  lead: {
    sample: 'Sample',
    tier: (tier: Tier) => `Tier ${tier}`,
    why: {
      followup: (number: number, due: string) => `Follow-up ${number} was due ${due}`,
      followupToday: (number: number) => `Follow-up ${number} is due today`,
      attention: {
        'new-signal': 'New signal from a company you already know',
        'back-from-not-now': 'Back from Not now',
      } satisfies Record<Attention, string>,
      group: {
        post: 'Fresh post',
        funding: 'Just raised',
        community: 'Community thread',
      } satisfies Record<NewGroup, string>,
      ageUnknown: 'age unknown',
    },
    age: {
      underHour: 'under 1h old',
      hours: (hours: number) => `${hours}h old`,
      days: (days: number) => `${plural(days, 'day', 'days')} old`,
      roundDays: (days: number) => (days === 0 ? 'today' : `${plural(days, 'day', 'days')} ago`),
      about: (text: string) => `about ${text}`,
      unknown: 'Age unknown',
    },
    facts: {
      posted: 'Posted',
      announced: 'Announced',
      likes: 'Reactions',
      likesUnknown: 'Reactions unknown',
      round: 'Round',
      role: 'Role',
      noRole: 'No open role listed',
      location: 'Location',
    },
    signals: {
      'pay-unknown': 'Pay unknown',
      relocation: 'Needs a move',
      'visa-unknown': 'Visa help unknown',
      'seniority-stretch': 'Senior for you',
      'outside-domains': 'Doesn’t mention your fields',
      'no-open-role': 'No open role',
      'equity-only': 'Equity only',
      timezone: 'Far time zone',
      'guess-only': 'Guessed addresses only',
      'dm-or-form': 'Asked for a DM or form',
    } satisfies Record<Signal, string>,
    signalsLabel: 'Things to know',
    fitLabel: 'Why it fits',
    peopleLabel: 'People',
    peopleProgress: (emailed: number, total: number) => `${emailed} of ${total} emailed`,
    noPeople: 'Nobody found to write to yet.',
    labels: {
      published: 'Published',
      pattern: 'Pattern',
      guess: 'Guess',
    } satisfies Record<ContactLabel, string>,
    foundOn: 'See where it is written',
    patternFrom: (example: string) => `Built from ${example}`,
    verify: 'Verify before sending',
    verifyWhy: 'Why?',
    verifyExplain: {
      pattern:
        'We built this address from the way the company writes its other addresses. It is likely right, but nobody published it. Check it with your own tool before you send.',
      guess:
        'We found no proof for this address. It is a guess from the person’s first name. Check it with your own tool before you send.',
    },
    asked: 'What the post asked for',
    askedMethods: { dm: 'A direct message on', form: 'This form', apply: 'This apply page' },
    copy: (address: string) => `Copy ${address}`,
    copied: 'Copied',
    openMail: (name: string) => `Open your mail app to write to ${name}`,
    markEmailed: 'Mark as emailed',
    dontContact: 'Don’t contact',
    dontContactFor: (name: string) => `Don’t contact ${name}`,
    dontContactConfirm: (name: string, company: string) =>
      `Block ${name} at ${company}? They will be taken off this lead and left out of every hunt. You can unblock them under Data.`,
    deletePerson: 'Delete',
    deletePersonFor: (name: string) => `Delete ${name}`,
    deleteDialog: {
      title: (name: string) => `Delete ${name}?`,
      body: (company: string) =>
        `Their name and contact details will be removed from this browser, including your saved run reports. The ${company} lead stays.`,
      stays: [
        'Your own notes on this lead are kept as you wrote them, so they may still mention this person.',
        'Backups and reports you already downloaded are files on your computer. The app can’t change them.',
        'A later hunt may find this person again. To stop that, also add them to your do-not-contact list.',
      ],
      // Shown after the first line above, only when some application holds notes (FR-19.7).
      applicationNotes: 'Your notes on applications are kept as you wrote them too.',
      // Shown after the first line above, when the lead's post link names an account: it stays, and may hold a name (FRD D26).
      postLink: 'The link to the post is kept on this lead and in your saved reports, so you can still open it. The link may hold the poster’s name.',
      // Shown after those, when this browser holds an application: no CV version is changed (FRD D24).
      savedCvs: 'CVs you saved for applications are kept as they are too. A line you wrote yourself in one may still mention this person.',
      cancel: 'Cancel',
      deleteOnly: 'Delete',
      deleteAndBlock: 'Delete and don’t contact again',
      folderCopies:
        'Your linked folder keeps a copy of its files on each day you save, in .get-me-hired/backups, until 14 later days with a save have passed. Copies made before this delete still hold this person.',
      reportsIntro: (name: string) => `These saved reports would still mention ${name}, because the app didn’t write those lines:`,
      reportsDelete: 'Also delete these reports from this browser. This can’t be undone here; an earlier backup and your folder’s copy still hold them.',
    },
    clearCopies: {
      title: (name: string) => `Clear the copies in your folder that still hold ${name}?`,
      body: 'The app saves to your folder first, then looks for them in your folder’s files and its daily copies. You see every file before anything is deleted.',
      clear: 'Clear the copies in my folder',
      notNow: 'Not now',
      notNowNote: 'Not now ends this: the app forgets the name when this closes, and the copies stay until 14 later days with a save have passed.',
      saving: 'Saving to your folder…',
      checking: 'Looking for them in your folder…',
      deleting: 'Deleting…',
      saveFailed: 'Nothing was checked or deleted.',
      tryAgain: 'Try again',
      unreadable: 'Your folder couldn’t be read, so nothing was checked or deleted.',
      notDeleted: 'The app couldn’t start deleting, so nothing was deleted. Try again.',
      stopped: 'Deleting stopped partway, so some of these files may already be gone and others not. Look in .get-me-hired/backups in your folder.',
      confirmTitle: (count: number, name: string) => `Delete ${plural(count, 'copied file', 'copied files')} that still hold ${name}?`,
      confirmBody:
        'They are in .get-me-hired/backups in your folder. Each day’s profile.md, bank.json and cv.json copies are kept, so a day’s copy will be partial. This can’t be undone.',
      listLabel: 'Files to delete',
      deleteFiles: (count: number) => `Delete ${plural(count, 'file', 'files')}`,
      cancel: 'Cancel',
      deleted: (count: number) => `Deleted ${plural(count, 'copied file', 'copied files')}.`,
      noneFound: 'No copied file held them.',
      live: 'Still in your folder, not changed by the app (old reports are never written over, and some rows are kept as written). While these hold them, later copies will too:',
      held: 'This browser now holds these too, brought in from your folder when it saved, and they name them. The app writes them to your folder again on each save, so deleting the files there won’t keep them out:',
      kept: 'Kept by your choice, the profile.md, bank.json and cv.json copies:',
      couldNotCheck: 'Couldn’t be checked, so left as they are:',
      changed: 'Changed since the check, so left as they are:',
      failed: 'Your folder refused to delete these:',
      clean: (name: string) => `Among those files, the app found none left that holds ${name} or their addresses.`,
      scope: 'The app looks only at the files it writes: your folder’s own and its complete daily copies. It doesn’t look at files you put there, or at a copy that was cut short.',
      close: 'Close',
    },
    notesLabel: 'Your notes',
    notesHelp: 'Only for you. They’re never sent with a hunt or to your AI provider.',
    notesLeft: (count: number) => `${count} characters left.`,
    saveNotes: 'Save notes',
    notesSaved: 'Notes saved.',
    peopleRemoved: 'The people on this lead were removed after it ended, as set in Settings → Keeping data.',
    deleted: (name: string) => `${name} was deleted.`,
    reportsDeleted: (count: number) => `${plural(count, 'saved report', 'saved reports')} ${count === 1 ? 'was' : 'were'} deleted. The counts stay in History.`,
    reportsStill: (count: number, which: string) =>
      `${plural(count, 'saved report', 'saved reports')} still ${count === 1 ? 'mentions' : 'mention'} them: ${which}. ${count === 1 ? 'It' : 'Each'} changed after you opened this, or was not on the list.`,
    longerLeft: (count: number) =>
      `${plural(count, 'longer address', 'longer addresses')} that ${count === 1 ? 'contains theirs was left as it is' : 'contain theirs were left as they are'}. It may be someone else’s address, or theirs run into a word. Check this lead, your reports and your applications.`,
    deletedAndBlocked: (name: string) => `${name} was deleted and added to your do-not-contact list.`,
    blockedPerson: (name: string) => `${name} is on your do-not-contact list. You can unblock them under Data.`,
    notDeleted: (name: string) => `${name} was not deleted: another tab saved changes at the same moment, or this browser couldn’t save. Try again.`,
    markFollowup: (number: number) => `Mark follow-up ${number} as sent`,
    emailedOn: (date: string) => `Emailed ${date}`,
    followupSentOn: (number: number, date: string) => `Follow-up ${number} sent ${date}`,
    undo: 'Undo',
    hooksLabel: 'Facts you can mention',
    hooksNote: 'These are facts, not email text. Write the email in your own words.',
    hookSource: 'Source',
    sourcesLabel: 'Where this lead came from',
    sourceKinds: { post: 'Hiring post', funding: 'Funding news', community: 'Community thread' },
    readBy: (provider: string) =>
      `The round, its date and the headline were read by ${provider} from the linked page. Not checked by the app.`,
    /** A lead built from a search result's preview (FRD D26): never shown as checked against the post. */
    previewRead: 'Read from a search preview, not the post itself.',
    details: 'Details',
    close: 'Close',
    history: 'History',
    historyEntry: (status: string, date: string) => `${status} on ${date}`,
    moveTo: 'Move to',
    moveToFor: (company: string) => `Move ${company} to`,
  },

  statuses: {
    new: 'New',
    emailed: 'Emailed',
    replied: 'Replied',
    call: 'Call',
    offer: 'Offer',
    'not-now': 'Not now',
    'no-reply': 'No reply',
    rejected: 'Rejected',
    skip: 'Skip',
  } satisfies Record<LeadStatus, string>,

  board: {
    title: 'Board',
    intro: 'Every lead, from found to offer. Move a lead with its "Move to" menu, or drag it to a column.',
    count: (count: number) => plural(count, 'lead', 'leads'),
    emptyColumn: 'Nothing here.',
    moved: (company: string, status: string) => `${company} moved to ${status}.`,
    undo: 'Undo',
    changeBack: 'To change it back, use its Move to menu.',
    filter: {
      title: 'Find leads',
      search: 'Search',
      searchHelp: 'Company, role, place, what they do, or web address.',
      type: 'Type',
      types: { any: 'Any type', post: 'Hiring posts', funding: 'Just raised', community: 'Community threads' },
      fields: 'Field',
      fieldChoices: { any: 'Any field', out: 'Mentions none of your fields' },
      fieldsNeedProfile: 'Add your fields to your profile to use this.',
      label: 'Best address',
      labels: { any: 'Any address', published: 'Published', pattern: 'Pattern', guess: 'Guess', none: 'No email' },
      found: 'Found',
      foundChoices: { any: 'Any time', '7': 'Last 7 days', '30': 'Last 30 days' },
      columns: 'Columns',
      allColumns: 'All',
      clear: 'Clear',
      more: 'More filters',
      fewer: 'Fewer filters',
      showing: (shown: number, total: number) => `Showing ${shown} of ${total} ${total === 1 ? 'lead' : 'leads'}.`,
      hiddenColumn: 'Its column is hidden by your filter.',
    },
    undone: (company: string, status: string) => `${company} is back in ${status}.`,
    cantUndo: (company: string) => `Can’t undo: ${company} changed since.`,
    dismiss: 'Dismiss',
    notNow: {
      title: (company: string) => `Not now: when should ${company} come back?`,
      body: 'On that date, the lead returns to Today under "Back from Not now", with the status it had before.',
      date: 'Come back on',
      confirm: 'Move to Not now',
      cancel: 'Cancel',
    },
    empty: {
      title: 'No leads yet',
      body: 'Leads show up here after a hunt.',
      action: 'Go to Today',
    },
  },

  profile: {
    title: 'Your profile',
    intro:
      'The hunt reads this to decide which leads fit you. Answer in your own words. Nothing is saved until you press Save profile.',
    required: 'Required',
    missing: (fields: readonly RequiredField[]) => `Before a hunt can run, add ${missingWords(fields)}.`,
    complete: 'Your profile has everything a hunt needs.',
    groups: {
      basics: { title: 'The five questions', caption: 'The same five questions the Get Me Hired skill asks.' },
      prefer: { title: 'What you prefer', caption: 'Leads outside these get a tag, but they stay on your list.' },
      skip: { title: 'What to skip', caption: 'Leads that match these are dropped.' },
      moving: { title: 'Moving and visas', caption: 'Fill these in only if they matter to you.' },
      background: {
        title: 'About you',
        caption: 'Facts the hunt can link to a company, so you have something real to mention.',
      },
    },
    fields: {
      roles: {
        label: 'Roles you want',
        help: 'Type a role and press Enter. Add as many as you like.',
        examples: ['Frontend engineer', 'Design engineer', 'Full-stack engineer', 'Product designer'],
      },
      skills: {
        label: 'Your skills and tools',
        help: 'The tools you use and what you are best at.',
        examples: ['TypeScript', 'React', 'Python', 'Figma'],
      },
      location: { label: 'Where you live', help: 'City and country, for example "Lagos, Nigeria".', placeholder: 'City, country' },
      remote: {
        label: 'How you want to work',
        options: {
          remote: 'Remote only',
          hybrid: 'Remote or hybrid',
          any: 'Remote, hybrid or in an office',
        } satisfies Record<RemotePreference, string>,
      },
      timeZone: { label: 'Your time zone', help: 'For example "UTC+1". Leads far from it get a tag.', placeholder: 'UTC+1' },
      floor: {
        label: 'Your pay floor',
        help: 'The least you would take, for example "$60k a year". Jobs that pay less are dropped.',
        placeholder: '$60k a year',
      },
      proofLinks: {
        label: 'Proof links',
        help: '2 to 4 things you built. Each one gets a link and one line about it.',
        item: (number: number) => `Proof link ${number}`,
        url: 'Link',
        line: 'One line about it',
        add: 'Add a proof link',
        remove: (number: number) => `Remove proof link ${number}`,
        bad: 'This needs a web address that starts with https://',
      },
      domains: {
        label: 'Fields you care about',
        help: 'The kinds of companies you want to work for.',
        examples: ['AI dev tools', 'Fintech', 'Design tools', 'Climate', 'Health', 'Education'],
      },
      stages: {
        label: 'Company stages',
        help: 'How far along a company is. Seed means it just raised its first real money.',
        examples: ['Pre-seed', 'Seed', 'Series A', 'Series B or later'],
      },
      teamSize: { label: 'Team size', help: 'For example "under 20 people".', placeholder: 'Under 20 people' },
      skipCompanies: {
        label: 'Companies or fields to skip',
        help: 'Names or kinds of companies you never want to see.',
        examples: ['Ad tech', 'Gambling', 'Crypto'],
      },
      skipRoles: {
        label: 'Roles to skip',
        help: 'Kinds of jobs you do not want.',
        examples: ['Mobile only', 'QA', 'Sales engineer'],
      },
      relocation: {
        label: 'Would you move for a job?',
        help: 'For example "only for at least $90k with visa help". Leave it empty if you would not move.',
      },
      visa: { label: 'Visa needs', help: 'For example "I need a visa to work in the US".' },
      background: {
        label: 'Facts about you',
        help: 'One fact each, for example "I ran a design studio for 3 years".',
        item: (number: number) => `Fact ${number}`,
        add: 'Add a fact',
        remove: (number: number) => `Remove fact ${number}`,
      },
    },
    chips: {
      examples: 'Ideas:',
      add: (item: string) => `Add ${item}`,
      remove: (item: string) => `Remove ${item}`,
      added: (item: string) => `${item} added.`,
      removed: (item: string) => `${item} removed.`,
    },
    save: 'Save profile',
    saved: 'Profile saved.',
    notSaved: 'Nothing was saved: another tab saved changes at the same moment, or this browser couldn’t save. Try again.',
    unsaved: 'You have changes that are not saved yet.',
    allSaved: 'All changes are saved.',
    /** With saving off, the profile lives only until the tab closes. */
    savedForNow: 'Profile kept for this visit. Saving is off, so it is lost when you close this tab.',
    allSavedForNow: 'Saving is off. Download profile.md to keep a copy.',
    fixFirst: 'Fix the proof links marked below, then save.',
    leave: 'Your profile has changes that are not saved. Leave without saving?',
    fromCv: {
      title: 'Fill in from your CV or portfolio',
      body: 'Pick your CV as a Word file (.docx). Your AI reads its text and adds the roles, skills, place, links and facts it finds. Nothing you typed is changed, and you check every field before you save.',
      pdfLater: 'PDF files can’t be read yet. Save your CV as a Word file, or fill in the form yourself.',
      choose: 'Choose a Word file',
      reading: 'Reading the file…',
      noKey: 'This needs an AI key. Add one in Settings, or fill in the form yourself.',
      addKey: 'Add a key',
      locked: 'Your keys are locked. Enter your passphrase in Settings to use them here.',
      offline: 'You’re offline. Filling in from a CV or a page needs a connection.',
      askTitle: (provider: string) => `Send your CV to ${provider}?`,
      askBody: (file: string, provider: string) =>
        `To fill in the form, the app sends the text of ${file} to ${provider}, using your key. Nothing else is sent with it. Nothing is saved until you press Save profile.`,
      send: (provider: string) => `Send to ${provider}`,
      decline: 'No, I’ll fill it in myself',
      declined: 'Nothing was sent. Fill in the five questions below.',
      working: (provider: string) => `${provider} is reading your CV…`,
      stop: 'Stop',
      stopped: 'Stopped. Nothing was added to the form.',
      added: (parts: readonly string[]) =>
        `Added from your CV: ${listWords(parts)}. Each one is printed in your CV, but check that it’s right, then press Save profile.`,
      nothingNew: 'Your CV held nothing the form doesn’t have already.',
      parts: {
        roles: (count: number) => plural(count, 'role', 'roles'),
        skills: (count: number) => plural(count, 'skill', 'skills'),
        location: () => 'where you live',
        timeZone: () => 'your time zone',
        proofLinks: (count: number) => plural(count, 'link', 'links'),
        background: (count: number) => plural(count, 'fact about you', 'facts about you'),
      } satisfies Record<DraftField, (count: number) => string>,
      leftOut: (count: number) =>
        count === 1
          ? 'The AI gave 1 thing that isn’t in your CV, so it was left out.'
          : `The AI gave ${count} things that aren’t in your CV, so they were left out.`,
      truncated: 'Your CV is long, so only its first part was read.',
      wishes: 'Your pay floor, what you prefer and what to skip aren’t in a CV. Fill those in yourself.',
      noText: 'We couldn’t read text from this file. It may be a scan. Fill in the five questions below instead.',
      /** A portfolio page (FR-3.1, FRD D28): Firecrawl reads it, then the AI drafts from its text and links. */
      page: {
        body: 'Or give the address of a page about you, such as your portfolio or personal site. Firecrawl reads the page, then your AI reads its text and links in the same way.',
        label: 'Your portfolio page',
        help: 'A web page about you. LinkedIn pages and PDF files can’t be read.',
        read: 'Read page',
        needsReader: 'Reading a page needs a Firecrawl key. Add one in Settings.',
        addReaderKey: 'Add a Firecrawl key',
        notWeb: 'This isn’t a web address. Check it, such as https://yourname.example.',
        linkedIn: 'LinkedIn pages can’t be read. Use your CV, or fill in the form yourself.',
        pdf: 'This is a PDF file, and PDFs can’t be read yet. Give the address of a web page, or fill in the form yourself.',
        askTitle: (provider: string) => `Read this page and send it to ${provider}?`,
        askBody: (address: string, provider: string) =>
          `Firecrawl reads ${address}, using your Firecrawl key. That usually uses 1 credit, and a page that can’t be read may still use one. Then the app sends all of the page’s text and its links to ${provider}, using your key. Nothing else is sent with them. Nothing is saved until you press Save profile.`,
        send: (provider: string) => `Read and send to ${provider}`,
        reading: 'Firecrawl is reading the page…',
        working: (provider: string) => `${provider} is reading the page…`,
        stoppedReading: 'Stopped. Nothing was added to the form. Firecrawl may still count the read.',
        failed: 'Firecrawl couldn’t read this page. Check the address, or fill in the form yourself.',
        notPage: 'This address gives a file, not a web page, so nothing was sent to your AI.',
        endedOnLinkedIn: 'This address leads to LinkedIn, which can’t be read, so nothing was sent to your AI.',
        noText: 'This page has too little text to read, so nothing was sent to your AI.',
        capReached: 'This could take you past your monthly spending cap, so the page wasn’t read. Raise the cap in Settings, or fill in the form yourself.',
        notLoaded: 'Part of the app didn’t load, so the page wasn’t read. Check your connection, reload the page, and try again.',
        creditsUsed: (count: number) => `Used ${plural(count, 'Firecrawl credit', 'Firecrawl credits')}.`,
        added: (parts: readonly string[]) =>
          `Added from the page: ${listWords(parts)}. Each one is printed on the page, but check that it’s right, then press Save profile.`,
        nothingNew: 'The page held nothing the form doesn’t have already.',
        leftOut: (count: number) =>
          count === 1
            ? 'The AI gave 1 thing that isn’t on the page, so it was left out.'
            : `The AI gave ${count} things that aren’t on the page, so they were left out.`,
        truncated: 'The page is long, so only its first part was read.',
        wishes: 'Your pay floor, what you prefer and what to skip are yours to say. Fill those in yourself.',
        draftUnknown: (name: string) => `Reading the page with ${name} failed, and we couldn’t tell why. Try again.`,
        /** Why Firecrawl stopped. */
        reader: {
          'wrong-key': 'Your Firecrawl key didn’t work. Check it in Settings.',
          'no-credit': 'Your Firecrawl plan is out of credits.',
          'rate-limited': 'Firecrawl asked us to slow down. Wait a minute, then try again.',
          'provider-down': 'Firecrawl isn’t answering right now. Try again in a few minutes.',
          'missing-capability': 'Firecrawl can’t do this with your key.',
          'no-connection': 'We couldn’t reach Firecrawl. Check your internet connection.',
          timeout: 'Firecrawl took too long to answer. Try again.',
          unknown: 'Something went wrong with Firecrawl. Try again later.',
        } satisfies Record<KeyProblem, string>,
      },
      tooBig: 'This file is bigger than 10 MB. Pick a smaller one.',
      notWord: 'This file can’t be read as a Word file (.docx).',
      problems: {
        'cap-reached': () => 'This could take you past your monthly spending cap. Raise the cap in Settings, or fill in the form yourself.',
        'wrong-key': (name: string) => `Your ${name} key didn’t work. Check it in Settings.`,
        'no-credit': (name: string) => `Your ${name} account is out of credit.`,
        'rate-limited': (name: string) => `${name} asked us to slow down. Wait a minute, then try again.`,
        'provider-down': (name: string) => `${name} isn’t answering right now. Try again in a few minutes.`,
        'missing-capability': (name: string) => `${name} can’t do this with your key.`,
        'no-connection': (name: string) => `We couldn’t reach ${name}. Check your internet connection.`,
        timeout: (name: string) => `${name} took too long to answer. Try again.`,
        unknown: (name: string) => `Reading your CV with ${name} failed, and we couldn’t tell why. Try again.`,
      } satisfies Record<KeyProblem | 'cap-reached', (name: string) => string>,
    },
    file: {
      title: 'profile.md',
      body: 'The same file the Get Me Hired skill uses. Download it to keep a copy, or open one to fill in this form.',
      download: 'Download profile.md',
      open: 'Open a profile.md',
      opened: 'Loaded from the file. Check it, then press Save profile.',
      notProfile: 'This file does not look like a profile.md. It needs a "Five questions" heading.',
      tooBig: 'This file is too big to be a profile.md.',
      unreadable: 'This file could not be read.',
    },
  },

  /**
   * The run report (FR-8.1), in the agent skill's `runs/YYYY-MM-DD.md` shape. Its
   * first 4 headings are the skill's, word for word. The rest are the app's own
   * additions, recorded in FRD §11.5 as changes the skill should take.
   */
  report: {
    title: (date: string) => `# Hunt: ${date}`,
    sampleNote: 'Sample hunt: these results are invented, and no service was called.',
    status: {
      completed: (kept: number, dropped: number) =>
        `Completed. ${plural(kept, 'new lead', 'new leads')} kept, ${plural(dropped, 'lead', 'leads')} dropped.`,
      cancelled: (kept: number, dropped: number) =>
        `Cancelled. ${plural(kept, 'new lead', 'new leads')} found before it stopped ${kept === 1 ? 'was' : 'were'} kept, ${plural(dropped, 'lead', 'leads')} dropped.`,
    },
    headings: {
      posts: '## Fresh posts',
      funding: '## Just raised',
      followups: '## Follow-ups due',
      dry: '## Dry queries',
      community: '## Community threads',
      dropped: '## Dropped, and why',
      failedSources: "## Couldn't search today",
      notSearched: '## Not searched',
      cost: '## Provider and cost',
    },
    none: '- None.',
    opening: (url: string, posted: string) => `- Opening: ${url} (posted ${posted}, from the Hacker News API)`,
    post: (url: string) => `- Post: ${url}`,
    round: (company: string, round: string, date: string, url: string) => `### ${company}: ${round} (${date}, ${url})`,
    readBy: (provider: string) => `- Read by ${provider} from the linked page. Not checked by the app.`,
    previewRead: "- Read from the search result's preview. The post itself wasn't opened.",
    fit: (fit: string) => `- Fit: ${fit}`,
    contact: (name: string, role: string, email: string, label: string, evidence: string) =>
      `- Contact: ${name} (${role}). ${email} (${label}, ${evidence})`,
    noContact: '- Contact: nobody found yet.',
    contactRemoved: '- Contact: (removed).',
    removed: '(removed)',
    hook: (text: string, url: string) => `- Hook: ${text} ${url}`,
    followup: (company: string, emailedOn: string, number: number) =>
      `- ${company}: emailed ${emailedOn}, no reply. Follow-up ${number} is due.`,
    dryStep: {
      posts: 'Fresh posts: nothing new fit your profile.',
      funding: 'Funding news: no recent seed round could be confirmed.',
      community: 'Hacker News hiring thread: nothing new fit your profile.',
    },
    dropped: (company: string, reason: string, url: string) => `- ${company}: ${reason}. ${url}`,
    /** A drop that keeps no address: a post, whose address may hold the poster's name (FRD D26). */
    droppedNoLink: (company: string, reason: string) => `- ${company}: ${reason}.`,
    /** Stands for the company of a dropped post that named none the app could find. */
    noCompany: 'A post that named no company',
    unread: (count: number) => `- ${plural(count, 'possible lead', 'possible leads')} couldn't be checked this time.`,
    notSearched: (step: string, reason: string) => `- ${step}: ${reason}.`,
    /** One listing's rounds that were left out, with each cause already counted. */
    fundingSkips: (host: string, total: number, causes: readonly string[]) =>
      `- Funding news, ${host}: ${plural(total, 'round', 'rounds')} left out: ${causes.join(', ')}.`,
    /** The search results the fresh posts stage left out, with each cause already counted. */
    postSkips: (total: number, causes: readonly string[]) =>
      `- Fresh posts: ${plural(total, 'search result', 'search results')} left out: ${causes.join(', ')}.`,
    postSkip: {
      stale: 'older than a day',
      'no-post-id': 'no post ID in the link',
      'bad-post-id': 'a post ID with an impossible date',
      'listed-twice': 'listed twice',
    } satisfies Record<PostSkip, string>,
    /** A fresh posts search that found nothing under a day old. The query holds the profile's own words. */
    dryPostSearch: (query: string, hits: number) =>
      `- Fresh posts search “${query}”: ${plural(hits, 'result', 'results')}, none under a day old.`,
    fundingSkip: {
      'company-not-in-text': 'company not in the page',
      'link-not-on-page': 'link not on the page',
      'round-not-in-text': 'round words not in the page',
      'later-stage': 'Series A or later',
      'no-stage': 'no stage named on the list or in the article',
      'listing-link': 'no link of its own',
      'no-full-date': 'no full date',
      stale: 'older than 14 days',
      'future-date': 'dated after today',
      'listed-twice': 'listed twice',
    } satisfies Record<FundingSkip, string>,
    provider: (name: string, model: string) => `- Provider: ${name}, model ${model}.`,
    reader: (credits: number) =>
      `- Page reader: Firecrawl. ${plural(credits, 'credit', 'credits')} used, from your Firecrawl plan. They don't count toward your monthly cap.`,
    noProvider: '- Provider: none. A sample hunt calls no service.',
    calls: (calls: number, inputTokens: string, outputTokens: string) =>
      `- Model calls: ${calls}. Tokens: ${inputTokens} in, ${outputTokens} out.`,
    unreported: (count: number) =>
      `- ${plural(count, 'call', 'calls')} didn't report ${count === 1 ? 'its' : 'their'} tokens, so the figures below leave ${count === 1 ? 'it' : 'them'} out.`,
    costFree: (provider: string) => `- Cost: nothing, if your key is on ${provider}'s free tier.`,
    costFreeModel: '- Cost: nothing. This model is free.',
    costPaid: (amount: string, checkedOn: string) =>
      `- If your key has billing on, this run cost about ${amount} at the list price. Worked out from the price table dated ${checkedOn}, not read from your bill.`,
    costUnknown: '- Cost: not known for this model.',
    costSample: '- Cost: nothing.',
    stopped: (why: string) => `Stopped. ${why}`,
    fileName: (date: string, number: number) => `${date}${number > 1 ? `-${number}` : ''}.md`,
  },

  drafts: {
    title: 'Draft checker',
    intro: 'Paste an email you wrote. The app checks it and shows each problem with its line. It never rewrites your words.',
    yourDraft: 'Your draft',
    forLead: 'Which lead it’s for (optional)',
    noLead: 'Not for a lead',
    leadOption: (company: string, role: string) => `${company}: ${role}`,
    subject: 'Subject',
    body: 'Email',
    private: 'Your draft stays on this screen. It isn’t saved, backed up or sent anywhere.',
    check: 'Check draft',
    checkAgain: 'Check again',
    results: 'Checks',
    notYet: 'Paste your draft, then check it.',
    noProblems: 'No problems found in the checks the app can make.',
    problemCount: (count: number) => (count === 1 ? '1 problem found.' : `${count} problems found.`),
    passed: 'Passed.',
    onLine: (line: number) => `Line ${line}:`,
    needsAi: 'Not checked. This needs judgement, so it needs your AI key, which the checker doesn’t use yet.',
    needsLead: 'Pick the lead to check this.',
    neverRewrites: 'The checker only points at problems. It never suggests new wording: the email should sound like you.',
    checks: {
      length: '5 lines or fewer',
      'first-line': 'The first line is about them',
      'proof-link': 'One proof link',
      'small-ask': 'One small ask',
      'stock-opener': 'No stock openers',
      subject: 'The subject names the role or the hook',
    },
    problems: {
      tooLong: (lines: number) => `The message is ${lines} lines. Keep it to 5 or fewer.`,
      stockOpener: 'This opens with a stock phrase. Start with something about them.',
      noLink: 'There’s no link to your work.',
      manyLinks: (links: number) => `There are ${links} links. Keep the one that shows your work best.`,
      noSubject: 'There’s no subject.',
      subjectMisses: 'The subject names neither the role nor a fact from the lead.',
    },
  },

  history: {
    title: 'History',
    intro: 'Every hunt, newest first, with its report.',
    empty: { title: 'No hunts yet', body: 'Each hunt you run saves a report here.' },
    status: { completed: 'Completed', cancelled: 'Cancelled', failed: 'Stopped' },
    sample: 'Sample',
    counts: (kept: number, dropped: number) => `${plural(kept, 'lead', 'leads')} kept · ${dropped} dropped`,
    show: 'Show report',
    hide: 'Hide report',
    download: 'Download report',
    noReport: 'This hunt ran before reports were added, so it has none.',
    reportExpired: (days: number) => `Its report was deleted after ${days} days, as set in Settings. The counts stay.`,
    reportDeleted: 'You deleted its report, because it still mentioned a person you deleted. The counts stay.',
  },

  dropReasons: {
    stale: 'Too old',
    'too-popular': 'Too many reactions',
    recruiter: 'Posted by a recruiter',
    'role-mismatch': 'Different kind of role',
    location: 'Wrong location',
    'pay-below-floor': 'Pay below your floor',
    'skip-list': 'On your skip list',
    'do-not-contact': 'On your do-not-contact list',
    duplicate: 'Already in your leads',
    unverifiable: 'Could not be confirmed',
  } satisfies Record<DropReason, string>,

  data: {
    title: 'Data',
    storage: {
      title: 'Where your data lives',
      body: (browser: string) =>
        `Your leads are saved in ${browser} on this device. Nothing is sent to us: there is no account and no server.`,
      persistent: {
        granted: 'This browser agreed to keep your data, even when space runs low.',
        denied: 'This browser may delete your data when space runs low. Installing the app usually fixes this.',
        unsupported: 'This browser cannot promise to keep your data when space runs low.',
        unknown: 'Checking how safely your data is stored…',
      },
      warning: 'If you clear this browser’s data, your leads are deleted too. Keep a backup somewhere safe.',
      savingOff: (browser: string) =>
        `Saving is off: ${browser} is not letting Get Me Hired store data. Your leads and profile last only until you close this tab.`,
    },
    block: {
      title: 'Do-not-contact list',
      body: 'People, addresses and whole domains you never want to see again, for example after someone asks not to be contacted. They are left out of every hunt, and taken off your saved leads.',
      label: 'An address or a domain',
      placeholder: 'name@company.com or company.com',
      add: 'Block',
      empty: 'Nobody is blocked.',
      listLabel: 'Blocked',
      kinds: {
        email: (value: string) => `${value}: this address`,
        domain: (value: string) => `${value}: every lead on this domain, and its subdomains`,
        person: (name: string, at: string) => `${name}, at ${at}`,
      },
      unblock: (value: string) => `Unblock ${value}`,
      invalid: 'That isn’t an email address or a domain.',
      shared: 'Many unrelated people use that domain, so it can’t be blocked as a whole. Block their address instead.',
      already: 'That is already on the list.',
      confirmTitle: (domain: string) => `Block ${domain}?`,
      confirmBody: (count: number) =>
        `${plural(count, 'saved lead is', 'saved leads are')} on this domain. Blocking it removes ${count === 1 ? 'it' : 'them'} from your lists, and this can’t be undone.`,
      confirm: 'Block and remove',
      cancel: 'Cancel',
      done: (value: string, removed: number) =>
        removed > 0 ? `Blocked ${value}. ${plural(removed, 'lead was', 'leads were')} removed.` : `Blocked ${value}.`,
      unblocked: (value: string) => `Unblocked ${value}. Leads already removed don’t come back.`,
    },
    folder: {
      title: 'Linked folder',
      body: 'If you use the Get Me Hired skill in a coding agent, link the folder it writes to, and the app reads your profile, leads and reports from it.',
      linked: (name: string) => `Linked to the folder “${name}”.`,
      note: 'The app reads your folder, and saves to it only when you click Save. Before the first save each day, it keeps a copy of your files in the folder’s .get-me-hired folder, and before any save writes over a file, a copy of that file too. It keeps the last 14 days you saved.',
      personCopies: 'Those copies keep a person you delete here until 14 later days with a save have passed. When you delete a person, the app offers then, and only then, to clear the copies that still hold them.',
      unsupported: 'Your browser can’t link a folder. Chrome and Edge can. Use backup and restore below instead.',
      link: 'Link a folder',
      read: 'Read from folder',
      reading: 'Reading the folder…',
      reconnect: 'Reconnect the folder',
      unlink: 'Unlink',
      unlinked: 'The folder is unlinked. Its files are as they were.',
      save: 'Save to folder',
      saving: 'Saving to the folder…',
      writeDenied: 'The browser didn’t allow saving to this folder, so nothing was saved.',
      nothingToSave: 'Your folder already has everything here. Nothing was changed.',
      nothingWritten: 'Nothing was written to your folder.',
      // A Save that failed before any of the user's files was written. After one, writeProblems says it stopped partway.
      notStarted: 'Nothing was saved to your folder. Try again.',
      cvLeft: (count: number) =>
        `${plural(count, 'CV file or row in your folder was', 'CV files or rows in your folder were')} changed outside this browser, or couldn’t be read, so ${count === 1 ? 'it was' : 'they were'} left as ${count === 1 ? 'it is' : 'they are'}. ${count === 1 ? 'It' : 'They'} may still hold details of a person you deleted here. Read the folder to choose which to keep.`,
      // Said whether the Save wrote files or had none to write.
      mergeNotRead: 'The save to your folder finished, but what it held couldn’t be brought into this browser. Read the folder again.',
      mergeNotSaved: 'Your folder was saved, but what it held couldn’t be brought into this browser: another tab saved at the same moment. Read the folder again.',
      // A file of this browser’s that a Save kept out because the post or brief it goes with was left, where the
      // folder holds no file in its place: nothing there was "changed outside", so it is said apart from cvLeft.
      cvHeldBack: (count: number) =>
        `${plural(count, 'CV file wasn’t', 'CV files weren’t')} saved to your folder: ${count === 1 ? 'it goes' : 'they go'} with a job post or brief there that was left as it is.`,
      // Said after a Save and after a Read: the same sentence.
      cvsToCheck: fromFolder.cvsToCheck,
      cvsNotSaved: (count: number) =>
        `${plural(count, 'CV wasn’t', 'CVs weren’t')} saved to your folder: this browser holds ${count === 1 ? 'it' : 'them'} in a form the app can’t read.`,
      saved: (files: number, backup: { day: string; kind: 'first' | 'written-over' } | null, kept: number, blocked: number, added: number, heldPeople: number) =>
        [
          `Saved ${plural(files, 'file', 'files')} to your folder.`,
          backup?.kind === 'first' ? `A copy of the files from before is in .get-me-hired/backups/${backup.day}.` : '',
          backup?.kind === 'written-over' ? `A copy of each file it wrote over is in .get-me-hired/backups/${backup.day}.` : '',
          kept > 0 ? `${plural(kept, 'row', 'rows')} the app can’t read in full ${kept === 1 ? 'was' : 'were'} kept, with the text of each cell as it was.` : '',
          blocked > 0 ? `${plural(blocked, 'row', 'rows')} on your do-not-contact list ${blocked === 1 ? 'was' : 'were'} taken out.` : '',
          added > 0 ? `${plural(added, 'lead', 'leads')} from the folder ${added === 1 ? 'was' : 'were'} added here.` : '',
          heldPeople > 0
            ? `${plural(heldPeople, 'row', 'rows')} kept as ${heldPeople === 1 ? 'it was' : 'they were'} may still hold people you deleted here. Edit leads.csv in the folder to remove them.`
            : '',
        ]
          .filter(Boolean)
          .join(' '),
      writeProblems: {
        'not-backup': 'A file in this folder isn’t in the skill’s format, so the app won’t write over it. Nothing was saved.',
        newer: 'This folder was written by a newer version of Get Me Hired, so the app won’t write to it. Update the app first.',
        damaged: 'A file in this folder couldn’t be read, so the app won’t write over it. Nothing was saved.',
        'too-big': 'This folder holds too much for the app to check, so nothing was saved.',
        'write-failed': 'Saving stopped partway. No file was left half-written, and the copy in .get-me-hired/backups is safe. Try again.',
        // A folder isn't a ZIP, so these two can't happen. They read like "damaged" if they ever do.
        'not-zip': 'A file in this folder couldn’t be read, so the app won’t write over it. Nothing was saved.',
        unsupported: 'A file in this folder couldn’t be read, so the app won’t write over it. Nothing was saved.',
      },
      failed: 'The folder couldn’t be linked. Try again.',
      notUnlinked: 'The folder couldn’t be unlinked. Try again.',
      // Read, Reconnect, Save or Unlink pressed on a folder that is no longer the linked one.
      linkChanged: 'The linked folder was changed in another tab, so nothing was done here.',
      // The code that reads it didn’t load. A folder whose files can’t be read has its own words (problems).
      notRead: 'The folder couldn’t be read. Try again.',
      confirmTitle: 'Bring in the files from your folder?',
      replaceProfile: 'Replace my profile with the one in the folder',
      replaceBank: 'Replace my fact bank with the one in the folder',
      replaceApplications: 'Where an application in the folder differs from mine, use the folder’s',
      // What a Read says after the files are brought in, where a backup would name itself.
      afterRead: fromFolder,
      keepNote: 'Where you keep yours, the next Save writes yours into the folder, over the copy there.',
      problems: {
        'not-backup': 'This folder has none of the skill’s files (profile.md, leads.csv or get-me-hired.json).',
        newer: 'This folder was written by a newer version of Get Me Hired. Update the app first.',
        damaged: 'A file in this folder couldn’t be read, so nothing was brought in.',
        'too-big': 'A file in this folder is too big, so nothing was brought in.',
        // A folder isn't a ZIP, so these two can't happen. They read like "damaged" if they ever do.
        'not-zip': 'A file in this folder couldn’t be read, so nothing was brought in.',
        unsupported: 'A file in this folder couldn’t be read, so nothing was brought in.',
      },
    },
    backup: {
      title: 'Backup',
      body: 'One ZIP file with your profile, your leads and your hunt reports, in the same files the Get Me Hired skill uses. Your keys are never in it, and neither are sample leads.',
      export: 'Download a backup',
      import: 'Open a backup',
      last: (date: string) => `Last backup: ${date}.`,
      never: 'No backup yet.',
      // Neither names a cause: this browser’s data or the picked file couldn’t be read, or the code didn’t load.
      notMade: 'The backup couldn’t be made. Try again.',
      notOpened: 'The backup couldn’t be opened. Try again.',
      reading: 'Reading the backup…',
      confirmTitle: 'Bring in this backup?',
      contents: (leads: number, reports: number, profile: boolean) =>
        `It holds ${plural(leads, 'lead', 'leads')}, ${plural(reports, 'report', 'reports')}${profile ? ' and a profile' : ''}.`,
      mergeNote:
        'Leads you already have stay as they are: their status, emailed dates and notes are yours. Only new leads, and history this browser lacks, are added.',
      replaceProfile: 'Replace my profile with the one in the backup',
      confirm: 'Bring it in',
      cancel: 'Cancel',
      done: (added: number, here: number, runs: number) =>
        `Added ${plural(added, 'lead', 'leads')} and ${plural(runs, 'report', 'reports')}. ${here > 0 ? `${plural(here, 'lead was', 'leads were')} already here, and yours were kept.` : ''}`.trim(),
      profileDone: { added: 'The profile was added.', replaced: 'Your profile was replaced.', kept: 'Your profile was kept.', none: '' },
      keptAway: (names: readonly string[]) =>
        `${plural(names.length, 'report file was', 'report files were')} left out, because a report with that name was deleted here (${names.join(', ')}). The app matches by file name, so check it isn’t another report. ${names.length === 1 ? 'The file itself is not changed.' : 'The files themselves are not changed.'}`,
      replaceBank: 'Replace my fact bank with the one in the backup',
      replaceApplications: 'Where an application in the backup differs from mine, use the backup’s',
      // The sentences that name the backup, shared with the linked folder’s Read: notSaved, notRead, applicationsDone,
      // bankDone, cvsReplaced, cvsToCheck, cvsNewer and removedLeftOut (broughtInFrom, above).
      ...fromBackup,
      bankRefused: {
        newer: 'Its fact bank is from a newer version of Get Me Hired, so it won’t be brought in. The rest will.',
        damaged: 'Its fact bank is damaged, so it won’t be brought in. The rest will.',
      },
      reviewDone: (count: number) => `${plural(count, 'row needs', 'rows need')} a look: see the notes on those leads.`,
      // CV versions that came in (FR-14.1, FRD D24), from a backup or the folder: the sentence names neither.
      cvsDone: (count: number) => `${plural(count, 'CV was', 'CVs were')} brought in.`,
      // Said at Download when a stored CV can't be written to a file at all (backup.ts, cvFile).
      cvsNotInBackup: (count: number) =>
        `${plural(count, 'CV', 'CVs')} couldn’t be put in the backup: this browser holds ${count === 1 ? 'it' : 'them'} in a form the app can’t read. Everything else is in it.`,
      // Notes that came in for applications already here (FR-19.7), so a file that brought only notes is not "nothing new".
      notesTaken: (count: number) => `Notes came in for ${plural(count, 'application', 'applications')} you already had.`,
      // What the app changed in the user's own judgement while bringing files in (FRD D24): always said.
      judgedChanged: (reset: number, marked: number) =>
        [
          reset > 0
            ? `How well a fact backs a requirement went back to “not decided” in ${plural(reset, 'place', 'places')}: the fact is gone, its words changed, or the files came without a fact bank. Check ${reset === 1 ? 'it' : 'them'} in Applications.`
            : '',
          marked > 0 ? `${plural(marked, 'quote no longer matches its job post and is', 'quotes no longer match their job posts and are')} marked for you to check.` : '',
        ]
          .filter(Boolean)
          .join(' '),
      problems: {
        'not-zip': "This file isn't a Get Me Hired backup: it isn't a ZIP file.",
        'not-backup': "This file isn't a Get Me Hired backup: it has none of the backup's files.",
        newer: 'This backup is from a newer version of Get Me Hired. Update the app first.',
        damaged: 'This backup is damaged, so nothing was brought in.',
        'too-big': 'This file is too big to be a backup, so nothing was brought in.',
        unsupported: 'This ZIP uses a kind of compression the app can’t read. Zip the files again with your computer’s own zip tool.',
      },
      reminder: (days: number) => `It's been ${days} days since your last backup. Download one, so your leads are safe if this browser's data is cleared.`,
      reminderNever: 'You have no backup yet. Download one, so your leads are safe if this browser’s data is cleared.',
      reminderAction: 'Go to backup',
    },
    sample: {
      title: 'Sample data',
      on: 'Sample mode is on. Sample leads are invented and always labelled.',
      off: 'Sample mode is off.',
      turnOn: 'Try with sample data',
      turnOff: 'Remove sample data',
    },
    deleteAll: {
      title: 'Delete everything',
      body: 'This wipes your profile, your keys, and every lead and setting from this browser. It cannot be undone.',
      open: 'Delete everything…',
      confirmTitle: 'Delete everything?',
      confirmBody: 'Your profile, your keys, and every lead and setting in this browser will be wiped. This cannot be undone.',
      typeLabel: 'Type DELETE to confirm',
      word: 'DELETE',
      confirm: 'Delete everything',
      failed: 'Your data could not be deleted, and nothing was changed. Try again.',
      cancel: 'Keep my data',
    },
    browsers: { chrome: 'Chrome', edge: 'Edge', firefox: 'Firefox', safari: 'Safari', other: 'this browser' },
  },

  applications: {
    title: 'Applications',
    intro: 'Every job you apply to, with the post as you pasted it. You move each one along yourself: the app never marks one as sent.',
    newAction: 'New application',
    empty: { title: 'No applications yet', body: 'Paste a job post to start one. It works with no key and no connection.' },
    filterLabel: 'Show',
    all: 'All',
    searchLabel: 'Search by company or role',
    searchPlaceholder: 'Company or role',
    noMatch: 'No application matches.',
    count: (shown: number, total: number) => (shown === total ? plural(total, 'application', 'applications') : `${shown} of ${total} applications`),
    statuses: {
      draft: 'Draft',
      ready: 'Ready',
      applied: 'Applied',
      reply: 'Reply',
      interview: 'Interview',
      offer: 'Offer',
      rejected: 'Rejected',
      'no-reply': 'No reply',
      withdrawn: 'Withdrawn',
      skipped: 'Skipped',
    } satisfies Record<ApplicationStatus, string>,
    moves: {
      draft: 'Back to draft',
      ready: 'Ready: my CV is done',
      applied: 'I sent it',
      reply: 'They replied',
      interview: 'I have an interview',
      offer: 'I got an offer',
      rejected: 'Rejected',
      'no-reply': 'No reply',
      withdrawn: 'I withdrew',
      skipped: 'Skip this job',
    } satisfies Record<ApplicationStatus, string>,
    movesLabel: 'Move it to',
    readyNote: 'Ready is your word that your CV for this job is done. The app has checked nothing yet.',
    started: (date: string) => `Started ${date}`,
    appliedOn: (date: string) => `Sent ${date}`,
    outcome: (outcome: string, date: string) => `${outcome} on ${date}`,
    outcomes: { reply: 'Reply', interview: 'Interview', offer: 'Offer' } as Record<string, string>,
    needsReview: 'Needs a look: this row came from a file and something in it is odd.',
    noReply: {
      title: (count: number) => `${plural(count, 'application has', 'applications have')} had no reply for 21 days or more.`,
      body: 'Mark the ones that are over. You decide: nothing moves on its own.',
      action: 'Mark no reply',
    },
    foundVia: { google: 'Google', wellfound: 'Wellfound', linkedin: 'LinkedIn', 'get-me-hired': 'Get Me Hired', referral: 'A referral', other: 'Somewhere else' } satisfies Record<FoundVia, string>,
    form: {
      title: 'New application',
      body: 'Paste the job post as it is. It is kept word for word, so you can read it later even if the post is taken down. Reading a link directly comes in a later version.',
      company: 'Company',
      role: 'Role',
      link: 'Link to the post',
      linkHelp: 'Optional. A full web address, like https://example.com/jobs/123.',
      foundVia: 'Where you found it',
      text: 'The job post',
      textHelp: 'Paste the whole post. Nothing is sent anywhere.',
      required: 'Fill this in.',
      badLink: 'Use a full web address that starts with https://.',
      start: 'Start application',
      cancel: 'Cancel',
      leave: 'Leave this form? What you typed will be lost.',
      duplicates: {
        title: 'You may have this one already',
        sameLink: (count: number) => `${plural(count, 'application has', 'applications have')} the same link.`,
        sameRole: (count: number) => `${plural(count, 'application is', 'applications are')} for the same company and role.`,
        toCompany: (count: number) => `You have sent ${plural(count, 'application', 'applications')} to this company. A third or later one is worth a second thought.`,
        note: 'This is only a warning. You can still start it.',
      },
    },
    open: {
      back: 'All applications',
      number: (n: number) => `Application ${String(n).padStart(3, '0')}`,
      post: 'The job post',
      source: { paste: 'Pasted', greenhouse: 'From Greenhouse', ashby: 'From Ashby', lever: 'From Lever' } as Record<string, string>,
      received: (when: string) => `Received ${when}`,
      asReceived: 'Kept word for word, as you pasted it.',
      changed: (count: number, date: string) =>
        `Changed ${count === 1 ? 'once' : `${count} times`}, last on ${date}, to delete a person's details. It is no longer exactly as received.`,
      noLink: 'No link',
      noPost: 'The post for this application isn’t stored here.',
      // A read that failed, never one that found nothing (noPost). Shown above the post when one is on screen already.
      notRead: 'The saved post couldn’t be read.',
      tryAgain: 'Try again',
      loading: 'Loading the post…',
    },
    brief: {
      title: 'Brief',
      intro: 'Mark what the post asks for, in its own words. Select words in the post above, or type them, then say what they are. It works with no key and no connection.',
      empty: 'Nothing is marked yet.',
      requirements: 'Requirements',
      knockouts: 'Knockouts: what could rule you out',
      requirementKinds: { must: 'Must have', nice: 'Nice to have', duty: 'Duty' },
      knockoutWord: 'Knockout',
      knockoutKinds: {
        place: 'Place',
        'time-zone': 'Time zone',
        hours: 'Hours',
        'work-permit': 'Work permit',
        years: 'Years asked for',
        language: 'Language',
        'on-site': 'Days on site',
      },
      quote: 'Words from the post',
      quoteHelp: 'The exact words, as the post has them. They are checked against the post.',
      useSelection: 'Use the words I selected',
      selectFirst: 'Select some words in the post above first.',
      quoteFirst: 'Select or type some words from the post first.',
      notInPost: 'These words are not in the post. Copy them exactly as the post has them.',
      kind: 'What it is',
      label: 'Short name',
      labelHelp: 'Optional. If you leave it empty, the words themselves are used.',
      add: 'Mark it',
      remove: (what: string) => `Remove ${what}`,
      needsReview: 'These words are no longer in the post (it was changed to delete a person, or this came from a file). Check them: remove this and mark the words again.',
      stale: 'This application was changed in another tab, so nothing was saved. Your words are still in the box.',
      failed: 'This couldn’t be saved. Try again.',
      leave: 'Leave this application? The words you typed in the brief will be lost.',
    },
    fit: {
      title: 'Fit check',
      intro: 'What in the post could rule you out, beside what your fact bank says. The app only reads what it can check: anything else is “check this”, never “fine”. Your own reading is yours.',
      bank: (value: string) => `Your bank: ${value}`,
      notInBank: 'Not in your fact bank yet. Add it to your bank to see it here.',
      years: (count: number) => `${plural(count, 'year', 'years')} of experience in all`,
      appSays: (reading: string) => `The app: ${reading}`,
      youSay: (reading: string) => `You: ${reading}`,
      yourReading: 'Your reading',
      noReading: 'None yet',
      readings: { fine: 'Fine', check: 'Check this', blocked: 'Likely blocked' },
    },
    evidence: {
      title: 'Evidence',
      intro: 'Link each requirement to facts from your bank that back it, then say how well. Only you set how well: a match by skill is only a suggestion.',
      coverage: (c: { musts: number; backed: number; partly: number; gap: number; undecided: number; toCheck: number }) =>
        [`${c.backed} of ${c.musts} musts backed`, `${c.partly} partly`, `${c.gap} gap`, `${c.undecided} not decided`, ...(c.toCheck > 0 ? [`${c.toCheck} to check`] : [])].join(' · '),
      squaresLabel: 'Each must, in order',
      strengths: { backed: 'Backed', partly: 'Partly', gap: 'Gap', undecided: 'Not decided' },
      setStrength: 'How well your facts back it',
      factCount: (count: number) => (count === 0 ? 'No facts linked' : plural(count, 'fact linked', 'facts linked')),
      findBySkill: 'Find facts by skill',
      noBank: 'Your fact bank has no facts yet. Add them in the Bank first.',
      suggested: (strength: string) => `Suggested: ${strength}`,
      accept: 'Use this',
      linkLabel: 'Link a fact',
      pickFact: 'Pick a fact',
      pickFirst: 'Pick a fact to link first.',
      link: 'Link',
      unlink: (text: string) => `Unlink “${text}”`,
      linkFirst: 'Link a fact first: nothing in your bank backs this yet.',
      gapHasLinks: 'Unlink the facts first: a gap has none.',
      toCheck: (count: number) => `${plural(count, 'requirement is', 'requirements are')} no longer in the post as written, so ${count === 1 ? 'it is' : 'they are'} not linked or counted. Check ${count === 1 ? 'it' : 'them'} in the brief.`,
    },
    skills: {
      title: 'Skills',
      intro: 'The skills from your bank that this post names. Only names your bank knows can be found. Case is ignored, so a short name like Go can match an ordinary word.',
      /** `noProof` counts the skills in both groups that have no fact at all. */
      readout: (c: { marked: number; also: number; noProof: number }) =>
        [`${c.marked} in your requirements`, `${c.also} also matched in the post`, `${c.noProof} listed, no proof`].join(' · '),
      marked: 'In your requirements',
      also: 'Also matched in the post',
      alsoNote: 'Found by name in the post’s text, not in a requirement you marked. Check the post.',
      notChecked: 'Not checked',
      noneOfYours: 'Requirements that name none of your skills',
      noneOfYoursNote: 'Requirements you marked whose words name no skill in your bank. If one is a skill you have, add it in the Bank.',
      kinds: (k: { must: number; nice: number; duty: number }) =>
        [k.must > 0 ? plural(k.must, 'must', 'musts') : '', k.nice > 0 ? `${k.nice} nice to have` : '', k.duty > 0 ? plural(k.duty, 'duty', 'duties') : '']
          .filter(Boolean)
          .join(' · '),
      facts: (count: number) => plural(count, 'fact', 'facts'),
      notForCv: (count: number) => `${plural(count, 'fact', 'facts')}, marked not for CVs`,
      noProof: 'Listed, no proof',
      noSkills: 'Your bank has no skills yet. Add them in the Bank first.',
      nothing: 'This post names none of your bank’s skills.',
      toCheck: (count: number) =>
        `${plural(count, 'requirement is', 'requirements are')} no longer in the post as written, so ${count === 1 ? 'its' : 'their'} skills are not shown. Check ${count === 1 ? 'it' : 'them'} in the brief.`,
    },
    /** The Proposed CV card (FR-14.2 to FR-14.5): read only. A mark named here is the user's mark on a requirement, never the app's on a fact. */
    proposal: {
      title: 'Proposed CV',
      intro:
        'What the app would put on a CV for this job: your own facts, picked first by what you linked in Evidence. No word is changed, and no page is made yet. To keep it, save it under Saved CV below.',
      noFacts: 'Your fact bank has no facts a CV can use yet. Add them in the Bank first.',
      readout: (c: { lines: number; rolesFull: number; roles: number; projects: number; skills: number }) =>
        [plural(c.lines, 'line', 'lines'), `${c.rolesFull} of ${plural(c.roles, 'role', 'roles')} in full`, plural(c.projects, 'project', 'projects'), plural(c.skills, 'skill', 'skills')].join(' · '),
      notMeasured: 'The page length is not measured yet, so this is every line the app would take. Fitting it to one page comes later.',
      master: 'No fact is linked to a requirement yet, so this is your whole bank. Link facts in Evidence to get a CV picked for this job.',
      undecided: (count: number) => `${plural(count, 'line has', 'lines have')} a link you have not judged yet. Say how well in Evidence.`,
      cantShow: (count: number) => `${plural(count, 'line', 'lines')} can’t be shown. Check your facts in the Bank.`,
      headline: 'Headline',
      noHeadline: 'Your bank has no headline yet. Add one in the Bank, under CV parts.',
      summary: 'Summary',
      noSummary: 'Your bank has no summary a CV can use.',
      sections: { experience: 'Experience', projects: 'Projects', skills: 'Skills', education: 'Education', awards: 'Awards' },
      projectsFirst: 'Projects come first: their lines are linked to more musts than your roles’ lines.',
      role: (title: string, employer: string) => `${title}, ${employer}`,
      oneLine: 'One line: no fact picked for this job',
      alwaysShow: 'Always show',
      noLink: 'Linked to no requirement',
      /**
       * A requirement a line is linked to, then the user's mark on that requirement. A label can be the post's own
       * words, so one that already ends its sentence keeps its own mark and gets no second full stop.
       */
      link: (kind: string, label: string, mark: string) => `${kind}: ${label.trim()}${/[.!?…]$/.test(label.trim()) ? '' : '.'} ${mark}.`,
      marks: { backed: 'You marked it backed', partly: 'You marked it partly backed', undecided: 'Not decided yet' },
      inBank: (name: string) => `(${name} in your bank)`,
      noSkills: 'No skill in your bank has a fact a CV can use.',
      leftOut: 'Skills not shown',
      leftOutNote: 'These have no fact a CV can use. Add a fact for one in the Bank and it will show.',
      fixed: (education: number, awards: number) => {
        const parts = [education > 0 ? plural(education, 'education entry', 'education entries') : '', awards > 0 ? plural(awards, 'award', 'awards') : ''].filter(Boolean);
        const one = education + awards === 1;
        return `${listWords(parts)} ${one ? 'prints' : 'print'} as your bank holds ${one ? 'it' : 'them'}.`;
      },
      toCheck: (count: number) =>
        `${plural(count, 'requirement is', 'requirements are')} no longer in the post as written, so ${count === 1 ? 'it picks' : 'they pick'} nothing here. Check ${count === 1 ? 'it' : 'them'} in the brief.`,
    },
    // The Saved CV card of an open application (FR-14.1, FRD D24). Nothing here says a saved CV is sound.
    savedCv: {
      title: 'Saved CV',
      intro: 'The CV you keep for this application. It holds your choices, and reads your facts from your fact bank as it is now.',
      none: 'Nothing is saved for this application yet.',
      save: 'Save this proposed CV',
      saved: 'Saved.',
      savedForNow: 'Kept for this visit. Saving is off, so it is lost when you close this tab.',
      // The date is when the fact bank was read to make the version, which is all the file says.
      made: (date: string) => `Made from your fact bank on ${date}.`,
      same: 'The proposal above makes the same CV as this one.',
      different: 'The proposal above is different from this saved CV.',
      /**
       * Start again from the proposal, and Back to the master CV (FR-14.11, FR-16.3): each saves over the CV after
       * a confirm, with Undo for 10 seconds, so the confirm is not the "can't be undone" one (the owner's choice
       * of 2026-12-05). When saving is off they say what the hand edits say: the app's banner already says it.
       */
      startAgain: 'Start again from the proposal…',
      startAgainTitle: 'Start again from the proposal?',
      startAgainBody: (date: string, changes: string) =>
        `Your saved CV, made on ${date}, is replaced by the proposal as it is now. ${changes} You can undo it for 10 seconds after.`,
      startAgainConfirm: 'Start again',
      startedAgain: 'Started again from the proposal.',
      toMaster: 'Back to the master CV…',
      toMasterTitle: 'Go back to your master CV?',
      toMasterBody: (now: string, changes: string) =>
        `Your master CV holds every fact a CV may use. Now: ${now}. ${changes} You can undo it for 10 seconds after.`,
      toMasterConfirm: 'Go back',
      toMasterDone: 'Back to your master CV.',
      keepMine: 'Keep my CV',
      /**
       * What one of those two changes, named by kind (cvDifferences). Lines are counted both ways, each said only
       * when above zero, and those taken off from sections not on this CV are said apart (the owner's choice of
       * 2026-12-05). Never empty: a confirm is asked only when something differs.
       */
      differences: (d: { headline: boolean; summary: boolean; sections: boolean; skills: boolean; order: boolean; entries: number; linesOff: number; linesOn: number; offCvLines: number }) => {
        const kinds = [
          d.headline ? 'the headline' : '',
          d.summary ? 'the summary' : '',
          d.sections ? 'the sections' : '',
          d.entries > 0 ? plural(d.entries, 'role or project', 'roles or projects') : '',
          d.order ? 'the order' : '',
          d.skills ? 'the skills' : '',
        ].filter(Boolean);
        const offCv = d.offCvLines === 0 ? '' : d.linesOff === 1 ? ' (in a section not on this CV)' : ` (${d.offCvLines} of them in sections not on this CV)`;
        const lines =
          d.linesOff > 0
            ? `${plural(d.linesOff, 'line', 'lines')} taken off${offCv}${d.linesOn > 0 ? `, ${d.linesOn} put on` : ''}.`
            : d.linesOn > 0
              ? `${plural(d.linesOn, 'line', 'lines')} put on.`
              : '';
        return [kinds.length > 0 ? `This changes ${listWords(kinds)}.` : '', lines].filter(Boolean).join(' ');
      },
      problems: (count: number) =>
        `${plural(count, 'thing', 'things')} in this saved CV ${count === 1 ? 'doesn’t' : 'don’t'} fit your fact bank as it is now. Check it before you use it.`,
      cantShow: (count: number) =>
        `${plural(count, 'line', 'lines')} can’t be shown: your fact bank no longer holds ${count === 1 ? 'its fact' : 'their facts'}, or keeps ${count === 1 ? 'it' : 'them'} off CVs.`,
      gone: (count: number) =>
        `${plural(count, 'role or project', 'roles or projects')} can’t be shown: your fact bank no longer holds ${count === 1 ? 'it' : 'them'}.`,
      /**
       * How far a saved CV is from the master CV (FR-14.10). The parts add up to the master's lines; each after the
       * first is said only when above zero. "Reworded or typed" keeps a reword apart from the user's own words.
       */
      changes: (c: { masterLines: number; onPage: number; inOffSections: number; inText: number; leftOut: number; moved: number }) =>
        [
          `${c.onPage} of ${plural(c.masterLines, 'master line', 'master lines')} shown`,
          c.inOffSections > 0 ? `${c.inOffSections} in sections not on this CV` : '',
          c.inText > 0 ? `${c.inText} in reworded or typed lines` : '',
          c.leftOut > 0 ? `${c.leftOut} left out` : '',
          c.moved > 0 ? `${c.moved} moved` : '',
        ]
          .filter(Boolean)
          .join(' · '),
      master: 'Your master CV holds every fact a CV may use.',
      /** A section the saved CV doesn't list that holds something: no page prints it. */
      offCv: (section: string, what: string | null) => `Not on this CV: ${section}${what ? `, ${what}` : ''}.`,
      offCvCounts: {
        experience: (count: number) => plural(count, 'line', 'lines'),
        projects: (count: number) => plural(count, 'line', 'lines'),
        skills: (count: number) => plural(count, 'skill', 'skills'),
        education: (count: number) => plural(count, 'entry', 'entries'),
        awards: (count: number) => plural(count, 'award', 'awards'),
      },
      reworded: 'Reworded. Not checked.',
      own: 'Marked as your own words.',
      beyond: (kinds: readonly string[]) => `This saved CV holds things this app can’t make yet (${listWords(kinds)}), so it can’t be replaced here.`,
      beyondKinds: {
        'line-text': 'a line with its own wording',
        summary: 'a summary with its own text',
        waiver: 'a waiver',
        touch: 'rewording switched on',
        template: 'a template',
        'page-budget': 'a two-page budget',
        'how-i-work': 'a “How I work” section',
        unknown: 'fields this app doesn’t know',
      },
      unreadable: 'This application holds a saved CV this version of the app can’t read. It is kept as it is.',
      stale: 'This application changed in another tab, so nothing was saved. Try once more.',
      changed: 'This application changed while you were deciding, so nothing was saved. Look at it again, then try once more.',
      newer: 'Nothing was saved: your data was saved by a newer version of Get Me Hired. Update the app first.',
      failed: 'That didn’t work, and nothing was saved. Try again.',
      refusedBank: 'Nothing was saved: your fact bank changed just now. Look at the proposal again, then save.',
      refusedFormat: 'Nothing was saved: the app couldn’t make a CV file from this proposal.',
      noHeadline: 'No headline.',
      noSummary: 'No summary.',
      oneLine: 'One line: employer, title and dates',
      projectsFirst: 'Projects come first.',
      noSkills: 'No skills.',
      /** Edit mode (FR-14.11, FR-16.3, FR-16.5, E2b1). Each change is saved at once, with Undo for 10 seconds. */
      edit: {
        open: 'Edit',
        close: 'Done',
        up: 'Move up',
        down: 'Move down',
        hide: 'Hide',
        swap: 'Swap for…',
        swapLabel: 'Swap this line for another fact',
        show: 'Show',
        /**
         * A control's name for screen readers: its visible word first, then what it acts on, cut at 80 characters
         * (the visible words stay whole).
         */
        named: (action: string, what: string) => `${action}: ${cutAt(what, 80)}`,
        /** The Show button's name, with the fact it shows. */
        showNamed: (fact: string) => `Show: ${cutAt(fact, 80)}`,
        oneLine: 'One line only',
        takeOff: 'Take off this CV',
        putOn: 'Put on as one line',
        /** The Put on button's name, with the role it puts on. */
        putOnNamed: (role: string) => `Put on as one line: ${cutAt(role, 80)}`,
        /** Rows of lines that can't be shown under one role or project, told apart by place in their names. */
        heldBackAt: (at: number, of: number) => `a line that can’t be shown, ${at} of ${of}`,
        /** The Sections block (E2b2). */
        sections: 'Sections',
        howIWork: 'How I work',
        howIWorkKept: 'Kept as it is. This app doesn’t show it yet.',
        /** A listed section that prints nothing, by its cause: education or awards the bank holds none of, or experience or projects with nothing on this CV to show. */
        printsNothingBank: 'Prints nothing now: your fact bank has none.',
        printsNothingCv: 'Prints nothing now: nothing on this CV to show.',
        /** While a section isn't on the CV and holds something, it comes back only by its own Show. */
        showFirst: (section: string) => `Show ${section} first to add to it.`,
        headlineLabel: 'Headline',
        noHeadline: 'No headline',
        headlineGone: (headline: string) => `${cutAt(headline, 80)} (no longer in your fact bank)`,
        summaryLabel: 'Summary',
        noSummary: 'No summary',
        /** The summary the CV holds, when the bank can't put it on a CV now: its words when the bank still holds it. */
        summaryNotUsable: (text: string | null) => (text === null ? 'A summary your fact bank no longer holds' : `${cutAt(text, 80)} (can’t be used on a CV now)`),
        showAs: 'Show as',
        skillsOff: 'Skills not on this CV',
        add: 'Add',
        notOnCv: 'Not on this CV',
        rolesOff: 'Roles not on this CV',
        projectsOff: 'Projects not on this CV',
        gone: 'No longer in your fact bank',
        heldBack: 'A line that can’t be shown',
        held: (count: number) => `Holds ${plural(count, 'line', 'lines')} that aren’t shown.`,
        /** Why a part can't be taken off or changed here, by kind: a reword is never called the user's own words. */
        kept: {
          typed: 'Your own words: kept as they are.',
          reworded: 'Reworded: kept as it is.',
          unknown: 'Holds data this app doesn’t know: kept as it is.',
          /** A summary with text beside a bank id: never said to be the user's. */
          text: 'This summary holds its own text: kept as it is.',
        },
        done: {
          hideLine: 'Line hidden.',
          moveLine: 'Line moved.',
          swapLine: 'Line swapped.',
          showFact: 'Fact shown.',
          oneLineOnly: 'Role shown as one line.',
          takeOff: 'Taken off this CV.',
          putOn: 'Put on as one line.',
          moveProject: 'Project moved.',
          setHeadline: 'Headline changed.',
          setSummary: 'Summary changed.',
          moveSection: 'Section moved.',
          showSkill: 'Skill added.',
          hideSkill: 'Skill hidden.',
          moveSkill: 'Skill moved.',
        },
        sectionHidden: (section: string) => `${section} hidden. What it holds is kept, under “Not on this CV”.`,
        sectionBack: (section: string) => `${section} is on this CV again.`,
        skillSpelled: (name: string) => `Skill shown as ${name}.`,
        undo: 'Undo',
        dismiss: 'Dismiss',
        undone: 'Undone.',
        undoChanged: 'This CV changed since, so it wasn’t undone.',
        refused: {
          ownWords: 'Nothing was saved: that line now holds its own wording, which is kept as it is.',
          ownWordsSummary: 'Nothing was saved: that summary now holds its own text, which is kept as it is.',
          notAName: 'Nothing was saved: your fact bank no longer holds that name for this skill.',
          unknownFields: 'Nothing was saved: that part now holds data this app doesn’t know, which is kept as it is.',
          addsProblem: 'Nothing was saved: that would leave something on this CV that doesn’t fit your fact bank.',
          notInBank: 'Nothing was saved: your fact bank no longer holds that.',
          notForCv: 'Nothing was saved: your fact bank keeps that fact off CVs.',
          onCv: 'That is on this CV already.',
          otherEntry: 'Nothing was saved: that fact belongs to another role or project.',
          notUsable: 'Nothing was saved: your fact bank can’t put that summary on a CV.',
          empty: 'Nothing was saved: that section has nothing to show.',
          format: 'Nothing was saved: the app couldn’t make a CV file from this change.',
        },
      },
    },
    created: (company: string) => `Started an application for ${company}.`,
    fromLead: {
      eyebrow: 'Leads with no application yet',
      intro: 'Start an application from a lead you found. The lead itself is not changed.',
      start: 'Start an application',
      startFor: (company: string) => `Start an application for ${company}`,
      found: (date: string) => `Found ${date}`,
      showAll: (count: number) => `Show all ${count}`,
      from: (company: string) => `Started from your lead ${company}. The lead is not changed. A lead holds no job post, so paste the post below.`,
      tied: 'This application will be tied to that lead. If you later delete a person from the lead, their name is taken out of this post too, unless it is the company’s name.',
      untiedCompany:
        'You changed the company, so this application will not be tied to the lead. If you later delete a person from the lead, their name will stay in this post.',
      untiedNoLink:
        'This lead has no link the app can tie an application to. If you later delete a person from the lead, their name will stay in this post.',
      gone: 'This lead is no longer here, so the application will not be tied to it.',
      createdUntied: (company: string) => `Started an application for ${company}. It is not tied to the lead.`,
      createdGone: (company: string) => `Started an application for ${company}. The lead was no longer here, so it is not tied to it.`,
    },
    moved: (status: string) => `Moved to ${status}.`,
    notes: {
      title: 'Your notes',
      help: 'Only for you. They’re never sent to your AI provider.',
      left: (count: number) => `${count} characters left.`,
      save: 'Save notes',
      saved: 'Notes saved.',
      closed: 'Notes are off for this application. Its folder name in the file is not one the app made, or another application has the same one.',
    },
    nextAction: {
      title: 'Next action',
      intro: 'A day to come back to this application: to follow up, or to get ready for a call. Only you set it. Moving the application never changes it.',
      none: 'No date is set.',
      ahead: (date: string) => `Your next action is on ${date}.`,
      today: 'Your next action is due today.',
      past: (date: string) => `Your next action was due on ${date}.`,
      odd: (value: string) =>
        `The file this came from has “${value.length > 80 ? `${value.slice(0, 80)}…` : value}” here, which is not a date. Save a date or clear it.`,
      dateLabel: 'Date, today or later',
      save: 'Save date',
      clear: 'Clear date',
      saved: (date: string) => `Your next action is set for ${date}.`,
      cleared: 'The next-action date was cleared.',
      card: {
        ahead: (date: string) => `Next action ${date}`,
        today: 'Next action due today',
        past: (date: string) => `Next action was due ${date}`,
      },
    },
    gone: 'This application is no longer here.',
    notSaved: 'Nothing was saved: another tab saved changes at the same moment, or this browser couldn’t save. Try again.',
    // Removing an application (FR-19.8). The confirm's sentences say what goes, what stays, and whether a file can bring it back.
    remove: {
      title: 'Remove this application',
      help: 'Removing deletes it from this browser for good. To keep it and stop working on it, move it to Skipped or Withdrawn instead.',
      action: 'Remove',
      confirmTitle: (company: string, role: string) => `Remove ${company}, ${role}?`,
      confirm: 'Remove',
      listed: (folder: string) =>
        `This deletes the application, its saved job post, its brief, any CV you saved for it and any notes you wrote on it from this browser. It can’t be undone. The app keeps its name, ${folder}, on a list of removed applications, so a backup that still holds it won’t bring it back unless you allow it again.`,
      listedLinked: (folder: string, notes: boolean) =>
        `This deletes the application, its saved job post, its brief, any CV you saved for it and any notes you wrote on it from this browser. It can’t be undone. The files in your linked folder are not changed: its row in applications.csv and the files in applications/${folder} stay there. The app keeps the name on a list of removed applications, so it won’t read them back in unless you allow it again. If you delete a person later, the app can’t take them out of those files: it can only name the files that still hold them.${notes ? ' Your notes on it leave get-me-hired.json at the next Save.' : ''}`,
      unlisted:
        'This deletes the row from this browser. It can’t be undone here. Its folder name is not one the app made, so the app can’t put it on the list of removed applications: a backup or a linked folder that still holds the row will bring it back.',
      shared: (notes: boolean) =>
        `This deletes only this row from this browser${notes ? ', with your notes on it' : ''}. It can’t be undone here. Another application here has the same folder name, so the saved job post, the brief and any saved CV stay with that one, and the app can’t put the name on the list of removed applications: a backup or a linked folder that still holds this row may bring it back.`,
      done: (company: string, role: string) => `Removed ${company}, ${role}.`,
      doneListed: (company: string, role: string) => `Removed ${company}, ${role}. Its name is under Removed below, where you can allow it again.`,
      changed: 'This application changed while you were deciding, so nothing was removed. Look at it again, then try once more.',
      notSaved: 'Nothing was removed: another tab saved changes at the same moment, or this browser couldn’t save. Try again.',
    },
    // The list of removed applications, by folder name, with the way back (FR-19.8).
    removed: {
      title: (count: number) => `Removed: ${count}`,
      // Both name the linked folder only while one is linked, as the confirm does.
      body: (linked: boolean) =>
        `You removed these applications. ${linked ? 'A backup or your linked folder won’t bring them back.' : 'A backup won’t bring them back.'} Allow one again and it comes back the next time you bring in a file that still holds it. Nothing comes back on its own.`,
      allow: 'Allow again',
      allowLabel: (name: string) => `Allow ${name} again`,
      allowed: (name: string, linked: boolean) =>
        linked
          ? `${name} is allowed again. It comes back when you bring in a backup, or read or save to your linked folder, if the file still holds it.`
          : `${name} is allowed again. It comes back when you bring in a backup that still holds it.`,
      notSaved: 'Nothing was changed: another tab saved changes at the same moment, or this browser couldn’t save. Try again.',
    },
    // The board view (FR-19.3): open applications by status, moved by §8.4's rules only, each move undone for 10 seconds.
    board: {
      viewLabel: 'Show as',
      views: { list: 'List', board: 'Board' },
      intro: 'Open applications by status. Move one with its “Move to” menu, or drag it to a column it can move to.',
      // Under 768px nothing can be dragged, so the line doesn't offer it.
      introMenuOnly: 'Open applications by status. Move one with its “Move to” menu.',
      count: (count: number) => plural(count, 'application', 'applications'),
      emptyColumn: 'Nothing here.',
      moveTo: 'Move to',
      moveToFor: (name: string) => `Move ${name} to`,
      moved: (name: string, status: string) => `${name} moved to ${status}.`,
      leftBoard: 'It is closed now, so it left the board. It is in the list.',
      undo: 'Undo',
      dismiss: 'Dismiss',
      undone: (name: string, status: string) => `${name} is back in ${status}.`,
      cantUndo: (name: string) => `Can’t undo: ${name} changed since.`,
      offBoard: (closed: number, unknown: number) =>
        [
          closed > 0 ? `${plural(closed, 'closed application is', 'closed applications are')} not on the board.` : '',
          unknown > 0 ? `${plural(unknown, 'application has', 'applications have')} a status the app doesn’t know, so ${unknown === 1 ? 'it has' : 'they have'} no column.` : '',
          closed + unknown === 1 ? 'It is in the list.' : 'They are in the list.',
        ]
          .filter(Boolean)
          .join(' '),
      shared: 'Another application has the same folder name, so this one can’t be opened or moved from the board.',
    },
  },
  bank: {
    title: 'Fact bank',
    intro: 'Every true thing a CV may say about you. Each line on a CV needs a fact here behind it, and nothing gets in without your say.',
    readout: (counts: { roles: number; projects: number; facts: number; skills: number; noProof: number }) =>
      [
        plural(counts.roles, 'role', 'roles'),
        plural(counts.projects, 'project', 'projects'),
        plural(counts.facts, 'fact', 'facts'),
        plural(counts.skills, 'skill', 'skills'),
        `${counts.noProof} no proof link`,
      ].join(' · '),
    tabsLabel: 'Parts of the bank',
    leaveTab: 'Leave this tab? What you typed here will be lost.',
    tabs: { entries: 'Entries', person: 'Person', skills: 'Skills', parts: 'CV parts', import: 'Import' },
    empty: {
      title: 'Your bank is empty',
      body: 'Bring in your CV or the write-ups you keep about your work. Each list item in them becomes a fact you keep, edit or drop. Or add a role or a project by hand.',
      action: 'Import a CV or write-ups',
    },
    entries: {
      listLabel: 'Roles and projects',
      role: 'Role',
      project: 'Project',
      facts: (count: number) => plural(count, 'fact', 'facts'),
      noFacts: 'No facts here yet.',
      dates: (start: string, end: string) => `${start} to ${end === 'present' ? 'now' : end}`,
      kinds: { employee: 'Employee', contract: 'Contract', client: 'Client work', own: 'Own work' } satisfies Record<RoleKind, string>,
      fields: { dates: 'Dates', kind: 'Kind of work', stack: 'Stack', link: 'Link', date: 'Date', tagline: 'Tagline' },
      none: 'None',
      sources: { portfolio: 'Write-up', cv: 'CV', profile: 'Profile', self: 'Typed by you' } satisfies Record<FactSource, string>,
      noProof: 'No proof link',
      proof: 'Proof',
      notForCv: 'Not for CVs',
      alwaysShow: 'Always shown',
    },
    skills: {
      intro: 'The skills your facts show. A skill can have other names it is known by, like React.js for React, so a job post that uses either one finds it.',
      addTitle: 'Add a skill',
      none: 'Your bank has no skills yet.',
      added: (name: string) => `${name} was added.`,
      facts: (count: number) => plural(count, 'fact', 'facts'),
      noProof: 'Listed, no proof',
      rename: 'Rename',
      newName: 'New name',
      renameHelp: 'The old name stays as another name for this skill, so job posts that use it still find it. You can remove it below.',
      aliases: 'Other names',
      noAliases: 'No other names yet.',
      newAlias: 'Another name',
      aliasHelp: 'A name a job post might use for the same skill, like React.js.',
      addAlias: 'Add name',
      removeAlias: (name: string) => `Remove the name ${name}`,
      removeConfirm: (name: string, facts: number, apps: number) =>
        [
          `Delete the skill ${name}?`,
          facts > 0 ? `It’s on ${plural(facts, 'fact', 'facts')}: ${facts === 1 ? 'it stays' : 'they stay'}, without the tag.` : '',
          apps > 0 ? `${plural(apps, 'application names', 'applications name')} it in a requirement: ${apps === 1 ? 'it' : 'they'} will stop suggesting facts for it.` : '',
          'How well a fact backs a requirement doesn’t change.',
        ]
          .filter(Boolean)
          .join(' '),
      movedTo: (name: string, group: string) => `${name} is now under ${group}.`,
      removed: (name: string, facts: number) => `${name} was deleted${facts > 0 ? `, and taken off ${plural(facts, 'fact', 'facts')}` : ''}.`,
      requirementsChanged: (apps: number) =>
        `The skills of a requirement changed in ${plural(apps, 'application', 'applications')}, so the facts it suggests may differ. How well a fact backs a requirement didn’t change.`,
    },
    merge: {
      mergeInto: 'Merge into…',
      merge: 'Merge',
      split: 'Split…',
      target: 'Merge into',
      noTarget: 'There is no other entry of this kind to merge into.',
      confirm: (source: string, target: string, where: string, facts: number, lost: readonly string[], apps: number) =>
        [
          `Merge ${source} into ${target}?`,
          facts > 0 ? `Its ${plural(facts, 'fact moves', 'facts move')} there, and will show under ${where}.` : 'It has no facts.',
          lost.length > 0 ? `These go with it: ${lost.join('; ')}.` : '',
          apps > 0 ? `${plural(apps, 'application links', 'applications link')} ${facts === 1 ? 'this fact' : 'these facts'}: ${apps === 1 ? 'it stays' : 'they stay'} linked.` : '',
          'This can’t be undone.',
        ]
          .filter(Boolean)
          .join(' '),
      merged: (count: number, target: string) => `${plural(count, 'fact', 'facts')} moved to ${target}.`,
      splitTitle: (source: string) => `Split facts off ${source}`,
      splitPick: 'Facts to move',
      splitPickHelp: 'They move to the new entry below, in their order. The rest stay.',
      splitDone: (count: number) => `${plural(count, 'fact', 'facts')} moved to the new entry.`,
    },
    parts: {
      intro: 'The parts a CV opens and ends with: the headlines and summaries you write, your education and your awards. A CV uses them only as you wrote them. Last is your voice: how your CV should sound.',
      headlines: 'Headlines',
      headlinesHelp: 'The only titles a CV may put under your name, like Frontend engineer.',
      noHeadlines: 'No headlines yet.',
      headline: 'Headline',
      addHeadline: 'Add a headline',
      editHeadline: 'Edit this headline',
      summaries: 'Summaries',
      summariesHelp: 'A few sentences about you, in your words. Link the facts behind each one: every number it holds must be in a linked fact.',
      noSummaries: 'No summaries yet.',
      summary: 'Summary',
      addSummary: 'Add a summary',
      editSummary: 'Edit this summary',
      factsBehind: 'Facts behind it',
      factsBehindHelp: 'Facts marked not for CVs aren’t offered.',
      noFactsToLink: 'Your bank has no facts a CV may show yet. Add them on the Entries tab.',
      linked: (count: number) => (count === 0 ? 'No facts behind it' : `${plural(count, 'fact', 'facts')} behind it`),
      unlinkOnSave: (count: number) => `${plural(count, 'linked fact is', 'linked facts are')} now marked not for CVs, so saving unlinks ${count === 1 ? 'it' : 'them'}.`,
      checkFirst: 'Check first',
      notUsed: 'Not used on a CV until this is put right:',
      noFacts: 'No fact is linked to it.',
      notForCv: (count: number) => `${plural(count, 'linked fact is', 'linked facts are')} marked not for CVs, so ${count === 1 ? 'it backs' : 'they back'} nothing.`,
      unbacked: (number: string) => `Link a fact that holds ${number}, or take it out.`,
      education: 'Education',
      noEducation: 'No education yet.',
      school: 'School',
      degree: 'Degree',
      degreeHelp: 'Optional, like BSc.',
      field: 'Field',
      fieldHelp: 'Optional, like Computer science.',
      start: 'Start',
      startHelp: 'Optional. A year or a month, like 2019 or 2019-09.',
      end: 'End',
      endHelp: 'Optional. A year or a month, or present.',
      addEducation: 'Add education',
      editEducation: 'Edit this education',
      educationName: (row: { school: string; degree: string; field: string }) => [row.degree, row.field].filter(Boolean).join(', ') || row.school,
      dates: (start: string, end: string) => [start, end === 'present' ? 'now' : end].filter(Boolean).join(' to '),
      awards: 'Awards',
      noAwards: 'No awards yet.',
      award: 'Award',
      year: 'Year',
      yearHelp: 'Optional. Four digits, like 2024.',
      addAward: 'Add an award',
      editAward: 'Edit this award',
      editLabel: (what: string) => `Edit ${what}`,
      removeLabel: (what: string) => `Delete ${what}`,
      moveUp: (what: string) => `Move ${what} up`,
      moveDown: (what: string) => `Move ${what} down`,
      removeConfirm: (what: string) => `Delete ${what}? This can’t be undone.`,
      thisSummary: 'this summary',
      added: { headlines: 'The headline was added.', summaries: 'The summary was added.', education: 'The education was added.', awards: 'The award was added.', samples: 'The sample line was added.' },
      saved: { headlines: 'The headline was saved.', summaries: 'The summary was saved.', education: 'The education was saved.', awards: 'The award was saved.', samples: 'The sample line was saved.' },
      removed: { headlines: 'The headline was deleted.', summaries: 'The summary was deleted.', education: 'The education was deleted.', awards: 'The award was deleted.', samples: 'The sample line was deleted.' },
      /** The voice (FR-10.7, FRD D29): kept in the fact bank, used by nothing until the voice check (FR-17.6). */
      voice: {
        title: 'Voice',
        help: 'How your CV should sound. It’s kept in your fact bank. The app will use it to check a CV’s lines once the CV page is built.',
        avoid: 'Words to avoid',
        avoidHelp: 'Words you never want on your CV, such as “spearheaded” or “passionate”.',
        noAvoid: 'No words yet.',
        avoidField: 'Word or phrase',
        avoidFieldHelp: 'One at a time, 60 characters at most.',
        addAvoid: 'Add',
        emptyWord: '(empty)',
        removeAvoid: (word: string) => (word.trim() ? `Remove the word “${cutAt(word.trim(), 80)}”` : 'Remove the empty word'),
        avoidAdded: (word: string) => `“${word}” was added to your list.`,
        avoidRemoved: (word: string) => (word.trim() ? `“${word.trim()}” was removed from your list.` : 'The empty word was removed from your list.'),
        limit: 'Character limit',
        limitHelp: 'The longest a CV line should be.',
        limitIs: (chars: number, isDefault: boolean) => (isDefault ? `${chars} characters, the default` : `${chars} characters`),
        limitUnusable: (held: number) => `Your fact bank holds ${held} here, which the app can’t use, so it uses 200.`,
        changeLimit: 'Change the limit',
        editLimit: 'Change the character limit',
        limitField: 'Most characters in a line',
        limitFieldHelp: 'A whole number from 40 to 600. Leave it empty to use 200.',
        limitZero: 'Leave it empty to use the default, 200.',
        limitNotDigits: 'Use digits only, like 150.',
        limitSaved: 'The character limit was saved.',
        samples: 'Sample lines',
        samplesHelp: 'Up to 3 lines you like, in your own words. They show the style to keep.',
        noSamples: 'No sample lines yet.',
        sample: 'Sample line',
        addSample: 'Add a sample line',
        editSample: 'Edit this sample line',
        samplesFull: (count: number) => (count === 3 ? 'You have 3 sample lines, the most you can add.' : `You have ${count} sample lines. You can add one when you have fewer than 3.`),
        editSampleLabel: (text: string) => `Edit the sample line “${cutAt(text, 80)}”`,
        removeSampleLabel: (text: string) => `Delete the sample line “${cutAt(text, 80)}”`,
        theSample: (text: string) => `the sample line “${cutAt(text, 80)}”`,
      },
    },
    edit: {
      addRole: 'Add a role',
      addProject: 'Add a project',
      editRole: 'Edit this role',
      editProject: 'Edit this project',
      addFact: 'Add a fact',
      editFact: 'Edit this fact',
      edit: 'Edit',
      remove: 'Delete',
      removeFactLabel: 'Delete this fact',
      factRemoved: 'The fact was deleted.',
      entryRemoved: (name: string) => `${name} was deleted.`,
      up: 'Move up',
      down: 'Move down',
      save: 'Save',
      cancel: 'Cancel',
      leave: 'Leave without saving? What you typed here will be lost.',
      entryGone: 'The role or project this form was opened on is no longer in your bank: another tab changed it. Saving won’t change anything else.',
      notSaved: 'Nothing was saved: another tab saved changes at the same moment, or this browser couldn’t save. Try again.',
      roleTwice: 'Your bank already has a role with this employer and title. That is fine for two stints, but check it isn’t the same one.',
      factText: 'The fact',
      factHelp: 'One true thing, in one sentence. Numbers are read from your words.',
      numbersRule: (from: FileSource) => `You can reword this. Changing a number makes this fact yours, not ${fileOwner[from]}.`,
      becomesYours: (from: FileSource) => `A number changed, so this fact will be yours once saved, not ${fileOwner[from]}.`,
      proof: 'Proof link',
      proofHelp: 'Optional. A public page that shows this is true, like https://example.com/project.',
      skills: 'Skills it shows',
      noSkills: 'Your bank has no skills yet. Add one below.',
      newSkill: 'New skill',
      group: 'Group',
      groups: { language: 'Language', framework: 'Framework', tool: 'Tool', platform: 'Platform', practice: 'Practice' },
      addSkill: 'Add skill',
      removeEntry: (name: string, facts: number, emptied: number, apps: number) =>
        [
          `Delete ${name} and its ${plural(facts, 'fact', 'facts')}?`,
          emptied > 0 ? `${plural(emptied, 'summary is', 'summaries are')} left with no facts behind ${emptied === 1 ? 'it' : 'them'}, so ${emptied === 1 ? 'it' : 'they'} won’t be used on a CV.` : '',
          apps > 0 ? `${plural(apps, 'application links', 'applications link')} these facts: ${apps === 1 ? 'its' : 'their'} requirements will show as not decided.` : '',
          'This can’t be undone.',
        ]
          .filter(Boolean)
          .join(' '),
      removeFact: (emptied: number, apps: number) =>
        [
          'Delete this fact?',
          emptied > 0 ? `${plural(emptied, 'summary is', 'summaries are')} left with no facts behind ${emptied === 1 ? 'it' : 'them'}, so ${emptied === 1 ? 'it' : 'they'} won’t be used on a CV.` : '',
          apps > 0 ? `${plural(apps, 'application links', 'applications link')} it: ${apps === 1 ? 'its' : 'their'} requirement will show as not decided.` : '',
          'This can’t be undone.',
        ]
          .filter(Boolean)
          .join(' '),
      person: {
        title: 'About you',
        intro: 'What a CV says about you, and what the fit check compares a job with. Only what you type here is used.',
        name: 'Name',
        email: 'Email',
        phone: 'Phone',
        place: 'Where you live',
        placeHelp: 'A city and country, like Lisbon, Portugal.',
        timeZone: 'Time zone',
        overlap: 'Hours you can overlap',
        overlapHelp: 'Like 4 hours with US East.',
        workStatus: 'Work status',
        workStatusHelp: 'Like EU citizen, or Needs a visa for the US.',
        years: 'Years of experience in all',
        yearsHelp: 'A whole number. Leave 0 if you’d rather not say.',
        links: 'Links',
        linksHelp: 'The web address is what a CV carries. The shown text is what it prints.',
        linkLabel: 'Label',
        linkUrl: 'Web address',
        linkShow: 'Shown as',
        addLink: 'Add a link',
        removeLink: 'Remove this link',
        saved: 'Saved.',
      },
    },
    import: {
      title: 'Import from write-ups',
      body: 'Pick the Markdown files (.md) you keep about your work. They are read in this browser and sent nowhere. Nothing is saved until you add an entry.',
      choose: 'Choose write-ups',
      chooseOthers: 'Choose other write-ups',
      reading: 'Reading the files…',
      read: (files: number, entries: number) => `Read ${plural(files, 'file', 'files')}, with ${plural(entries, 'suggested entry', 'suggested entries')} to decide.`,
      skipped: (file: SkippedFile) =>
        ({
          'not-markdown': `${file.name} was skipped: it isn’t a Markdown (.md) file.`,
          'too-big': `${file.name} was skipped: it is too big to be a write-up.`,
          unreadable: `${file.name} was skipped: it couldn’t be read.`,
        })[file.reason],
      overLimit: (count: number) => `${plural(count, 'more file was', 'more files were')} not read. Pick at most 200 at a time.`,
      allDone: 'Every suggestion has been added or skipped.',
      cvTitle: 'Import from a CV',
      cvBody:
        'Pick your CV as a Word file (.docx), a web page (.html) or plain text (.txt). It is read in this browser and sent nowhere. Each job with its dates becomes a suggestion, with the list items under it as facts. Skills under a Skills heading and the web addresses it holds are suggested too. Nothing is saved until you add one.',
      cvChoose: 'Choose a CV',
      cvReading: 'Reading the CV…',
      cvSkipped: (name: string, reason: CvSkip) =>
        ({
          pdf: `${name} was skipped: the app can’t read a PDF yet. Save it as a Word file and pick that.`,
          'too-big': `${name} was skipped: it is too big to be a CV.`,
          'not-cv': `${name} was skipped: it isn’t a Word, web page or text file.`,
          unreadable: `${name} was skipped: it couldn’t be read.`,
          nothing: `No job with dates, skill or web address was found in ${name}. A job needs its title, employer and dates on one line, or on lines next to each other. Skills need a Skills heading.`,
        })[reason],
      cvAllHeld: (name: string) => `Every skill and web address in ${name} is already in your bank.`,
      cvSkills: {
        title: (file: string) => `Skills in ${file}`,
        body: 'These are listed in your CV. A skill added here has no facts yet, so it shows as Listed, no proof.',
        skillLabel: (name: string) => `What to do with ${name}`,
        groupLabel: (name: string) => `Group for ${name}`,
        pickGroup: 'Pick a group',
        held: 'Already in your bank',
        decisions: { keep: 'Keep', drop: 'Drop' },
        left: (count: number) => `${plural(count, 'skill is', 'skills are')} not decided yet.`,
        noGroup: (count: number) => `${plural(count, 'kept skill needs', 'kept skills need')} a group.`,
        noneKept: 'Keep at least one skill to add, or skip these skills.',
        add: (count: number) => `Add ${plural(count, 'skill', 'skills')}`,
        skip: 'Skip these skills',
        added: (count: number) => `Added ${plural(count, 'skill', 'skills')}.`,
        skipped: (file: string) => `Skipped the skills from ${file}. Nothing from them was saved.`,
      },
      cvLinks: {
        title: (file: string) => `Links in ${file}`,
        body: 'The web addresses your CV holds. Keep only your own: a company’s site is listed too.',
        linkLabel: (show: string) => `What to do with ${show}`,
        label: 'Label',
        show: 'Shown as',
        held: 'Already in your bank',
        decisions: { keep: 'Keep', drop: 'Drop' },
        left: (count: number) => `${plural(count, 'link is', 'links are')} not decided yet.`,
        noneKept: 'Keep at least one link to add, or skip these links.',
        add: (count: number) => `Add ${plural(count, 'link', 'links')}`,
        skip: 'Skip these links',
        added: (count: number) => `Added ${plural(count, 'link', 'links')} to your details.`,
        skipped: (file: string) => `Skipped the links from ${file}. Nothing from them was saved.`,
      },
      remarked: 'Some of these are in your bank now, so they moved under Already in your bank. Check the rest and add again.',
      heldNow: 'Your bank holds all of these now, so there is nothing left to add.',
      profile: {
        title: 'Use your profile',
        body: 'Your saved profile’s skills, proof links, place and time zone are suggested for your bank. Nothing is sent, and nothing is saved until you add it.',
        read: 'Read my profile',
        readDone: 'Read your saved profile.',
        waiting: 'Your profile wasn’t read again: its suggestions are still waiting below. Add or skip them, then read it again to take in a changed profile.',
        allHeld: 'Every skill, link and detail in your profile is already in your bank.',
        tooLongSkills: (count: number) =>
          count === 1 ? '1 skill in your profile is too long to be a skill name, so it was left out.' : `${count} skills in your profile are too long to be skill names, so they were left out.`,
        tooLongLinks: (count: number) =>
          count === 1 ? '1 proof link in your profile is too long to keep as a link, so it was left out.' : `${count} proof links in your profile are too long to keep as links, so they were left out.`,
        tooLongDetail: (field: 'place' | 'timeZone') =>
          `Your profile’s ${field === 'place' ? 'place' : 'time zone'} is too long to keep in your bank, so it was left out.`,
        skillsTitle: 'Skills in your profile',
        skillsBody: 'These are the skills you typed in your profile. A skill added here has no facts yet, so it shows as Listed, no proof.',
        linksTitle: 'Links in your profile',
        linksBody: 'The proof links in your profile.',
        skillsSkipped: 'Skipped the skills from your profile. Nothing from them was saved.',
        linksSkipped: 'Skipped the links from your profile. Nothing from them was saved.',
        details: {
          title: 'Details from your profile',
          body: 'Where your profile and your bank differ, pick which to keep. Nothing is picked for you.',
          fields: { place: 'Place', timeZone: 'Time zone' },
          profile: 'Your profile',
          bank: 'Your bank',
          notSet: 'Not set',
          choiceLabel: (field: string) => `What to do with the ${field.toLowerCase()}`,
          add: { use: 'Add it', keep: 'Leave it' },
          replace: { use: 'Use your profile’s', keep: 'Keep your bank’s' },
          left: (count: number) => `${plural(count, 'detail is', 'details are')} not decided yet.`,
          noneKept: 'Pick Add it or Use your profile’s for at least one, or skip these details.',
          save: 'Save details',
          skip: 'Skip these details',
          saved: (count: number) => `Saved ${plural(count, 'detail', 'details')} to your bank.`,
          skipped: 'Skipped the details from your profile. Nothing from them was saved.',
          held: 'Your bank holds these details now, so there is nothing left to pick.',
        },
      },
      cvWaiting: (name: string) => `${name} wasn’t read again: its suggestions are still waiting below, made from the copy you picked first. Add or skip them, then pick the file again to read a changed copy.`,
      cvNoFacts: 'The CV has no list items under this job, so it suggests no facts. You can still add the job.',
      skipRole: 'Skip this job',
      skippedRole: (title: string) => `Skipped ${title}. Nothing from it was saved.`,
      alreadyHere: 'Your bank already has this fact here.',
      target: 'Where it goes',
      targetKinds: { project: 'A new project', role: 'A new role', existing: 'Something in your bank' },
      fields: {
        name: 'Project name',
        link: 'Link',
        linkHelp: 'Optional. A full web address, like https://example.com.',
        date: 'Date',
        dateHelp: 'Optional. As the file gives it.',
        stack: 'Stack',
        stackHelp: 'The tools it was built with. Type one and press Enter.',
        employer: 'Employer',
        title: 'Job title',
        start: 'Start month',
        end: 'End month',
        monthHelp: 'Year and month, like 2024-09.',
        present: 'I still do this',
        roleKind: 'Kind of work',
        existing: 'Add to',
        existingPick: 'Pick one',
      },
      problems: {
        empty: 'Fill this in.',
        'not-a-link': 'Use a full web address that starts with https://.',
        'not-a-month': 'Write it as year and month, like 2024-09.',
        'end-before-start': 'The end is before the start.',
        gone: 'This is no longer in your bank. Pick another.',
      } satisfies Record<TargetProblem, string>,
      facts: 'Suggested facts',
      noFacts: 'This file has no list items, so it suggests no facts. You can still add it as an entry.',
      factLabel: (index: number) => `Fact ${index}`,
      under: (heading: string) => `Under “${heading}”`,
      decisions: { keep: 'Keep', edit: 'Edit', drop: 'Drop' },
      decisionLabel: (index: number) => `What to do with fact ${index}`,
      yourWords: 'Your words',
      yourWordsHelp: 'Change only how it is said. Any number you write must be true.',
      emptyEdit: 'Type the fact, or drop it.',
      left: (count: number) => `${plural(count, 'fact is', 'facts are')} not decided yet.`,
      keepRest: 'Keep the rest',
      add: 'Add to bank',
      skip: 'Skip this file',
      notApplied: 'The change couldn’t be applied. Try again.',
      noBank: 'There is no bank yet.',
      skippedFile: (name: string) => `Skipped ${name}. Nothing from it was saved.`,
      fixFirst: 'Fix the fields marked above first.',
      added: (count: number, name: string) => `Added ${name} to your bank, with ${plural(count, 'fact', 'facts')}.`,
      // For a role or project the bank already held: it was there, so only its facts were added, or nothing was.
      addedFacts: (count: number, name: string) => `Added ${plural(count, 'fact', 'facts')} to ${name}.`,
      nothingAdded: (name: string) => `Nothing was added to ${name}.`,
      couldNotAdd: (problems: string) => `This entry couldn’t be added: ${problems}`,
      leave: 'Leave the import? Your choices on suggestions you haven’t added yet will be lost.',
      conflictsTitle: 'Where your sources disagree',
      conflictsBody: 'Pick the value that is right. The app never picks one for you.',
      conflictTitle: (what: string, field: 'dates' | 'link') => `${field === 'dates' ? 'Dates' : 'Link'} for ${what}`,
      roleWhat: (title: string, employer: string) => (title ? `${title} at ${employer}` : employer),
      sourceNames: { bank: 'Your bank', portfolio: 'Write-up', cv: 'CV', profile: 'Profile', self: 'Typed by you' } satisfies Record<FactSource | 'bank', string>,
      neither: 'Neither, I’ll type it',
      typedStart: 'Start month',
      typedEnd: 'End month',
      typedPresent: 'Still going',
      typedLink: 'Link',
      use: 'Use this value',
      pickFirst: 'Pick a value first.',
      settled: (what: string) => `Saved: ${what} in your bank now has the value you picked.`,
      notInBank: 'Your bank doesn’t hold this yet, so there is nothing to settle. Add it first, then pick its value here.',
      untiedTitle: 'Dates not tied to one role',
      untiedBody: 'These sentences give dates, but the app can’t tell which role they belong to. Nothing was done with them.',
    },
  },
  /** The app's confirm dialog (components/ConfirmDialog.tsx): a short title, the sentence each screen already had, and a verb. */
  confirm: {
    cancel: 'Cancel',
    tooOften: 'This kept changing while you were deciding, so nothing was done. Look at it again, then try once more.',
    removeRole: { title: 'Delete a role', verb: 'Delete' },
    removeProject: { title: 'Delete a project', verb: 'Delete' },
    removeFact: { title: 'Delete a fact', verb: 'Delete' },
    merge: { title: 'Merge two entries', verb: 'Merge' },
    removePart: { title: 'Delete a CV part', verb: 'Delete' },
    removeSkill: { title: 'Delete a skill', verb: 'Delete' },
    removeDamagedKeys: { title: 'Remove the damaged keys', verb: 'Remove keys' },
    forgotPassphrase: { title: 'Remove your keys', verb: 'Remove keys' },
    removePassphrase: { title: 'Remove the passphrase', verb: 'Remove passphrase' },
    closesLeads: { title: 'Move emailed leads to No reply', verb: 'Save rules' },
    retention: { title: 'Clear old details now', verb: 'Clear now' },
    dontContact: { title: 'Block this person', verb: 'Block' },
    /** Unsaved words: the body is the screen's own sentence. "Discard" where the user pressed a form's Cancel. */
    leave: { title: 'Unsaved changes', keep: 'Keep editing', verb: 'Leave', discard: 'Discard' },
  },
  errors: {
    title: 'Something went wrong',
    storage: 'Your data could not be saved in this browser. Changes you make now may be lost when you close the tab.',
    changedElsewhere: 'This app was changed in another tab, so your last change here wasn’t saved. It now shows the latest.',
    keysLocked: 'Your key passphrase was changed in another tab, so your keys are locked here. Unlock them in Settings.',
    bothNotes: 'A note was changed in another tab while you typed here. It now holds both.',
    draftKept:
      'This app was changed in another tab. Your unsaved profile changes here are kept. Saving them replaces the profile saved there.',
    dismiss: 'Dismiss',
    savingOff:
      'Saving is off, because this browser is not letting Get Me Hired store data. Everything you do here is lost when you close this tab.',
    screen: {
      title: 'This screen could not be opened',
      body: 'You may be offline, or Get Me Hired was updated since this tab opened. Your data is safe. Reload the page to get the newest version.',
      action: 'Reload the page',
    },
    load: {
      broken: {
        title: 'Your saved data could not be opened',
        body: 'Nothing has been changed or deleted. Reload the page to try again.',
        action: 'Try again',
      },
      blocked: {
        title: 'This browser is not letting Get Me Hired save data',
        body: 'Get Me Hired keeps everything in this browser, so it needs to store data here. If you block cookies or site data, allow them for this site, then try again. Some private windows do not allow it either.',
        action: 'Try again',
        continue: 'Continue without saving',
        continueNote: 'You can look around, but nothing you do will be kept after you close this tab.',
      },
      newer: {
        title: 'Update the app first',
        body: 'Your data was saved by a newer version of Get Me Hired. Reload the page to get the newest version. Nothing has been changed or deleted.',
        action: 'Reload the page',
      },
    },
  },
} as const;
