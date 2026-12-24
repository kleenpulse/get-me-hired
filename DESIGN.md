---
name: Get Me Hired (Ink)
description: Absolute black and white, round and flat, with no lines anywhere. A black rail, a white sheet, grey cards, and four pale tints with one meaning each. Light follows the reference dashboard; dark is its mirror on pure black.
colors:
  background: "#FFFFFF"
  card: "#F4F4F4"
  card-nested: "#E9E9E9"
  well: "#F4F4F4"
  rail: "#000000"
  rail-foreground: "#FFFFFF"
  float: "#FFFFFF"
  foreground: "#000000"
  ink-2: "#555555"
  ink-3: "#808080"
  inverse: "#000000"
  inverse-foreground: "#FFFFFF"
  signal: "#FF4386"
  tint-lime: "#F8FBEA"
  tint-lime-deep: "#E7EBD4"
  tint-peach: "#FFF0E3"
  tint-peach-deep: "#F0DBCA"
  tint-lilac: "#FDF3FE"
  tint-lilac-deep: "#EDDCEE"
  tint-rose: "#FFE8EF"
  tint-rose-deep: "#FFD0DF"
  on-tint: "#000000"
  paper: "#FFFFFF"
  paper-ink: "#000000"
  paper-meta: "#555555"
  dark-background: "#000000"
  dark-card: "#141414"
  dark-card-nested: "#1F1F1F"
  dark-well: "#000000"
  dark-rail: "#141414"
  dark-rail-foreground: "#FFFFFF"
  dark-float: "#1F1F1F"
  dark-foreground: "#FFFFFF"
  dark-ink-2: "#ABABAB"
  dark-ink-3: "#7A7A7A"
  dark-inverse: "#FFFFFF"
  dark-inverse-foreground: "#000000"
typography:
  title:
    fontFamily: "Figtree, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1.5rem"
    fontWeight: 600
    lineHeight: 1.2
    letterSpacing: "-0.01em"
  card-title:
    fontFamily: "Figtree, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 600
    lineHeight: 1.35
    letterSpacing: "normal"
  eyebrow:
    fontFamily: "Figtree, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.6875rem"
    fontWeight: 600
    lineHeight: 1.4
    letterSpacing: "0.12em"
    textTransform: "uppercase"
  body:
    fontFamily: "Mozilla Text, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.55
    letterSpacing: "normal"
  tabular:
    fontFamily: "Ink Numerals, Mozilla Text, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.55
    letterSpacing: "normal"
  data:
    fontFamily: "Cascadia Code, ui-monospace, SFMono-Regular, monospace"
    fontSize: "0.75rem"
    fontWeight: 400
    lineHeight: 1.5
    letterSpacing: "normal"
rounded:
  paper: "2px"
  tile: "12px"
  card: "20px"
  frame: "28px"
  pill: "9999px"
spacing:
  gutter: "16px"
  card-pad: "16px"
  control-height: "40px"
  control-compact: "32px"
  rail-width: "208px"
  side-pane: "360px"
---

# Get Me Hired: Design System ("Ink")

| | |
|---|---|
| Status | Draft v0.3 |
| Date | 2026-11-29 |
| Covers | Every screen in [FRD.md](FRD.md) §10, light and dark, and the CV page itself |
| Source | A reference dashboard the owner chose (an education app: black rail, white sheet, round pastel cards), measured in [Appendix B](#appendix-b-the-reference-measured). Ink is the fourth skin of the Vxrcel house system, on the house fonts: Figtree, Mozilla Text and Cascadia Code. |
| Replaces | Dawn, the app's first design system (2026-11-14). FRD D21. |
| Built | The hunt half (Today, Board, Draft checker, History, Profile, Data, Settings, Welcome) runs on Ink today. The CV half is specified here and not built yet. |

The tokens in the frontmatter and in [Tokens as CSS](#tokens-as-css) are the rules. The prose explains how to apply them. Requirement IDs such as FR-6.2 point to [FRD.md](FRD.md). When the two files disagree, the FRD wins and this file is fixed to match.

## Overview

Get Me Hired is opened once a day to answer one question: "who do I write to now?" (FR-6.1). Its second job is to fit one true CV to one job (FRD §6.11 to §6.19). Both should feel calm and exact: a black and white desk, and a little colour only where the colour says something.

**Six decisions shape everything:**

1. **Black and white are absolute.** The ground and the ink are `#000000` and `#FFFFFF`. Grey exists only as the two card steps and the two lighter text steps.
2. **No lines.** No borders, dividers, rules, rings or `<hr>`, in the app or in the PDF. Surfaces are told apart by fill, space and radius. The one outline allowed is the keyboard focus ring. A test fails the build if a line class appears (`app/ink-rules.test.ts`).
3. **Tint means something.** Four pale tints, and each has one meaning across the whole app. Lime: confirmed. Peach: check before you act. Lilac: changed or selected by you. Rose: failed, or can't be undone. No tint: not checked. Colour is never decoration, and it is never text.
4. **Selected turns inverse.** The active tab, nav item or row takes the strongest opposite of the surface it sits on: black on white, white on black.
5. **One inverse card per screen.** The card a screen is about is the only black one (white in dark): the Day card on Today, the job card in the workspace.
6. **Counts, not scores.** Progress and coverage are shown as numbers. There is no ring, percent, gauge or grade anywhere (FRD D19).

**What the reference gives, and what the app does with it:**

| In the reference | In the hunt half (built) | In the CV half (not built) |
|---|---|---|
| Black rail with labelled icons, more items pinned to its foot | The rail: Today, Board, Draft checker, History, Applications, Bank, then Profile, Data and Settings at the foot. On the bottom bar, History, Applications and Bank sit under More | |
| A black feature card ("Your own education way") and the black "Your success" card with pale cards inside | The Day card: the day's count, its groups, and the one main action | The job card: company, role and coverage counts |
| Pale class cards with a darker icon tile | Banners, check rows and hunt steps, tinted only by their meaning | Requirement cards, tinted by how well they are backed |
| Pill tabs (Forum, To-do, Members) | Choice pills, the Day card's groups | Steps, inspector tabs |
| Task rows with a tinted circle and a "Done" box | Group rows, provider rows, people in a lead | Change rows with Accept, and check rows |
| The lilac range across calendar days | A Board column while a lead is dragged over it | The lilac band on a selected or changed line of the page |
| The profile card | Not used. No photo of anyone, ever (FRD §13.1) | The person card in the Bank (a monogram) |
| The pink dot on the bell | The signal dot: a fresh lead, a running hunt, storage that is not kept | A failed check on a step |

## Colors

### Roles

Light is drawn first, because the reference is light. Dark mirrors it on pure black. The app follows the system setting and has a setting for it (FR-10.5).

| Role | Utility | Light | Dark | Used for |
|---|---|---|---|---|
| Ground | `bg-background` | `#FFFFFF` | `#000000` | The sheet everything sits on. Also a block inside a card that holds its own controls |
| Card | `bg-card` | `#F4F4F4` | `#141414` | Cards, panes, the bottom bar |
| Nested | `bg-card-nested` | `#E9E9E9` | `#1F1F1F` | Anything inside a card: fields, secondary buttons, tags, quotes, banners |
| Well | `bg-well` | `#F4F4F4` | `#000000` | The area behind the CV page |
| Rail | `on-rail` | `#000000` | `#141414` | The navigation rail. Its text is white in both themes |
| Float | `on-float` | `#FFFFFF` | `#1F1F1F` | Menus, dialogs, the side panel, the save bar |
| Ink | `text-foreground` | `#000000` | `#FFFFFF` | Primary text and icons |
| Ink 2 | `text-ink-2` | `#555555` | `#ABABAB` | Secondary text, labels, counts, idle icons |
| Ink 3 | `text-ink-3` | `#808080` | `#7A7A7A` | Placeholders, disabled, meta only |
| Inverse | `bg-inverse`, `text-inverse-foreground`, `on-inverse` | `#000000`, `#FFFFFF` | `#FFFFFF`, `#000000` | The main action, the selected thing, the one inverse card, the undo toast |
| Signal | `bg-signal` | `#FF4386` | `#FF4386` | A dot. Nothing else. |

### Tints

The same values in both themes. In dark they sit on black, the way the pale cards sit inside the black card in the reference.

| Tint | Fill | Deeper tile | Means | Mark | In the hunt half | In the CV half |
|---|---|---|---|---|---|---|
| Lime | `#F8FBEA` | `#E7EBD4` | Confirmed | Check | A Published address. A saved key that passed its test. A hunt step that is done. A draft check that passed | Backed by a fact. A check passed. A knockout is fine |
| Peach | `#FFF0E3` | `#F0DBCA` | Check before you act | Half circle, or the warning triangle on a banner | A Pattern address. A follow-up that is due. A warning banner: storage, a hunt that stopped. A problem the draft checker found | Partly backed. A warning. "Check this" |
| Lilac | `#FDF3FE` | `#EDDCEE` | Changed or selected by you | Pencil, or none | The Board column a dragged lead is over | Changed in this version. Selected on the page. Reworded |
| Rose | `#FFE8EF` | `#FFD0DF` | Failed, or can't be undone | Cross, or the warning triangle on a banner | A failed save, key or hunt step. A field that is not valid. Delete buttons in a confirm dialog | A check failed. A knockout is likely to block |
| None | `bg-card` | `bg-card-nested` | Not checked. No proof | Hollow circle | A Guess address. An unknown age, likes or pay. A draft check that needs the AI key | A gap |

Utilities: `bg-tint-lime`, `bg-tint-lime-deep`, and the same for `peach`, `lilac` and `rose`. A tinted surface also takes the `on-tint` class, which makes everything inside it black in both themes.

"Not checked" has no colour. It is not an error. It is an honest empty space (FRD §4, principles 2 and 7). It replaces Dawn's dashed outline, which was a line.

### Surfaces set the roles again

A surface that is not the ground carries one class, and everything inside it reads the same role names with the right values. A button, a tag, `text-ink-2` or the focus ring needs no extra class on a black card, a tint or the rail.

| Class | On | Inside it |
|---|---|---|
| `on-inverse` | The one inverse card, a selected row, the undo toast | The other theme's palette. An `on-inverse` inside an `on-inverse` is the ground again, which is how a selected row looks inside the Day card |
| `on-tint` | A tinted card, banner or pill | Black text, `#555555` secondary text, nested fills as 7% black |
| `on-rail` | The rail | White text, secondary text at 70% white, a white active pill |
| `on-float` | A menu, dialog or panel | The theme's own palette, one step up in dark, and the one shadow in the system |

Scopes do not nest deeper than one inverse inside another.

A surface's own focus ring is drawn outside it, on whatever it sits on. So each scope sets the ring colour for its children and never for itself: a selected white row inside the black Day card gets a white ring, and the buttons inside that row get a black one.

### The page

The CV page keeps its own colours in both themes. They are the PDF's colours, not the app's.

| Role | Value | Used for |
|---|---|---|
| `paper` | `#FFFFFF` | The sheet |
| `paper-ink` | `#000000` | All text on the CV |
| `paper-meta` | `#555555` | Dates, stack lines, taglines |

Nothing else is ever printed. The lilac band on a selected or changed line is drawn by the app on a layer above the PDF and is never exported.

### Rules

1. **No raw colours in components.** Roles only.
2. **A tint is a fill behind black text.** Never coloured text, never a coloured icon, never a coloured line.
3. **A tint is never the only sign.** Each tinted thing also carries its mark and its word (NFR-1). This matters most in light, where a tint against the white sheet measures only about 1.1:1 ([Appendix A](#appendix-a-contrast-results)).
4. **Four tints, four meanings.** No tint is used for a category, a chart series, an avatar or a mood.
5. **The signal is a dot.** It marks "needs you now": a fresh lead whose hours matter, a hunt that is running, storage the browser may clear, a failed check. It always sits next to a number or a label, and it pulses only while a hunt runs.
6. **`ink-3` is never text someone must read.** Labels, counts, dates and sources use `ink-2`.
7. **Statuses are not coloured by mood.** A lead's status, a tier and an application's status use the grey ladder. `rejected` is not rose and `offer` is not lime.
8. **Links in running text keep their underline.** With no coloured text and no lines, nothing else would mark a link (WCAG 1.4.1). It is text decoration on a word, the one exception the FRD's accessibility rule forces.

## Typography

Three faces, three jobs. No fourth font.

| Face | Utility | Job |
|---|---|---|
| Figtree | `font-display` | Titles, card names, buttons, tabs, eyebrows, readouts, big numerals |
| Mozilla Text | `font-sans` | Everything read as prose: what a company does, hooks, help, form fields |
| Cascadia Code | `font-mono` | Real data only: email addresses, the typed delete word, run reports, the parsed view, ids, file names |

Addresses are set in the mono face for a practical reason: `l`, `I` and `1` must not look alike in an address the user copies into a real email. Mozilla Text is also the first font to try for the PDF (FRD §19, question 6), so the app's body text and the printed page share one face.

| Style | Utility | Face | Size | Weight | Tracking | Case | Used for |
|---|---|---|---|---|---|---|---|
| Title | `type-title` | Figtree | 24px | 600 | -0.01em | Sentence | One per screen |
| Numeral | `type-numeral` | Figtree | 28px | 600 | -0.01em | | The day's count, coverage counts |
| Card title | `type-card-title` | Figtree | 15px | 600 | normal | Sentence | Card names, company names, monograms |
| Button | `type-button` | Figtree | 13px | 600 | normal | Sentence | Buttons, pill tabs, rail items |
| Eyebrow | `type-eyebrow` | Figtree | 11px | 600 | 0.12em | Upper | Group names inside a card (PEOPLE, WHY IT FITS), the wizard's step line |
| Readout | `type-readout` | Figtree | 11px | 600 | 0.08em | Upper | Counts and states in a row: `1 OF 3 EMAILED`, `HUNTED 08:12`, `PUBLISHED`, `NO KEY` |
| Body | `type-body` | Mozilla Text | 14px | 400 | normal | Sentence | Default text |
| Body strong | `type-body-strong` | Mozilla Text | 14px | 600 | normal | Sentence | Field labels, a person's name, a row's title |
| Small | `type-small` | Mozilla Text | 12.5px | 400 | normal | Sentence | Help lines, reason lines, tags |
| Tab | `type-tab` | Figtree | 11px | 500 | normal | Sentence | The bottom bar's labels, under their icons |
| Data | `type-data` | Cascadia Code | 12px | 400 | normal | As is | Addresses, reports, the parsed view, file names, ids |

Rules:

- **Sizes are in `rem`.** The Text size setting (FR-10.5) sets the root to 100%, 112.5% or 125%. Controls use `min-height`, so they grow with the text.
- **Weights are 400, 500 and 600.** Nothing bolder.
- **Every number that lines up or changes is tabular.** Numeral and Readout are tabular by themselves. In body text the `.tabular` class sets the digits alone in Figtree, through the Ink Numerals face, so a count keeps its width.
- **Nothing under 11px.** The 11px styles are uppercase and tracked, except Tab: the bottom bar's labels stay in sentence case, because each sits under its icon and "Draft checker" must fit a quarter of a 360px screen.
- **Body lines stop at 68 characters.**
- **Inputs are 16px on phones,** so iOS doesn't zoom the page on focus.
- **Ship the Latin Extended subset.** Founders' names carry accents, and a fallback glyph in the middle of a name looks like a bug.
- **Fact text is shown exactly as it will print.** No ellipsis where a fact is being checked: a fact you can't read whole is a fact you can't check.
- **Copy:** short words, sentence case outside the uppercase styles, no em dashes (NFR-9).

The fonts are served from the app (NFR-2), from `assets/fonts/`, with `font-display: swap`. They are the variable files from the Fontsource packages. Only weights 400 to 600 are used.

## Layout

The diagrams below map areas. The box characters are not borders: nothing in the app is outlined.

### Shell

```
┌─────────────┐
│ Get Me Hired│   Board
│             │   Every lead, from found to offer.
│ ▣ Today     │
│ ▢ Board     │   ┌───────────────────────┐   ┌───────────────────────┐
│ ▢ Drafts    │   │                       │   │                       │
│ ▢ History   │   │        cards          │   │        cards          │
│             │   │                       │   │                       │
│ ▢ Profile   │   └───────────────────────┘   └───────────────────────┘
│ ▢ Data      │
│ ▢ Settings  │
│ NO KEY      │
│ STORAGE … ● │
└─────────────┘
```

- **Rail (1024px and up):** 208px, a rounded panel (28px corners) set 8px in from the window edge, and it stays in view. Black in light, `#141414` in dark. The app's name, then Today, Board, Draft checker and History. At the foot: Profile, Data and Settings. Each item is an icon with a text label, at 70% white when idle. The active item is a white pill with black text, one shared pill that slides between items.
- **Rail foot:** readouts for the key (`NO KEY`, `KEY SAVED` or `KEYS LOCKED`), the storage (`STORAGE KEPT`, or `STORAGE NOT KEPT` with the signal dot) and, when there is no connection, `OFFLINE` with the dot. The offline banner from FRD §10.2 still shows at the top of the screen.
- **Screen:** fills the rest on the ground colour, 1600px wide at most. Each screen opens with its title and one line of help. Cards sit 16px apart. Space separates groups; nothing is ruled off.
- **Under 1024px:** a bottom bar, 64px tall, on a `bg-card` strip: Today, Board, Draft checker and More, each an icon over a Tab-style label. More opens a floating menu with History, Profile, Data and Settings. The active item is an inverse tile. Nothing that takes the focus stands under the bar: the page keeps the bar's height and a gutter free below whatever the browser brings on the screen.
- **Every screen works from 360px wide** (NFR-8).

### Grid

| Width | Gutter | Card padding |
|---|---|---|
| 640px and up | 16px | 16px |
| Under 640px | 12px | 16px |

Spacing steps: 4 (rows inside a card), 8, 12, 16 (between cards), 24 (between groups).

### Screen recipes: the hunt half (built)

**Today**, at 1024px and up:

```
┌──────┬────────────────────────────────────────────┬────────────────┐
│ rail │ Hunt in progress (only while it runs)      │ ■ Today        │
│      ├────────────────────────────────────────────┤   HUNTED 08:12 │
│      │ Banners: hunt result, interrupted hunt,    │   6 of 20      │
│      │ backup reminder, sample data               │   ▪▪▪▪▪▪▫▫▫▫▫▫ │
│      ├────────────────────────────────────────────┤  (Everyone  20)│
│      │ Lead card 1: follow-up due                 │   ▨ Follow-ups │
│      ├────────────────────────────────────────────┤   Fresh posts  │
│      │ Lead card 2: fresh post, tier A            │   Just raised  │
│      │                                            │   Community    │
│      │ span 3, one column, in rank order          │ [Run today's   │
│      │                                            │  hunt]         │
└──────┴────────────────────────────────────────────┴────────────────┘
  ■ the one inverse card   ▨ peach chip: a follow-up is due
```

- The ranked list is **one column**. Two columns would break the reading order of a ranked list.
- The Day card stays in view while the list scrolls. Under 1024px it comes first, and its groups become a line that scrolls sideways.

| Screen | Recipe | Inverse card | Main action |
|---|---|---|---|
| Welcome | No rail. One centred card, 560px max, three steps | The step card | Continue, then Get started |
| Today | 3 + 1, as above | The Day card | Run today's hunt |
| Hunt | A plain card at the top of Today, its title beside a pulsing signal dot | The Day card | None while running. Cancel is a secondary button |
| Board | A filter card, then one card per status, 300px wide, scrolling sideways. Leads are tiles in the ground colour. Under 768px the columns stack (FR-6.14) | None | None |
| Lead detail | A side panel, 480px, floating over the right of the screen. Full width on phones | None | Mark as emailed, for each person |
| History | One column of cards, 860px max. Each run is a card with its report | None | None |
| Draft checker | Two columns: the paste box, then the 6 checks | None | Check my draft |
| Your profile | One column of group cards, 760px max. First, "Fill in from your CV or portfolio": a file button, then a field for a page's address with a Read page button beside it (below it on narrow screens), then an ask that names who gets what before anything is sent (a `bg-background` block with Send and a quiet No; for a page it names the address, Firecrawl, the usual credit and the provider), a status pill with Stop while Firecrawl or the provider reads, then a peach banner saying what was added and that each value must be checked, and the Firecrawl credits a page read used. A save bar floats at the bottom: the save state in words, then the button | None | Save profile |
| Settings, Data and backup | Two columns of group cards | None | None. Changes save as they're made |

### The workspace (CV half, not built)

The main screen. Three columns that stay put for the whole application (FR-16.1).

```
  APPLICATION 014                                                   Draft
  Acme · Frontend Engineer                                        [ Export ]
  (Job) (Fit) (Evidence) (Tailor) (Check) (Export)

┌────────────────────┐  ┌──────────────────────────────┐  ┌────────────────────┐
│ ■ Acme             │  │ ░░░░░░░░░░ well ░░░░░░░░░░░░ │  │ (Evidence)(Changes)│
│ 6 of 8 musts backed│  │ ░ ┌──────────────────────┐ ░ │  │ (Checks)           │
│                    │  │ ░ │ Ada Okoro            │ ░ │  │                    │
│ ▨ Check this: 4h   │  │ ░ │ Frontend Engineer    │ ░ │  │ Strong React and   │
│   overlap with PT  │  │ ░ │                      │ ░ │  │ TypeScript         │
│                    │  │ ░ │ Experience           │ ░ │  │ "5+ years building"│
│ MUSTS              │  │ ░ │ Acme                 │ ░ │  │                    │
│ ▤ React, TS      ✓ │  │ ░ │▒• Wrote most of…  ▒▒│ ░ │  │ ▤ Post composer… ✓ │
│ ▤ Real-time UI   ✓ │  │ ░ │ • Live notific…     │ ░ │  │ ▤ Live notific…  ✓ │
│ ▨ Design systems ◐ │  │ ░ └──────────────────────┘ ░ │  │ + Add a fact       │
│ □ GraphQL        ○ │  │ ░░░░░░░░░░░░░░░░░░░░░░░░░░░░ │  │                    │
│ NICE TO HAVE       │  │      1 of 1 · A4 · 22 lines  │  │ 7 OF 22 LINES      │
└────────────────────┘  └──────────────────────────────┘  │ CHANGED            │
                                                          └────────────────────┘
  ■ inverse card   ▤ lime   ▨ peach   □ no tint   ▒ lilac band on the page
```

| Part | Width | Holds |
|---|---|---|
| **Header** | Full | An eyebrow (`APPLICATION 014`), the title (company and role), the status chip, and the one main action |
| **Step pills** | Full | Six steps as a pill tab row. The current one is inverse. A done step shows a check. A step with a problem shows a signal dot and its count. |
| **Job column** | 360px, min 320px | The job card (inverse). Knockouts. Then requirement cards in groups (musts, nice to have, duties), each group under an eyebrow with its counts. A toggle swaps the list for the post's text with every quote marked. |
| **Page** | Fills, min 480px | The well, with the live PDF centred at fit-width up to 100% zoom. Under it: page count, page size, line count. |
| **Inspector** | 360px, min 320px | Pill tabs: Evidence, Changes, Checks. The foot always shows the change count (FR-14.10). |

Behaviour:

- **Steps follow the work, they do not lock it.** A step moves focus to the column and tab where that work happens. Any step can be opened at any time. Export is the only gated one: a failed check blocks it until it is fixed or waived (FRD §6.17).
- **Selection links the columns.** Selecting a requirement turns its card inverse, lays the lilac band on its lines on the page, and opens its facts in Evidence. Selecting a line on the page shows its fact and turns its requirements inverse (FR-16.2).
- **The main action changes with the step,** and there is only one: "Build brief", "Map evidence", "Tailor", "Run checks", "Export".
- **Columns use container queries.** Under 1280px the inspector becomes a drawer over the right side of the page. Under 900px the three columns become three pill tabs (Job, Page, Inspector) and the main action sits in a sticky strip at the bottom.

### Screen recipes: the CV half (not built)

**Applications (home).** The title, a "New application" pill (the main action), a filter row (status pills, the search pill), then application cards in a grid of two columns, one on narrow screens. Each card: company and role, status chip, coverage readout, touch level, created date, next action. The next action is one line of words with no tint: a day ahead in `ink-2`, "due today" or "was due" in the full ink, and none on a closed application. The whole card is one click target. An open application has a Next action card above the post: the saved date in words, one date field, "Save date" (the card's main action) and "Clear date". Under it is a Notes card: one plain text box in the nested fill, the characters left said in words, a "Save notes" pill only while something is unsaved, and "Notes saved." as a status line. No tint. An application that can't hold notes shows one line saying why, and any notes it already holds as text. The last card of an open application is Remove (FR-19.8): a title, one line in `ink-2` saying what it does and what to do instead (Skipped or Withdrawn), and a "Remove" pill with the bin, in rose because it can't be undone. It asks through the confirm dialog, whose sentence says what goes, what stays and whether a file can bring it back. The pill is never disabled while it asks, so the dialog can give it the focus back. On the list, a Removed card comes last, only while a removed name is held: its title carries the count ("Removed: 2"), one line in `ink-2` says what the list does, and each folder name sits in the data face on a `bg-background` row with an "Allow again" pill. No tint: nothing there is a state to check. A second group under its own eyebrow lists leads that have no application yet (FR-12.10), one plain card each: company, role, and either the signal dot beside the age of a fresh post or the day the lead was found, then a "Start an application" pill. Six show, then "Show all". The form opened from a lead says which lead it came from and, in one line of words with no tint, whether the application will be tied to it. The home shows as a list or as a board (FR-19.3), picked by two toggle pills beside the search, "List" and "Board"; the picked one carries the check. The board is the lead Board's shape: one card per open status (Draft, Ready, Applied, Reply, Interview, Offer), 300px wide, scrolling sideways with the inner scrollbar, and stacked under 768px. Each column's title has its count beside it as a readout, and an empty column says "Nothing here." An application is a tile in the ground colour: the company as a link-like button that opens it, the role in Small, the started date, the next action as on the list's card, "Needs a look" when it does, then a "Move to" menu (the Select), which shows the status it has now and offers only the moves from it. On wide screens a tile can also be dragged; the column it may land in turns lilac while the tile is over it, and no other column takes it. One line in `ink-2` above the columns says how to move an application, and under 768px it leaves dragging out. The status filter belongs to the list and is not shown on the board. Closed applications have no column: one line in `ink-2` under the columns counts them and says they are in the list. After a board move, the undo toast shows for 10 seconds with what moved and where, "Undo" and "Dismiss"; a newer move takes its place. The focus follows the tile to its new column, or goes to that line when the application left the board, and after Undo it goes back with the tile. A summary card in the reference's "Your success" shape (inverse, with counts inside) comes later, and shows counts only (FR-19.6).

**New application (intake).** The workspace with only its centre filled: one pill field for a link, one large rounded box for pasted text, and one line saying which links can be read directly (Greenhouse, Ashby, Lever). After the text arrives, the job column fills and the page appears with the master CV.

**Bank.** Two columns. Left: roles and projects as cards, each with its fact count. Right: the selected entry's fields and its facts as cards in print order. After a fact is moved up or down, the focus stays on that arrow in the fact's new place (or the other arrow at the edge), so a fact moves several places with one key each; a focus the user put somewhere else meanwhile is never moved. A headline on the CV parts tab does the same. A pill tab row at the top: Entries, Person, Skills, CV parts, Import (it wraps to two lines on a phone). The Person tab opens with the person card: a monogram in an inverse squircle, the name, the headline, and the links. Import opens with two plain cards, Import from a CV and Import from write-ups, each with its own button ("Choose a CV" is the screen's main action until there are suggestions; the write-ups button is always secondary), and shows suggested facts as cards with keep, edit and drop, and conflicts as conflict cards (FR-11.5, FR-11.6, FR-11.7). A suggested fact the target entry already holds carries one plain line under its words, a copy icon and "Your bank already has this fact here.", in `ink-2` with no tint: nothing was checked and nothing is wrong, and it decides nothing (FRD D30). While a card's add or save runs, that button and the card's Skip are disabled, also when the user goes to another Bank tab and comes back. CV parts has five sections, Headlines, Summaries, Education, Awards and Voice, each a list of plain cards with one form open at a time (FRD D29: Voice holds three parts, each with its own heading: words to avoid as plain pills with an X each and one field to add the next (Enter adds, as the Add button does), the character limit as one line with a Change button, and up to 3 sample lines as cards; no tint, since nothing in it is checked); in a form, Enter in a one-line field saves, as Save does (in the summary's text it makes a new line, and on a checkbox it does nothing); the Entries and Person forms do the same (Enter in a fact's text makes a new line, in Stack it adds an item, and in the New skill name it adds the skill; a held Enter in a field saves once); a summary that can't be used on a CV carries a peach block with the warning triangle in a deeper tile, the words "Check first", and one line per problem. A readout at the top counts the bank, in this shape (the numbers here are made up): `9 ROLES · 7 PROJECTS · 84 FACTS · 31 SKILLS · 3 NO PROOF`.

**Settings** gains the CV defaults (FR-10.6) as one more card. The voice (FR-10.7) is on the Bank screen's CV parts tab (FRD D29). **Welcome** keeps its three steps.

### States

The full list is in FRD §10.2. How each kind looks:

| State | Design |
|---|---|
| Nothing to show | A centred card: a squircle tile holding the hollow circle, a card title, one line of help, one button. It never shows sample or invented leads |
| No key | The rail readout says `NO KEY`. Today's button is off, and the line under it says why. No banner, no nagging |
| Hunt running | A plain card with a pulsing signal dot beside its title, the steps, and `KEPT 14 · DROPPED 31` as a readout |
| Hunt stopped partway, storage warning | A peach banner with the warning triangle in a deeper tile, one sentence, and its buttons |
| Something failed | A rose banner, or a rose card for a whole screen that could not load. It names the cause |
| Offline | A plain banner at the top, and `OFFLINE` with the signal dot in the rail foot |
| Storage not kept | `STORAGE NOT KEPT` with the signal dot in the rail foot, and a peach banner on the Data screen |
| Working on a CV (not built) | The main action shows a small spinner and a verb ("Reading the post"). The page never blanks: the last render stays until the next is ready |
| Guard dropped something (not built) | A quiet chip in the inspector foot: `3 DROPPED`, with a signal dot. It opens the list with a reason per item (FR-15.7) |
| Check failed (not built) | The Check step pill shows a signal dot and the count. The row is rose, names the reason, and has a "Show me" link |

## Elevation & Depth

- **Flat.** Ground, card, nested: three fills. No card has a shadow or a border.
- **Space is the divider.** Groups are 24px apart, cards 16px, rows inside a card 4px. Where a list needs rows told apart, each row is its own rounded fill.
- **A block that holds its own controls steps back to the ground colour.** A person in a lead card, a tile on the Board and an entry in the do-not-contact list are `bg-background` inside a `bg-card` card, so the nested buttons inside them can still be seen.
- **Shadows mark only what floats:** menus, dialogs, the side panel and the save bar carry the one shadow, through `on-float`. The toast is inverse (`on-inverse`) and adds the same shadow with `shadow-float`. They can't use a border, so the shadow is how they separate from what is under them. In dark, a float also steps up to `#1F1F1F`, with its own card and nested steps above that.
- **A scrim** sits behind a dialog or the side panel: 28% black in light, 60% in dark.
- **The CV page needs neither.** In light it is white on the grey well. In dark it is white on black.

Z order, low to high: page, page highlight layer, columns, drawer, sticky strip, bottom bar, popover, dialog, toast.

## Shapes

- **Round.** Cards 20px. The rail 28px. Blocks and tiles inside a card, text areas and icon tiles 12px. Buttons, tabs, single-line fields, rows and chips are pills. Icon buttons are circles.
- **Icon tiles are 36px squircles** with 12px corners. A lead's monogram tile is 44px.
- **Controls are 40px tall** at least, 32px in dense places. Icon buttons are 40px circles. WCAG 2.2 asks for 24px.
- **The CV page has 2px corners.** Paper is not a card.
- **Filled or empty carries meaning.** A tinted fill always means the tint's meaning. Never tint something for looks.

## Components

Sizes are minimums, so they grow with the Text size setting. Every interactive part has these states:

| State | Treatment |
|---|---|
| Hover | One step on the fill ladder: no fill to nested, or a filled control slightly darker |
| Pressed | Scale 0.98 on pills, 0.95 on circles |
| Focus (keyboard) | A 2px ring with a 2px gap, in the ink of the surface it sits on. The only outline in the system |
| Selected | Inverse fill and text, plus a check icon where the choice is one of several pills. `aria-current`, `aria-pressed` or a real radio input set |
| Disabled | 45% opacity, no pointer events, and a line that says why |

### Controls

| Control | Spec |
|---|---|
| **Main action** | `min-h-10 rounded-pill bg-inverse px-5 text-inverse-foreground`, Button style, with an optional leading icon. One per view. Inside the inverse card it is white |
| **Secondary button** | `min-h-10 rounded-pill bg-card-nested px-5`, Button style. Most buttons sit inside a card, so nested is their fill |
| **Quiet button** | No fill, Button style, underline on hover. For "Undo", "Delete" and "Don't contact" beside a stronger button |
| **Destructive button** | `bg-tint-rose-deep` with black text. Only inside a confirm dialog |
| **Icon button** | `size-10 rounded-full bg-card-nested`, icon 18px. Always has a tooltip and an accessible name |
| **Pill choice** | A row of pills. Idle: no fill, `text-ink-2`. Picked: `bg-inverse text-inverse-foreground` and a check icon. A real radio input inside each, so arrow keys work. Used for follow-ups, run on open, sources, the funding regions (a group on a `bg-background` block under Funding news, shown only while it is on), theme, text size and the remote preference |
| **Toggle pill** | A row of pills where each one shows or hides something, such as the Board's column filters. On: `bg-card-nested` and a check icon. Off: no fill, `text-ink-2`, no check. Hover on an off pill changes only the text. `aria-pressed` set. Not inverse: with every column shown nothing is picked, so nine black pills would shout about the default |
| **Field** | `min-h-10 rounded-pill bg-card-nested px-4`, Body style, with a visible label above it. Text areas use 12px corners. Not valid: the field turns rose, and a line under it starts with the cross and gives the reason. No border in any state. Decided 2026-11-29 (FRD §19, question 7): fields stay grey, not inverse |
| **Key field** | A field in Data style, hidden by default, with show, paste and Test (FR-2.4) |
| **Chip field** | For lists such as roles and skills. Chosen items sit above the field as 36px nested pills, each with a remove button. Enter or a comma adds an item. Under the help line, "Ideas:" and nested pills with a plus icon add an example with one tap (FR-3.4) |
| **Select** | `components/Select.tsx`: shadcn's Select pattern on Base UI (`@base-ui/react`), because a native select's open list is drawn by the browser and can't take Ink. The button is a field (`min-h-10 rounded-pill bg-card-nested`) with a chevron in `ink-2`. The list is a float below it, at least as wide as the button: 40px pill rows, the highlighted row one step on the fill ladder, the selected row inverse with a check. Arrows, a letter to jump, Enter and Escape work; focus returns to the button. Inside `CSPProvider disableStyleElements`, so it adds no `<style>` element |
| **Checkbox** | `components/Checkbox.tsx`; never a native-looking `<input type="checkbox">`. The reference's box, drawn as an icon: an empty rounded square at icon stroke weight (1.75) in `ink-2`, or an inverse filled square with a tick in `inverse-foreground`, both 20px with 5px corners. It is a glyph, not a border. The real input lies on top of it, see-through, so the label, Space and screen readers work as before and the focus ring follows the 5px corners. Controlled only: the glyph follows `checked`. Enter does nothing on it, inside a form too (Chrome would submit the form and leave the box as it was); Space ticks it. In forced colours the browser's own box comes back and the glyph is hidden, so the system colours draw both states. No disabled look yet: `disabled` is not accepted until one is designed |
| **Accept / Undo** (CV half, not built) | A checkbox labelled "Accept" on each change row, as the reference's "Done". Unticking it is undo. |
| **Touch level** (CV half, not built) | A two-option pill tab: "Choose and order" / "Also reword". One line under it says what the choice allows. |
| **Page budget** (CV half, not built) | A two-option pill tab: "1 page" / "2 pages". |

**Focus.** Every focusable control shows a 2px ring with a 2px gap: black in light, white in dark, white on the rail and inside any inverse surface, black inside any tint. It appears only for keyboard focus.

**A held key.** Enter held down presses a button once. The repeats do nothing, so a focus that moves to the next button after an action never presses that one too.

**A question inside the page** (not a dialog), such as the one before a page address or a CV is sent: the focus goes to the question itself, never to one of its buttons. A dialog starts on the safe choice; here a second press of the key that opened the question would then turn it down unread.

**A question's yes** takes no press in its first 0.6 seconds, inside the page or in a dialog, when it sends, changes or deletes something: a double click or a double tap can land on it. Nothing is shown for a press that came too soon, and the next one counts. Cancel, Escape and the backdrop work at once, except for the second press of a double click (below).

**A double click never presses what slid under it.** When a press changes what stands under the pointer (a row goes and the next takes its place, a dialog or a list of options opens or closes, a button becomes another), a second press there within 0.6 seconds and 24px does nothing: no click and no focus, on any control. The same button pressed twice, a neighbour that was there before, and the page's own scrollbar work as ever. So an X that removes with no Undo never takes two, and someone who clears a list quickly presses once in 0.6 seconds.

**What a press says** stands right beside what takes the focus after it, and both are on the screen: above the card or the row that took the place of the one that went, under the heading of the part it was pressed in, in the card of the skill it is about. A line at the top of the page or at the end of a card is off the screen on a phone. When nothing is left to stand beside, it is said at the top.

**A press never drops the focus.** A button that goes off while its change is saved has the focus again once it works. When it is gone, or stays off, the title of its card takes the focus, or the line that says what was done. When something was removed from a list for good, the words of the next one take it, never the next one's X: a second press would remove that one too. A chip does the same; an example that became one gives it to the next example, since an X takes a chip off again. A lead moved on the Board gives it to the tile at its place in the same column, the one above for the last, else to the column's heading: whoever goes down a column goes on there, and on a phone the other columns stand far below. The applications board follows its tile instead: there one application is moved along. A focus the user moved in the meantime stays where they put it.

**A form that closes stands still while it is being saved.** What is saved is what it held at the press. Until the save is done its fields can be read and not changed, its menus, checkboxes and chips do nothing, and Cancel is off with Save, since what is being saved can't be taken back. The focus and the caret stay. So nothing is typed into a form that is about to go. A form that stays open (the person, the profile) works meanwhile, and what is typed then is unsaved.

**A field is emptied only of what was sent.** A field that is cleared once its words are saved (a skill, a word to avoid, a quote to mark, a key) works meanwhile. What was typed in it since stays.

**A late answer never takes the user back.** A key test takes seconds, and scrolling on meanwhile is the normal thing to do. The focus and the page move only while the press they answer is the last thing the user did. When they scrolled on and the place of the press has left the screen, the focus has its place again and the page stays still. When they pressed or went to something in another card, nothing moves. What was said is drawn, and read out, in every case.

### Pieces

| Piece | Spec |
|---|---|
| **Icon tile** | A 36px squircle holding one 18px icon. Plain: `bg-card-nested`. With a meaning: the tint's deep step |
| **Eyebrow** | Eyebrow style in `ink-2`: the name of a group inside a card |
| **Readout pill** | `min-h-8 rounded-pill bg-card-nested px-3`, Readout style, with an optional signal dot: `HUNTING…`, `HUNTED 08:12` |
| **Signal dot** | `size-2 rounded-full bg-signal`, always beside a number or a label |
| **Tag** | `min-h-7 rounded-pill bg-card-nested px-3`, Small style. For the soft signals in FRD §9.2 |
| **Unverified tag** | A tag in `ink-2` that starts with the hollow circle. For `pay-unknown`, `visa-unknown`, `guess-only`, "age unknown" and "reactions unknown" |
| **Stat pill** | A nested pill, 48px tall: an icon in a 36px ground-coloured circle, then the value in Body strong over its name in Small. Example: "4h old" over "Posted" |
| **Row** | A pill, 52px tall: a 40px circle holding an icon or a letter, then Body strong over a Readout. Picked: the whole row turns inverse. Used for the Day card's groups and the provider list |
| **Banner** | 20px corners. Plain: nested. Warning: peach. Failure: rose. An icon tile, one sentence, and its buttons |
| **Empty state** | A centred card, 360px at most: a 48px tile with the hollow circle, a card title, one line of help, one button |
| **Dialog** | A float with 20px corners and 20px padding, on the scrim. Focus starts on the safe choice |
| **Side panel** | A float, 480px wide, sliding in from the right. Escape or a click on the scrim closes it |
| **Confirm dialog** | `components/ConfirmDialog.tsx`, asked through `askConfirm` in `app/confirm.ts`; never `window.confirm`. A native `<dialog>` opened with `showModal()`, so it sits on top of any other open modal (a confirm from the side panel). An `on-float` card, 440px at most, `rounded-card`, `p-5`: a title in Card title, the screen's own sentence in Body (it scrolls inside the dialog when long; the buttons never leave the screen), then Cancel (secondary) and the verb (destructive in rose for what can't be undone, else primary). It grows from the control that asked and shrinks back into it, with `DIALOG_SPRING` (Motion Garden's grow-dialog motion); under reduced motion it neither grows nor shrinks. It closes the moment the user decides, so the page takes clicks and keys again at once; the shrink is drawn by a copy in the top layer that takes no clicks or focus and is hidden from screen readers. The focus starts on Cancel and goes back to the control that asked. Cancel, Escape, a click on the scrim, leaving the screen: all mean no. One at a time. Unsaved words use the same dialog (`askLeave`): title "Unsaved changes", the screen's own sentence, "Keep editing" for the no and "Leave" in rose, or "Discard" where the user pressed a form's own Cancel. A link grows it from the rail item; Back and Forward pop it plainly |
| **Toast** | An inverse floating pill at the bottom centre (`on-inverse shadow-float`): black in light, white in dark. The message, an Undo button and a close button. It stays 10 seconds (FR-6.13). It is inverse so a 10-second chance to undo is the strongest thing on the Board. It is not a card, so it doesn't count against "one inverse card per screen" |
| **Page scrollbar** | `app/scrollbar.ts`. The native page scrollbar is hidden, so there is no gutter and nothing jumps sideways. A 4px `ink-3` pill thumb lies over the right edge in a 12px strip. It fades in while the page scrolls and out 0.9 seconds after. With a mouse it also wakes at the edge, widens to 6px in `ink-2`, can be dragged, and a click on the strip jumps there. On touch it only shows where you are. Hidden from assistive tech: keyboard and wheel scrolling are the browser's own. Script sets only `--thumb-h` and `--thumb-y` |
| **Inner scrollbars** | CSS only, in `styles/global.css`: every scroll area inside the page (a dropdown, the rail, the side panel, a dialog, a text box, a wide report) gets a 4px pill thumb 3px from the edge in a 10px strip, in the `ink-3` of the surface it sits on, `ink-2` on hover. No track and no arrow buttons, and the thumb stops 16px short of each end, so it stays inside a 28px corner. It is always shown, not faded, since it is the only sign a dropdown scrolls. A row that scrolls sideways is the exception (Sideways scrollbars, below). Chromium and Safari draw it from the `::-webkit-scrollbar` rules; Firefox gets `scrollbar-width: thin` in the same colour. In forced colours the browser's own bar stays. Contrast as a control, at 3:1 or more on every surface: `ink-3` on float 3.95 light and 3.84 dark, on a card 3.59 and 4.29, on nested 3.25 and 3.84, on inverse 4.89 and 3.95, on the rail 10.02 and 9.39, on a tint 7.09. Checked in Chrome, and in Playwright's Firefox and WebKit builds; not run in branded Firefox or Safari. A row that hides its bar on purpose (Today's groups) keeps it hidden: Tailwind's utilities layer comes after base |
| **Sideways scrollbars** | A row that scrolls sideways (the Board's and Applications' status columns from 768px) hides its thumb like the page scrollbar: none at rest, `ink-3` while the row scrolls, then a 400ms fade 0.9 seconds after the last scroll. Hovering the hidden thumb still shows it in `ink-2`, so a mouse can find it and drag it. While the pointer is over the row, the mouse wheel scrolls it sideways and stays with it at either end, so reaching the edge never scrolls the page; `overscroll-x-contain` does the same for a touchpad and Shift + wheel. Built as the borderless-ui skill ships it: a `scroll-x` class whose thumb colour is a registered `--scroll-x-thumb` (so it fades rather than flips), and a `useSidewaysScroll()` hook that only sets `data-scrolling`. No fade under reduced motion; the browser's own bar in forced colours. **Not built here yet:** the Board and Applications columns still show the always-on inner bar |
| **Save bar** | A floating pill that stays at the bottom of the Profile form: the save state in words, then the main action. A failed save starts with the cross |
| **Strength mark** (CV half) | A 36px squircle tile (20px inside a compact row) holding one black icon. Backed: `bg-tint-lime-deep`, check. Partly: `bg-tint-peach-deep`, half circle. Gap: `bg-card-nested`, hollow circle. Not decided (facts are linked and the user has not said how well): `bg-card-nested`, dashed circle. Always with its word for screen readers; where the same word stands in text right beside the tile, the tile is hidden from them so it is read once. The mark is the user's on a requirement, never the app's. |
| **Kind tag** (CV half, not built) | Eyebrow style, no fill: `MUST`, `NICE`, `DUTY`. |
| **Source badge** (CV half, not built) | `h-6 rounded-pill bg-card-nested px-2.5`, Readout style: `PORTFOLIO`, `CV`, `PROFILE`, `SELF`. A fact with a proof link adds a small link icon. `SELF` with no proof adds the hollow circle and the words "No proof". |
| **Skill chip** (CV half, not built) | `h-7 rounded-pill px-3`, Button style at 12px. Backed by a fact: `bg-tint-lime`. Listed with no fact: `bg-card-nested` with the hollow circle. A skill the job names sorts first and carries a small black dot. |
| **Coverage readout** (CV half, not built) | `6 OF 8 MUSTS BACKED · 1 PARTLY · 1 GAP`, Readout style, tabular. Under it, one small rounded square per requirement in list order: lime, peach, or grey. No percent. |
| **Change count** (CV half, not built) | `7 OF 22 LINES CHANGED · 4 SHOWN · 2 MOVED · 1 REWORDED`, Readout style. |
| **Status chip** (CV half, not built) | `h-7 rounded-pill px-3`, Readout style, on `bg-card-nested`, with a leading glyph. `draft`: hollow circle. `ready`: filled circle. `applied`: arrow. `reply`, `interview`, `offer`: check. Closed statuses (`rejected`, `no-reply`, `withdrawn`, `skipped`): a dash, text in `ink-2`. No status is tinted. |
| **Eyebrow and title** (CV half, not built) | The application's number as an eyebrow (`APPLICATION 014`) over the title in Title style. This replaces any ruled header. |
| **Reason line** (built) | One line of Small text under anything the app refused or flagged, starting with the cause: "250 is not in any source fact." A refusal that answers a button is announced as an alert. In the fact bank, when the focus has fallen to the page as the line appears, the line takes it: a change drawn at once and taken back when it can't be saved took the control that was used with it, or the button went disabled while the change ran and dropped the focus. It never moves a focus that is somewhere. Every suggestion, skills, links and details card on Import keeps its line when the user goes to another Bank tab and comes back, and shows one that came while they were away: drawn again then, the old line takes no focus. It goes when the user changes something on the card. |

### Product components: the hunt half (built)

**Contact label** (FR-5.3). A 24px pill in Readout style with a 13px mark and the word. The word is never hidden.

| Label | Fill | Mark | Beside it |
|---|---|---|---|
| Published | Lime | Check | A link to the page it was found on |
| Pattern | Peach | Half circle | The example it was built from, and "Verify before sending" |
| Guess | Nested, text in `ink-2` | Hollow circle | "Verify before sending" |

**Lead tile.** A 44px squircle with the company's first letter in Card title style. The app never loads a logo.

| Lead | Tile |
|---|---|
| Fresh post, age known | Nested, with the signal dot on its corner: hours matter |
| Funding round, community thread | Nested |
| Follow-up due | The deep peach tint |
| Age unknown | Nested, no dot: nothing was checked |

The tile never stands alone. The age is always written beside it ("4h old", "round 4 days ago"), and the tile is hidden from screen readers. Dawn drew a ring that drained with the lead's window. Ink has no rings and no gauges, so the age is a number.

**Tier chip** (FRD §9.3). A 24px circle with the letter, labelled "Tier A" for screen readers. It uses the grey ladder, with no hue.

| Tier | Fill | Letter |
|---|---|---|
| A | Inverse | Inverse text |
| B | Nested | Ink |
| C | None | `ink-2` |

**Lead card** (FR-6.2). A plain card. From top to bottom:

1. **Header:** the lead tile, the company name in Card title, what they do in Body, one Small line on why it is here (FRD §9.4), then the tier chip.
2. **Facts:** stat pills that wrap. Age, reactions, round, role, location. An unknown value is an unverified tag.
3. **Signals:** tags and unverified tags, under the eyebrow THINGS TO KNOW.
4. **Fit:** one Body line, under WHY IT FITS.
5. **People:** one ground-coloured block per person. Name and role, the address in Data style with its contact label, then Copy and Open mail app as icon buttons, then Mark as emailed. A marked person shows a check and "Emailed Nov 22". The eyebrow row ends with a readout: `1 OF 3 EMAILED` (FR-6.10).
6. **Hooks:** 1 to 3 nested blocks with 12px corners, each with its source link. Never editable, never drafted into an email.
7. **Sources:** links in Small.
8. **Notes:** a text area, saved as you type (FR-6.7).

When a post asked for a DM or a form, that method appears as a second line under the email, labelled "What the post asked for" (FR-5.6).

**Board tile.** A ground-coloured block with 12px corners inside the column's card: the company as a link-like button, the role in Small, the tier chip, `1 OF 3 EMAILED` as a readout, and a "Move to" menu. On wide screens it can be dragged, and the column under it turns lilac.

**Day card.** The one inverse card on Today. A card title and a readout pill (`HUNTING…` with the pulsing dot, `HUNTED 08:12`, or `NOT RUN TODAY`). The count as a Numeral ("6 of 20") over one Small line, then one small rounded square for each person in the day's target: filled for each one emailed. Then the groups as rows, the picked one inverse. The Follow-ups group carries a peach circle, because a follow-up is due. Then the main action, and one line on why it is off or what it will cost.

**Hunt steps** (FR-4.10). A plain card. Each step has a 32px circle: done is deep lime with a check, failed is deep rose with a cross, running is the pulsing signal dot, waiting is the hollow circle, skipped is a dash. Counts and skip reasons are readout pills. Below: `KEPT 14 · DROPPED 31` and a Cancel button. The list is a live region, so screen readers hear each step.

**Draft check row** (FR-7.1). A block with 12px corners, filled by its result: lime with a check when it passed, peach with the warning triangle when it found a problem, nested with the hollow circle when it needs the AI key or a lead. The problem is given by line. The draft is never rewritten.

**Provider row.** A row with the provider's first letter. The picked one turns inverse. A provider that is not offered yet is at 45% opacity and says why.

**Key saved chip.** A lime readout pill with a check, on the key card: the key was tested before it was saved.

### Product components: the CV half (not built)

**Job card.** The reference's black feature card. `rounded-card bg-inverse p-5 text-inverse-foreground`. Company in Card title, role under it, then the coverage as a Numeral and a line: "6" and "of 8 musts backed". It never shows a percent. In dark it is the one white card on the screen.

**Requirement card.** The reference's class card. `rounded-card p-4`, filled by strength: `bg-tint-lime`, `bg-tint-peach`, or `bg-card` for a gap. Left: the label in Body, and under it the kind tag and a count ("2 facts"). Right: the strength mark tile. Selected: the card turns inverse and its tile keeps its tint, so the strength stays readable. Expanded: the exact quote from the post in Small text inside a nested tile (`bg-card-nested`, or the tint's deep step on a tinted card), and a "Show in post" link. A requirement the guard could not confirm never appears here: it is in the "could not confirm" list (FR-15.6).

**Skills gap card** (FR-13.7, built in part). A plain card after the evidence, read only. A readout of counts (`3 in your requirements · 4 also matched in the post · 1 listed, no proof`), then up to three groups, each with its heading only when it holds a row: "In your requirements"; "Also matched in the post", with a "Not checked" pill (hollow circle) beside its heading; and "Requirements that name none of your skills", the labels of marked requirements that name no skill in the bank. Each row is a ground-coloured block with 12px corners: the bank's skill name in Body strong (in the first group, the kinds of requirement that name it in Small under it), and on the right its facts in one of three states: a readout count ("2 facts"), the "Listed, no proof" pill (hollow dashed circle), or "1 fact, marked not for CVs" in Small (the readout's capitals would turn "CVs" into "CVS"). No row is tinted: having facts is not a strength, and only the user sets one. No percent, no ring. The page groups (on the page, one click to show) come with the CV version.

**Proposed CV card** (FR-14.2 to FR-14.5, read only). A plain card after the skills gap card: what the app would put on a CV for this job, from the bank and the evidence as they are now. It holds no button and nothing to focus; this card saves nothing (the Saved CV card under it does), and no page is drawn (there is no template yet), which its intro and one line in `ink-2` say. A readout of counts (`9 lines · 2 of 3 roles in full · 1 project · 6 skills`). Then, only when they apply, one line each: nothing is linked yet, so this is the whole bank; how many lines have a link not judged yet, with the compact "Not decided" strength mark before it; how many lines can't be shown. Then one ground-coloured block with 12px corners, the CV so far, top to bottom: Headline, then the sections in the order the version lists them (Summary, Experience, Projects, Skills, then education and awards, unless the version orders them otherwise), each under a Body strong heading; a Summary or Skills section with nothing in it keeps its heading and its "none" sentence at its usual place; Projects stand above Experience when the version puts them there, with one line in `ink-2` saying why. A role is its title and employer in Body and its dates in Small; a role nothing was picked for says "One line: no fact picked for this job". Each line of a role or a project is a card-coloured row with 12px corners: the fact's own words in Body, "Always show" in Small when that is why it is there, then one row in Small per requirement the fact is linked to: the compact strength mark, then the requirement's kind and label, then the user's mark on that requirement in words ("You marked it backed", "You marked it partly backed", "Not decided yet"). The requirement comes first and the mark is said as the user's, so no row reads as the app saying this fact backs it. A line linked to nothing says "Linked to no requirement", except when nothing is linked at all. The strength tiles are the only tints on the card: lime only for a requirement the user marked backed, peach only for partly. Skills are plain card-coloured pills in the version's order, by the same rule as the skills gap card: having facts is not a strength. A skill shown in the job's spelling is followed by the bank's name in `ink-2`. One line in `ink-2` counts the education entries and awards, which print as the bank holds them. Under the block, "Skills not shown" lists the bank's skills with no fact a CV can use, with one line saying what to do. No percent, no ring.

**Saved CV card** (FR-14.1). A plain card after the Proposed CV card: the CV kept for this application. A Card title, an intro in `ink-2`, then one of three bodies. Nothing saved: one line in `ink-2`, and one Primary button, "Save this proposed CV", only when there is a proposal to save. A saved CV the app can't read: a peach banner with the triangle mark that says so, and no button. A saved CV: the Proposed CV card's readout of counts; then the change count (FR-14.10) as a second readout, `12 of 22 master lines shown · 3 in sections not on this CV · 2 in reworded or typed lines · 5 left out · 2 moved`, each part after the first only when above zero, with one line in `ink-2` under it, "Your master CV holds every fact a CV may use." (both only while the bank holds a fact a CV may use); one line in `ink-2` with the day it was made from the fact bank; one line in `ink-2` for each section the saved CV doesn't list that holds something, "Not on this CV: Projects, 3 lines." (no tint: it is a fact about the CV, not a state to check); then, only when they apply, one line each: how many lines have a link not judged yet, with the compact "Not decided" strength mark before it; how many lines can't be shown; how many roles or projects can't be shown. A peach banner with the triangle mark says how many things don't fit the fact bank as it is now, and to check first. With none, nothing is said: no word and no lime on this card says a saved CV is sound. Then the same ground-coloured block as the Proposed CV card, from one drawing, so a saved CV reads like the proposal it came from. It draws only the sections the saved CV lists, in its order; education and awards are one sentence where the CV lists them next to each other, else one each at its own place. A skill the bank holds no fact a CV may use for says "Listed, no proof" (or how many of its facts are marked not for CVs) in `ink-2`, the Skills card's own words. It has its own short words where the proposal gives reasons ("One line: employer, title and dates", "Projects come first."). A reworded line says "Reworded. Not checked." in Small with the hollow circle and no tint; a line or a summary the file marks as the user's says "Marked as your own words." in Small. Under the block, one line when the saved CV holds things the app can't make yet, naming them, and one line saying whether the proposal above makes the same CV or a different one, with no cause. Under the CV block, one row of Secondary buttons, in both modes, each only when it applies: "Start again from the proposal…" when the proposal makes a different CV, and "Back to the master CV…" when the saved CV is not the master. Each opens the Confirm dialog in the plain tone, since each can be undone (the owner's choice): "Start again from the proposal?" ("Your saved CV, made on <date>, is replaced by the proposal as it is now.") or "Go back to your master CV?" ("Your master CV holds every fact a CV may use. Now: <the card's change line>."), then what changes by kind ("This changes the headline and the skills." and "3 lines taken off (1 of them in sections not on this CV), 5 put on.", each count only above zero), then "You can undo it for 10 seconds after."; the verbs "Start again" and "Go back", and "Keep my CV". The sentence is worked out again when the yes is given, and asked again when it changed. After either, the Undo row (below) says "Started again from the proposal." or "Back to your master CV." and its Undo takes the focus; Escape or its X sends the focus to the card title. After the first Save the card title takes the focus, and a plain banner with the check mark says "Saved." (no Undo: there is nothing to put back); a save that wrote nothing says why in a Reason line right under the button that was pressed. What the banner and the Undo row say is read out from one status line at the top of the card, always there and never drawn. The buttons are never disabled. No percent, no ring.

**Saved CV card, edit mode** (FR-14.4, FR-14.5, FR-14.11, FR-16.3, FR-16.5). A Secondary "Edit" button with the pencil under the counts turns it on, and "Done" with the check turns it off. Above the CV block, a "Sections" block (a Body strong heading): one ground-coloured row with 12px corners per section the saved CV lists, in its order, each with its name, its up and down arrows and "Hide"; a listed section that prints nothing says why in `ink-2`: Education and Awards, which print what the bank holds, say "Prints nothing now: your fact bank has none."; Experience and Projects, which print what this CV holds, say "Prints nothing now: nothing on this CV to show."; and "How I work" says "Kept as it is. This app doesn't show it yet." with no control. After them, each section not on the CV that holds something, saying "Not on this CV", with a "Show" button with the plus. The CV block stays one drawing, with controls added in its own flow:
- Under the headline: a Select of the bank's headlines and "No headline", its current one first (a headline the bank no longer holds is said so, "(no longer in your fact bank)"). Under the summary: a Select of the summaries the bank can put on a CV and "No summary", or, for a summary holding its own text, one line saying it is kept.
- Under each line: icon buttons "Move up" and "Move down", a "Hide" button with the crossed eye, and "Swap for…" (the Select, the same role's or project's facts a CV may use that the CV doesn't hold).
- Under each role: "One line only" and "Take off this CV". Under each project: its own up and down arrows and "Take off this CV".
- Under a role or project, when it has facts the CV doesn't hold: a card-coloured block "Not on this CV" with each fact and a "Show" button with the plus.
- A role shown as one line that still holds lines (only a file gives one) says "Holds 2 lines that aren't shown.".
- A line that can't be shown has its own card-coloured row, "A line that can't be shown", with Hide.
- Skills are drawn as card-coloured rows (pills outside edit mode, so each has room for its controls): its words, then its up and down arrows, "Hide", and "Show as" (the Select of its other names in the bank, with the words "Show as" in `ink-2` Small beside it, since the trigger shows only the current spelling).
- Under the block: "No longer in your fact bank" (each id in the data face, with "Take off this CV"), "Roles not on this CV" (each with "Put on as one line"), "Projects not on this CV" (each with its facts to show) and "Skills not on this CV" (each with "Add", and the Skills card's "Listed, no proof" or its not-for-CVs count in `ink-2`). While Experience, Projects or Skills is not on the CV and holds something, its list is replaced by one line in `ink-2`, "Show Projects first to add to it.": a section comes back only by its own Show, never as a side effect.
Only controls whose change would be saved are shown, and a change that would make the same CV (a move between two equal items, which only a file gives) is not offered. Where a part's own wording or unknown data stops a change, one line in `ink-2` says so instead: "Your own words: kept as they are." for a line or summary the user typed, "Reworded: kept as it is." for a reword (a reword is never called the user's own words), "This summary holds its own text: kept as it is." for text beside a bank summary, and "Holds data this app doesn't know: kept as it is.".
Every control's accessible name says what it acts on, its visible word first ("Hide: Built the berth map…", "Move up: Projects"), with the line's words cut at 80 characters in the name only; an icon button's tooltip stays its own word. Rows of lines that can't be shown under one entry are told apart by place ("Hide: a line that can't be shown, 2 of 3").
Each change is saved at once. Then the Undo row shows in the card's flow, directly above the Sections block (outside edit mode, above the CV block): the undo toast's inverse pill, without its shadow, saying what happened ("Line hidden.", "Projects hidden. What it holds is kept, under “Not on this CV”."), with "Undo" and the X. It stays 10 seconds, and the time holds while the pointer or the focus is on it. After a change, the focus goes to its Undo button, except after an Up or Down of a line, a section or a skill, where it stays on that arrow in the item's new place (or the other arrow at the edge). Escape or the X sends the focus to the part the change touched, or to the Sections heading after a section was hidden or moved; Undo says "Undone.". The row shows in both modes, since Start again and Back to the master CV have it too. A newer change, an edit or one of those two, takes the row, and Done or leaving ends it. A change that wrote nothing says why in a Reason line in the row it was pressed in. The row is found by what it holds, never by its place: the refusal comes when another tab changed the CV, and by then the row can stand elsewhere. When no row holds it any more, the line stands under the card title, and so does the one for an Undo, whose own row has gone. None of these takes the focus or the page from a user who went on while the change was being saved (Focus, above). When another tab moves the row later, the line goes along in silence: it moves only a focus that still waits on what was pressed, and it is not read out again.

**Knockout card.** Sits above the requirements. One card per knockout, filled by its reading: lime ("Fine"), peach ("Check this"), rose ("Likely blocked"). The fill follows the user's own reading when they have set one, else the app's; both are written on the card ("The app: …", "You: …"), so a lime card always says whose "Fine" it is: the app never reads a knockout as fine. It holds the app's reading in Body ("Asks for 4 hours overlap with Pacific Time"), the quote in Small, and the bank's value beside it. A rose card has two quiet buttons: "Skip this job" and "Go on anyway" (FR-13.1).

**The page.** The PDF, drawn with the PDF reader so the app knows where each line sits. A transparent layer above it draws:

- hover: a lilac band at 50% behind the line
- selection: a full lilac band behind the line, with 4px rounded ends, like the reference's range across calendar days
- changed in this version: a small lilac dot in the left margin, outside the text
- hidden by this version: nothing on the page, only a row in Changes

Clicking a line selects it. The page is never edited by typing on it: edits happen in the inspector, so every edit passes through the guard (FR-15.8). Page breaks show as a 16px gap of well colour between sheets.

**Fact card.** `rounded-card bg-card p-4`. The fact's text in Body, whole. Under it: skill chips, the source badge, the proof link (with its address shown), and flags. Numbers in the text are set in Cascadia Code so they stand out for checking. In the inspector, a fact that is on the page is `bg-tint-lime` with a check tile; one in the bank and hidden is `bg-card` with a hollow circle tile. "Show" or "Hide" is the quiet button.

**Change row.** The reference's task row. A 40px circle on the left, lilac for a reword and grey for the rest, holding an icon for the kind (shown, hidden, moved, reworded). Then the line in Body, a meta line in Small (`REWORDED · Acme`), and the Accept checkbox on the right. A reworded row opens to show the master wording and the new wording stacked, word by word: removed words are struck through in `ink-2`, added words sit on a `bg-tint-lilac-deep` highlight with rounded ends (FR-16.4). Strike and highlight shape carry the meaning, so it reads without colour.

**Conflict card.** `rounded-card bg-tint-peach p-4`. Two nested tiles side by side, one per source, each with the value in Cascadia Code, its source badge and its file. One radio per tile and a third option: "Neither, I'll type it". Nothing is preselected (FR-11.7). The picked tile turns inverse. When a pick can't be saved, the card stays as the user left it, the pick and any typed value included, with the reason line under it. Once a pick is saved the card is gone for the session: it shows again only when its values are no longer the ones it held then (a source or the bank gives a new one, or a source no longer gives one). No card is drawn for a conflict while its pick is being saved.

**Check row.** A card filled by result: lime (pass), peach (warn), rose (fail), with the mark tile, the check's name, the result in one line, and "Show me". Fails are listed first. A waived fail returns to `bg-card` and shows "Waived" with the reason and time.

**Parsed view.** The text the parser read from the PDF, in Data style on a `bg-card` card with 20px corners, with line numbers in `ink-3`. A line that fails a check sits on a `bg-tint-rose` band with the reason below it. A toggle shows it beside the page, so the user can read the two against each other (FR-17.8).

**Guard list.** Opens from the `DROPPED` chip. Each item is a `bg-card` card: what the model suggested, the rule it broke (numbers, names, ids, quote), and the reason line. Read only. It exists so that a real miss can be fixed in the bank, for example by adding an alias.

**Application card.** `rounded-card bg-card p-4`. Company in Card title and role in Body, the status chip, the coverage readout, the touch level and date in Readout style, the next action. Hover: `bg-card-nested`. Focus: the ring on the whole card.

**Person card.** The reference's profile card. `rounded-card bg-card p-5`, centred: a 72px inverse squircle with the initials in Numeral style, the name in Card title, the headline in Small, three circular icon buttons for the links. No photo (NFR-2).

**What is sent.** Before the first model call in an application, a small dialog names the provider and lists what will be sent (FR-2.8).

## The CV page (not built)

This is the template that prints. It follows the parse findings in [RESEARCH.md](RESEARCH.md) §2, and every rule here is checked by FR-17.2. It follows the app's look: black on white, and no lines.

### Layout

| Part | Rule |
|---|---|
| Size | A4 by default, Letter as an option (FR-10.6) |
| Margins | 14mm sides, 12mm top and bottom |
| Columns | One. No tables, no text boxes, no sidebars, no header or footer regions. |
| Font | One family, weights 400 and 600. Mozilla Text is the first to try; the spike decides (FRD §19, question 6). |
| Colour | `paper-ink` (`#000000`) for text, `paper-meta` (`#555555`) for dates and stack lines. Nothing else. |
| Lines | **None.** No rule under a heading, no divider between roles, no underline on links. |
| Images, icons | None |

### Type on the page

| Element | Size | Weight | Notes |
|---|---|---|---|
| Name | 20pt | 600 | |
| Headline | 11pt | 400 | From the bank's allowed headlines |
| Contact line | 9.5pt | 400 | Email, phone, place and time zone, separated by a middle dot with spaces |
| Links line | 9.5pt | 400 | Addresses printed as text: `github.com/example`. Each is also a live link. |
| Section heading | 11pt | 600 | A plain word: Experience, Projects, Skills, Education. 14pt of space above, 4pt below. Its weight and the space set it apart. |
| Role line | 10pt | 600 employer, 400 title | Dates on the same line, right-aligned, tabular, in `paper-meta` |
| Stack line | 9.5pt | 400 | `paper-meta`. The role's main tools. |
| Bullet | 10pt | 400 | A real bullet character, then the text. Line height 1.35. |

### Rules that protect the text layer

1. **No letter-spacing, anywhere.** With it on headings, one parser reads them as `E X P E R I E N C E` (RESEARCH §2.2).
2. **No hyphenation.** Words never break across lines.
3. **Every address is printed as text,** not hidden behind a word.
4. **Reading order equals visual order.** The date sits on the role line and must come out on that line.
5. **No justified text.** Left-aligned, ragged right.
6. **Limits the app never crosses to make content fit** (FR-14.8): body text 9.5pt, margins 10mm, line height 1.3. When the content is too long, the app cuts lines. It does not squeeze them.

### Section order

Default: header, summary, experience, projects, skills, education, awards, "How I work". The order is a choice per version (FR-14.3). A role in "line" mode prints as one line: employer, title, dates.

## Do's and Don'ts

**Do**

- Tell cards apart by fill. Reach for `bg-card` first.
- Keep one main action per view, and give it a verb.
- Give every tint its mark and its word.
- Write the number next to every count, and the reason next to anything the app refused, dropped or flagged.
- Separate with space first, then with a fill.
- Put a visible label on every rail item and every field.
- Set addresses and other real data in the mono face.
- Keep the last good CV page on screen while the next one renders.
- Check every screen in light and dark, at 1280px and at 360px, and at the largest text size.

**Don't**

- Don't draw a line: no `border`, `ring-1`, `divide-*`, `outline` (except focus), `<hr>`, dashed outline or 1px rule, in any state, in either theme, or in the PDF.
- Don't use a grey that is not in the roles table.
- Don't soften the black or the white. No `#111`, no `#FAFAFA` as ground or ink.
- Don't show a ring, a percent, a gauge, a grade or the words "ATS score" (FRD D19).
- Don't use a tint for anything but its meaning, and don't colour text.
- Don't tint something that was not checked, or a closed lead or application.
- Don't put a shadow on a card.
- Don't put a second inverse card on a screen.
- Don't load fonts, icons, logos, avatars or images from another site (NFR-2). Don't show company logos or people's photos, even if a page offers them.
- Don't style a hook like an input. Hooks are facts to read, and the app never writes the email (FRD §4).
- Don't truncate a fact where it is being checked.
- Don't animate the CV page's content. A CV that moves is a CV nobody trusts.
- Don't print a tint, an icon or an image in the PDF.
- Don't add a banner asking for an AI key.
- Don't set an inline style. The style policy has no `'unsafe-inline'`.

## Motion

The house constants, in `app/motion.ts`:

| Constant | Value | Used for |
|---|---|---|
| `TAB_SPRING` | `{ type: "spring", stiffness: 350, damping: 30 }` | The inverse pill in the rail and the bottom bar. Later: every pill tab row, and the lilac band moving between lines on the CV page |
| `DIALOG_SPRING` | `{ type: "spring", stiffness: 320, damping: 34, mass: 0.8 }` | Dialogs growing from their trigger: the confirm dialog |
| `BANNER_SPRING` | `{ type: "spring", stiffness: 420, damping: 34 }` | Toasts (not used yet) |
| `EASE_OUT` | `[0.22, 1, 0.36, 1]` | Entrances, popovers. The same curve as `ease-out-quint` in the CSS |

What moves today:

- **The rail pill slides** to the picked item with `TAB_SPRING`.
- **Selection is a fill change.** A row or pill turning inverse changes its fill and text over 150ms. It does not move.
- **Hover is a fill step.** Press: scale 0.98 on pills, 0.95 on circles.
- **The side panel** slides 24px from the right while fading in, over 320ms.
- **The signal dot** pulses (opacity 1 to 0.4 and back, every 2 seconds) only while a hunt runs.

For the CV half, when it is built:

- **The band travels.** When selection moves, the lilac band slides to the new lines with `TAB_SPRING`. It shows which lines answer which requirement.
- **The page swaps, it does not animate.** A new render replaces the old one with a 120ms cross-fade at most. Lines do not slide.
- **Change rows** collapse over 150ms when accepted.

**Reduced motion has three layers:** a CSS backstop that clamps every animation and transition to about 1ms under `prefers-reduced-motion: reduce`; `<MotionConfig reducedMotion="user">` around the app; and, once FR-10.8 is built, the app's own setting. Motion loads after the first paint (`LazyMotion`), so until it arrives the pill moves without sliding.

## Icons, imagery and illustration

- **Icons:** `lucide-react` only, imported one by one, drawn in the ink colour at a 1.75px stroke. 18px in tiles, circles and the rail, 16px in buttons, 13 to 14px in tags and labels. Every icon in the rail and in a button has a text label or an accessible name.
- **The three marks:** check (confirmed), half circle (check first), hollow circle (not checked). The cross and the warning triangle mark failures and warnings.
- **Icons that carry meaning sit in tiles.** The tile's fill carries the tint.
- **No imagery.** No photos, no illustrations, no logos fetched from other sites (NFR-2). A company is its name in text and its first letter in a tile. A person is a name, and in the Bank a monogram.

## Tokens as CSS

`styles/tokens.css` holds the values. It is a copy of this block: change it here first.

```css
/*
 * The Ink tokens, copied from DESIGN.md ("Tokens as CSS"). DESIGN.md is the
 * source: change a value there first, then here. Components read these tokens
 * and never hold a colour value of their own.
 *
 * `data-theme` on <html> is `light`, `dark` or absent (follow the system).
 */

:root {
  color-scheme: light;

  /* The white palette and the black palette. Each theme uses one as its base
     and the other inside inverse surfaces (see the scopes in global.css). */
  --w-background: #ffffff;
  --w-card: #f4f4f4;
  --w-card-nested: #e9e9e9;
  --w-foreground: #000000;
  --w-ink-2: #555555; /* 7.46 on background, 6.78 on card, 6.14 on nested */
  --w-ink-3: #808080; /* 3.95 / 3.59 / 3.25: meta and placeholders only */

  --k-background: #000000;
  --k-card: #141414;
  --k-card-nested: #1f1f1f;
  --k-foreground: #ffffff;
  --k-ink-2: #ababab; /* 9.14 on background, 8.02 on card, 7.18 on nested */
  --k-ink-3: #7a7a7a; /* 4.89 / 4.29 / 3.84 */

  /* Light: the base is white, the flip is black. */
  --base-background: var(--w-background);
  --base-card: var(--w-card);
  --base-card-nested: var(--w-card-nested);
  --base-foreground: var(--w-foreground);
  --base-ink-2: var(--w-ink-2);
  --base-ink-3: var(--w-ink-3);
  --flip-background: var(--k-background);
  --flip-card: var(--k-card);
  --flip-card-nested: var(--k-card-nested);
  --flip-foreground: var(--k-foreground);
  --flip-ink-2: var(--k-ink-2);
  --flip-ink-3: var(--k-ink-3);

  /* The roles components use. */
  --background: var(--base-background);
  --card: var(--base-card);
  --card-nested: var(--base-card-nested);
  --foreground: var(--base-foreground);
  --ink-2: var(--base-ink-2);
  --ink-3: var(--base-ink-3);
  --inverse: var(--flip-background);
  --inverse-foreground: var(--flip-foreground);
  --ring: var(--base-foreground);

  --well: #f4f4f4;
  --rail: #000000;
  --rail-foreground: #ffffff;
  /* What floats: menus, dialogs, panels. White in light, a step up in dark. */
  --float: #ffffff;
  --float-card: #f4f4f4;
  --float-card-nested: #e9e9e9;
  --signal: #ff4386; /* a dot, 3.28 on background: always beside a label */

  /* Tints and the page: the same in both themes, on purpose. */
  --tint-lime: #f8fbea;
  --tint-lime-deep: #e7ebd4;
  --tint-peach: #fff0e3;
  --tint-peach-deep: #f0dbca;
  --tint-lilac: #fdf3fe;
  --tint-lilac-deep: #eddcee;
  --tint-rose: #ffe8ef;
  --tint-rose-deep: #ffd0df;
  --on-tint: #000000; /* 15.34 or more on every tint */
  --paper: #ffffff;
  --paper-ink: #000000;
  --paper-meta: #555555;

  --shadow-float-value: 0 18px 48px -16px rgb(0 0 0 / 0.28);
  --scrim: rgb(0 0 0 / 0.28);

  --gutter: 16px;
  --pad-card: 16px;
}

/* Dark: the base is black, the flip is white. */
[data-theme="dark"] {
  color-scheme: dark;

  --base-background: var(--k-background);
  --base-card: var(--k-card);
  --base-card-nested: var(--k-card-nested);
  --base-foreground: var(--k-foreground);
  --base-ink-2: var(--k-ink-2);
  --base-ink-3: var(--k-ink-3);
  --flip-background: var(--w-background);
  --flip-card: var(--w-card);
  --flip-card-nested: var(--w-card-nested);
  --flip-foreground: var(--w-foreground);
  --flip-ink-2: var(--w-ink-2);
  --flip-ink-3: var(--w-ink-3);

  --well: #000000;
  --rail: #141414;
  --float: #1f1f1f;
  --float-card: #2a2a2a;
  --float-card-nested: #353535;

  --shadow-float-value: 0 18px 48px -16px rgb(0 0 0 / 0.8);
  --scrim: rgb(0 0 0 / 0.6);
}

@media (prefers-color-scheme: dark) {
  /* The same values as [data-theme="dark"], for when the app follows the system. */
  :root:not([data-theme]) {
    color-scheme: dark;

    --base-background: var(--k-background);
    --base-card: var(--k-card);
    --base-card-nested: var(--k-card-nested);
    --base-foreground: var(--k-foreground);
    --base-ink-2: var(--k-ink-2);
    --base-ink-3: var(--k-ink-3);
    --flip-background: var(--w-background);
    --flip-card: var(--w-card);
    --flip-card-nested: var(--w-card-nested);
    --flip-foreground: var(--w-foreground);
    --flip-ink-2: var(--w-ink-2);
    --flip-ink-3: var(--w-ink-3);

    --well: #000000;
    --rail: #141414;
    --float: #1f1f1f;
    --float-card: #2a2a2a;
    --float-card-nested: #353535;

    --shadow-float-value: 0 18px 48px -16px rgb(0 0 0 / 0.8);
    --scrim: rgb(0 0 0 / 0.6);
  }
}

@media (max-width: 639px) {
  :root {
    --gutter: 12px;
  }
}
```

`styles/global.css` gives the tokens their Tailwind names, writes out the text styles, and sets the roles again inside each surface:

```css
@import "tailwindcss";
@import "./tokens.css";

/* Tailwind names for the Ink tokens. The colour values stay in tokens.css. */
@theme inline {
  --color-background: var(--background);
  --color-card: var(--card);
  --color-card-nested: var(--card-nested);
  --color-well: var(--well);
  --color-rail: var(--rail);
  --color-rail-foreground: var(--rail-foreground);
  --color-foreground: var(--foreground);
  --color-ink-2: var(--ink-2);
  --color-ink-3: var(--ink-3);
  --color-inverse: var(--inverse);
  --color-inverse-foreground: var(--inverse-foreground);
  --color-ring: var(--ring);
  --color-signal: var(--signal);

  --color-tint-lime: var(--tint-lime);
  --color-tint-lime-deep: var(--tint-lime-deep);
  --color-tint-peach: var(--tint-peach);
  --color-tint-peach-deep: var(--tint-peach-deep);
  --color-tint-lilac: var(--tint-lilac);
  --color-tint-lilac-deep: var(--tint-lilac-deep);
  --color-tint-rose: var(--tint-rose);
  --color-tint-rose-deep: var(--tint-rose-deep);
  --color-on-tint: var(--on-tint);

  --color-paper: var(--paper);
  --color-paper-ink: var(--paper-ink);
  --color-paper-meta: var(--paper-meta);

  --font-display: "Figtree", ui-sans-serif, system-ui, sans-serif;
  --font-sans: "Mozilla Text", ui-sans-serif, system-ui, sans-serif;
  --font-mono: "Cascadia Code", ui-monospace, "SFMono-Regular", monospace;
  --font-numeric: "Ink Numerals", "Mozilla Text", ui-sans-serif, system-ui, sans-serif;

  --radius-paper: 2px;
  --radius-tile: 12px;
  --radius-card: 20px;
  --radius-frame: 28px;
  --radius-pill: 9999px;

  --shadow-float: var(--shadow-float-value);
  --ease-out-quint: cubic-bezier(0.22, 1, 0.36, 1);

  --spacing-gutter: var(--gutter);
  --spacing-card: var(--pad-card);
}

/*
 * The text styles from DESIGN.md. Sizes are in rem so the Text size setting can
 * scale them. The Figtree styles name their face. The rest inherit Mozilla Text
 * from the page.
 */
@utility type-title {
  font-family: var(--font-display);
  font-size: 1.5rem;
  line-height: 1.2;
  font-weight: 600;
  letter-spacing: -0.01em;
}
@utility type-numeral {
  font-family: var(--font-display);
  font-size: 1.75rem;
  line-height: 1.15;
  font-weight: 600;
  letter-spacing: -0.01em;
  font-variant-numeric: tabular-nums;
}
@utility type-card-title {
  font-family: var(--font-display);
  font-size: 0.9375rem;
  line-height: 1.35;
  font-weight: 600;
}
@utility type-button {
  font-family: var(--font-display);
  font-size: 0.8125rem;
  line-height: 1.4;
  font-weight: 600;
}
@utility type-eyebrow {
  font-family: var(--font-display);
  font-size: 0.6875rem;
  line-height: 1.4;
  font-weight: 600;
  letter-spacing: 0.12em;
  text-transform: uppercase;
}
@utility type-readout {
  font-family: var(--font-display);
  font-size: 0.6875rem;
  line-height: 1.4;
  font-weight: 600;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  font-variant-numeric: tabular-nums;
}
@utility type-body {
  font-size: 0.875rem;
  line-height: 1.55;
  font-weight: 400;
}
@utility type-body-strong {
  font-size: 0.875rem;
  line-height: 1.55;
  font-weight: 600;
}
@utility type-small {
  font-size: 0.78125rem;
  line-height: 1.45;
  font-weight: 400;
}
@utility type-data {
  font-family: var(--font-mono);
  font-size: 0.75rem;
  line-height: 1.5;
  font-weight: 400;
}

@layer base {
  html {
    /* The Text size setting (FR-10.5): 100%, 112.5% or 125%, set from script. */
    font-size: var(--text-scale, 100%);
    font-family: var(--font-sans);
    background: var(--background);
    color: var(--foreground);
    -webkit-text-size-adjust: 100%;
  }

  body {
    margin: 0;
    min-height: 100dvh;
    font-size: 0.875rem;
    line-height: 1.55;
  }

  /* Keyboard focus: a 2px ring with a 2px gap. The only outline in the system. */
  :focus-visible {
    outline: 2px solid var(--ring);
    outline-offset: 2px;
  }

  /*
   * Links in running text keep an underline. Ink has no coloured text, so
   * nothing else would mark a link (WCAG 1.4.1).
   */
  a {
    color: inherit;
    text-decoration: underline;
    text-underline-offset: 2px;
  }

  button,
  select,
  input,
  textarea {
    font: inherit;
    color: inherit;
  }

  dialog::backdrop {
    background: var(--scrim);
  }

  .tabular {
    font-family: var(--font-numeric);
    font-variant-numeric: tabular-nums;
  }
}

/*
 * Surface scopes. A surface that is not the ground sets the roles again for
 * everything inside it, so `text-ink-2`, `bg-card-nested`, a button or the
 * focus ring is right on a black card, a tint or the rail with no extra class.
 *
 *   on-inverse   the selected thing, the main card: the other palette
 *   on-tint      a tinted card: black text in both themes
 *   on-rail      the navigation rail: white text in both themes
 *   on-float     a menu, dialog or panel: the surface with the shadow (the
 *                inverse toast adds it with `shadow-float`)
 *
 * An inverse surface inside an inverse surface is the ground again. Scopes do
 * not nest deeper than that.
 *
 * The focus ring is drawn outside an element, so a surface's own ring belongs
 * to whatever it sits on. That is why each scope sets `--ring` on its children
 * and never on itself.
 */
@layer components {
  .on-inverse {
    --background: var(--flip-background);
    --card: var(--flip-card);
    --card-nested: var(--flip-card-nested);
    --foreground: var(--flip-foreground);
    --ink-2: var(--flip-ink-2);
    --ink-3: var(--flip-ink-3);
    --inverse: var(--base-background);
    --inverse-foreground: var(--base-foreground);
    background-color: var(--flip-background);
    color: var(--flip-foreground);
  }
  .on-inverse > * {
    --ring: var(--flip-foreground);
  }

  .on-inverse .on-inverse {
    --background: var(--base-background);
    --card: var(--base-card);
    --card-nested: var(--base-card-nested);
    --foreground: var(--base-foreground);
    --ink-2: var(--base-ink-2);
    --ink-3: var(--base-ink-3);
    --inverse: var(--flip-background);
    --inverse-foreground: var(--flip-foreground);
    background-color: var(--base-background);
    color: var(--base-foreground);
  }
  .on-inverse .on-inverse > * {
    --ring: var(--base-foreground);
  }

  /* A float starts from the theme's own palette, whatever it was opened from. */
  .on-float {
    --background: var(--float);
    --card: var(--float-card);
    --card-nested: var(--float-card-nested);
    --foreground: var(--base-foreground);
    --ink-2: var(--base-ink-2);
    --ink-3: var(--base-ink-3);
    --inverse: var(--flip-background);
    --inverse-foreground: var(--flip-foreground);
    background-color: var(--float);
    color: var(--base-foreground);
    box-shadow: var(--shadow-float-value);
  }
  .on-float > * {
    --ring: var(--base-foreground);
  }

  .on-float .on-inverse {
    --background: var(--flip-background);
    --card: var(--flip-card);
    --card-nested: var(--flip-card-nested);
    --foreground: var(--flip-foreground);
    --ink-2: var(--flip-ink-2);
    --ink-3: var(--flip-ink-3);
    --inverse: var(--base-background);
    --inverse-foreground: var(--base-foreground);
    background-color: var(--flip-background);
    color: var(--flip-foreground);
  }
  .on-float .on-inverse > * {
    --ring: var(--flip-foreground);
  }

  .on-tint,
  .on-inverse .on-tint {
    --background: var(--w-background);
    --card: rgb(255 255 255 / 0.6);
    --card-nested: rgb(0 0 0 / 0.07);
    --foreground: var(--on-tint);
    --ink-2: var(--w-ink-2); /* 5.45 or more on every tint */
    --ink-3: var(--w-ink-2);
    --inverse: var(--w-foreground);
    --inverse-foreground: var(--w-background);
    color: var(--on-tint);
  }
  .on-tint > *,
  .on-inverse .on-tint > * {
    --ring: var(--on-tint);
  }

  .on-rail {
    --background: var(--rail);
    --card: rgb(255 255 255 / 0.08);
    --card-nested: rgb(255 255 255 / 0.14);
    --foreground: var(--rail-foreground);
    --ink-2: rgb(255 255 255 / 0.7); /* 10.02 on the rail in light, 9.39 in dark */
    --ink-3: rgb(255 255 255 / 0.7);
    --inverse: var(--k-foreground);
    --inverse-foreground: var(--k-background);
    background-color: var(--rail);
    color: var(--rail-foreground);
  }
  .on-rail > * {
    --ring: var(--rail-foreground);
  }
}

/*
 * 16px inputs on phones, so iOS doesn't zoom the page on focus. Outside any
 * layer on purpose: unlayered rules beat the type-* utilities, which set a
 * smaller size on the same inputs.
 */
@media (max-width: 639px) {
  input,
  select,
  textarea {
    font-size: 1rem;
  }
}

/* The signal dot pulses only while a hunt runs. */
@keyframes ink-pulse {
  0%,
  100% {
    opacity: 1;
  }
  50% {
    opacity: 0.4;
  }
}

@utility animate-signal-dot {
  animation: ink-pulse 2s ease-in-out infinite;
}

@keyframes ink-panel-in {
  from {
    opacity: 0;
    transform: translateX(24px);
  }
}

@utility animate-panel-in {
  animation: ink-panel-in 320ms var(--ease-out-quint);
}

/* Reduced motion (NFR-1): no slides, no pulse, nothing staggered. */
@media (prefers-reduced-motion: reduce) {
  *,
  *::before,
  *::after {
    animation-duration: 1ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 1ms !important;
    scroll-behavior: auto !important;
  }
}
```

Notes for the build:

- **Theme.** `data-theme` on `<html>` is `light`, `dark` or absent. Absent means "follow the system", and the CSS resolves it with `prefers-color-scheme`, so the dark values are written twice. `app/display.ts` sets the attribute before the first paint, from a copy of the setting kept in localStorage.
- **Two palettes.** `--w-*` is white, `--k-*` is black. A theme names one as its base and the other as its flip. The scopes only point roles at one or the other, so no value is written twice.
- **Fonts.** The faces are files served by the app, from the Fontsource variable packages. The `@font-face` rules are in `global.css` and are left out above.
- **The PDF** does not read CSS variables. Its colours are the three `--paper*` values, kept in one module that both the template and the CSS import.
- **The rule check.** `app/ink-rules.test.ts` fails on `border`, `ring`, `divide` and `outline` classes outside a focus variant, on `<hr>`, on any class from Dawn, and on inline styles.

## Appendix A. Contrast results

Measured 2026-11-29 with the WCAG relative luminance formula.

### Text

| Pair | Light | Dark | Verdict |
|---|---|---|---|
| `foreground` on background / card / nested | 21.00 / 19.09 / 17.30 | 21.00 / 18.42 / 16.48 | Pass |
| `ink-2` on background / card / nested | 7.46 / 6.78 / 6.14 | 9.14 / 8.02 / 7.18 | Pass |
| `ink-3` on background / card / nested | 3.95 / 3.59 / 3.25 | 4.89 / 4.29 / 3.84 | Meta and placeholders only (3:1). Never text that must be read. |
| `inverse-foreground` on `inverse` | 21.00 | 21.00 | Pass |
| Rail items at 70% white on the rail | 10.02 | 9.39 | Pass |
| Focus ring on background / card | 21.00 / 19.09 | 21.00 / 18.42 | Pass |
| Empty checkbox glyph (`ink-2`) on background / card / nested | 7.46 / 6.78 / 6.14 | 9.14 / 8.02 / 7.18 | Pass |
| Empty checkbox glyph (`ink-2`) on float / float card / float nested | 7.46 / 6.78 / 6.14 | 7.18 / 6.25 / 5.34 | Pass |
| Ticked checkbox (`inverse` fill) on background / card / nested | 21.00 / 19.09 / 17.30 | 21.00 / 18.42 / 16.48 | Pass |
| Ticked checkbox (`inverse` fill) on float / float card / float nested | 21.00 / 19.09 / 17.30 | 16.48 / 14.35 / 12.27 | Pass |
| `on-tint` (black) on lime / peach / lilac / rose | 19.98 / 18.83 / 19.43 / 18.04 | the same | Pass |
| `on-tint` on the deep tints | 17.23 / 15.69 / 16.07 / 15.34 | the same | Pass |
| `ink-2` light value (`#555555`) on the deep tints | 6.12 / 5.57 / 5.71 / 5.45 | the same | Pass. Small text on a tint may use it. |
| `paper-ink` / `paper-meta` on `paper` | 21.00 / 7.46 | | Pass |

### Fills against what they sit on

These are low on purpose, as in the reference, and they are the cost of "no lines".

| Pair | Ratio | What carries the meaning instead |
|---|---|---|
| Card on background | 1.10 light, 1.14 dark | Shape, space, and the content inside |
| Nested on card | 1.10 light, 1.12 dark | The same |
| A tint on the white sheet | 1.05 to 1.16 | The black mark in its tile, and the word |
| A deep tint on the white sheet | 1.22 to 1.37 | The black icon inside it (15:1 or more) |
| A tint on black (dark theme) | 18.04 to 19.98 | Nothing more needed |
| Signal dot on background / card | 3.28 / 2.98 light, 6.40 / 5.61 dark | The number or label beside it |

**Field contrast, decided 2026-11-29 (FRD §19, question 7): fields stay grey.** In this app a field is a nested pill inside a card, at 1.10:1 (1.21:1 where it sits on the white sheet). Strict WCAG 1.4.11 asks for 3:1 at the edge of an input. Every field here has a visible label or a leading icon in `ink-2`, a help line, and a 2px focus ring, which is how the reference does it too. The strict answer that keeps "no lines" was inverse fields (black pills with white text). The owner chose against it: a form of black bars competes with the one main action, and inverse already means "selected".

### Pairs the hunt half adds

Measured 2026-11-29, the same way.

| Pair | Ratio | Verdict |
|---|---|---|
| `ink-2` (`#555555`) on a tint: lime / peach / lilac / rose | 7.09 / 6.68 / 6.90 / 6.40 | Pass |
| `ink-2` (`#555555`) on a nested fill inside a tint (7% black), the four pale tints | 6.06 / 5.71 / 5.90 / 5.49 | Pass |
| Black on a nested fill inside a deep tint | 13.13 or more | Pass |
| Text on a float in dark (`#1F1F1F`), its card (`#2A2A2A`) and nested (`#353535`): white | 16.48 / 14.35 / 12.27 | Pass |
| The same three, `ink-2` (`#ABABAB`) | 7.18 / 6.25 / 5.34 | Pass |
| Signal dot on the black card or rail / on `#141414` | 6.40 / 5.61 | The label beside it |
| Signal dot on a card / on nested, light | 2.98 / 2.70 | The label beside it. The dot is never the only sign |
| Nested on the ground, light / dark | 1.21 / 1.27 | Low on purpose. Shape and content carry it |
| Empty squares in the Day card's count | 1.27 | Decorative. The count is written above them |

## Appendix B. The reference, measured

Sampled from the reference image (925 by 656 pixels) on 2026-11-29.

| Part | Measured |
|---|---|
| Rail, feature card, buttons, active pill, checked box | `#14121F` (a violet near-black), `#000004` on the box |
| Sheet | `#FFFFFF` |
| Band behind the sheet | `#EFEDF0` |
| Neutral card, search field, icon circles | `#FAFAFA` to `#FBFBFB` |
| Peach card / its icon tile | `#FFF0E3` / `#F0DBCA` |
| Lilac card / its icon tile, and the calendar range | `#FDF3FE` / `#EDDCEE` |
| Lime card / its icon tile | `#F8FBEA` / `#E7EBD4` |
| Notification dot | `#FF4386` |
| Idle chart bars | `#D6CCD7` |

### Kept, changed, dropped

| Reference | Ink |
|---|---|
| Black rail with labelled icons | **Kept**, as a rounded panel |
| White sheet, round pale cards, darker icon tiles | **Kept**, with the measured tint values |
| Black feature card | **Kept** as the job card and the main action |
| Black pill for the active tab | **Kept**, and made the one rule for all selection |
| Round shapes: cards, pills, circles, squircle tiles | **Kept** |
| No borders between cards | **Kept**, and made a rule with no exceptions |
| Violet near-black `#14121F` | **Changed** to `#000000` (the owner asked for absolute black) |
| Neutral card `#FAFAFA` | **Changed** to `#F4F4F4`, so a card can be seen on white without a border |
| Tints as class colours | **Changed:** each tint has one meaning (evidence), not one category |
| White notch beside the active rail item | **Changed** to a white pill, so selection looks the same everywhere |
| Outlined day rings and the thin tooltip stem | **Dropped:** they are lines |
| Light theme only | **Changed:** a dark theme on pure black, with the tints unchanged |
| Photo in the profile card | **Dropped:** a monogram (NFR-2) |
| Line chart and bar chart | **Dropped** for now. Counts only (FRD D19, FR-19.6). |
| Pink dot | **Kept** as the only signal |

### Ink in the house system, and what is this app's own

Ink joined the `vxrcel-ui-design` skill as its fourth skin on 2026-11-29. The skill holds the general skin: the tokens, the tints with their default meanings (good, caution, touched, bad), the "no lines" rule and the recipes. This file is the app: it fixes what each tint means here and adds what only Get Me Hired needs.

| In this app only | Why |
|---|---|
| One meaning per tint across both halves: confirmed, check first, changed by you, failed | The skill says each app gives a tint one meaning |
| The surface scopes (`on-inverse`, `on-tint`, `on-rail`, `on-float`) | The app was built on another system first. Scopes let every existing piece work on a black card or a tint with no extra class |
| `rail` and `rail-foreground` | The skill calls the same role `sidebar`. The values are the same |
| `float`, with its own card and nested steps in dark | A menu inside a float must still show a hover and a picked item |
| A ground-coloured block inside a card | A person or a Board tile holds its own buttons, and nested on nested would hide them |
| `well` and the `paper-*` tokens, the same in both themes | The CV page is not themed |
| Theme by `data-theme` with a CSS fallback, and fonts served as files | The skill assumes Next.js, `next-themes` and a `.dark` class. This app is static (FRD D5, D11) |
| Sizes in `rem`, and the Text size setting | FR-10.5 |
| Underlined links in running text | WCAG 1.4.1, with no coloured text to do the job |
| The Ink Numerals face | A count in body text must keep its width |

### What Ink dropped from Dawn

| Dawn | Ink |
|---|---|
| One white frame on a grey band | No frame. The rail is the only panel |
| Selected turns white with a soft shadow | Selected turns inverse |
| The dawn gradient card and the slate card | One inverse card |
| Rings that drain: the freshness ring, the daily counter | Counts, and a signal dot |
| Dashed outline for anything unverified | No tint, the hollow circle, and the words |
| Green, amber and red text on soft fills | Lime, peach and rose fills behind black text |
| Hairlines under card headers and in the rail | Space |
| An uppercase main button at weight 700 | Sentence case at 600 |
| Poppins and Geist Mono | Mozilla Text and Cascadia Code |
| 44px touch targets, a 12px text floor | 40px controls, 11px for uppercase readouts only |
