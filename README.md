# Get Me Hired

**Follow the build:** [the progress deck](https://out-of-the-pile.out-of-the-pile.workers.dev) shows what is done, what is waiting and what comes next. It updates after each merge.

Find about 20 people worth emailing each day: the founders and hiring managers behind fresh "we're hiring" posts, and startups that just raised money.

It is a free, open-source web app. There is no account and no server. You bring your own AI key, and your data stays in your browser.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/today-dark.png">
  <img src="docs/screenshots/today-light.png" alt="The Today screen with sample data: a list of leads, each with the people to write to and how sure the app is of each address, beside a card that counts the people emailed today.">
</picture>

The screenshot shows sample data. The companies, people and addresses in it are invented.

## Why

Applying through job boards puts you in a pile of hundreds. Two things work better:

1. **Answer hiring posts early.** Write to the person who posted, in the post's first day, before the crowd arrives.
2. **Follow funding news.** A startup that just raised starts hiring, and its founders still decide fast.

The app does the searching, checking and tracking. You do the writing.

## What it does

- **Finds leads.** Fresh hiring posts, startups that just raised a seed round, and community job threads such as Hacker News "Who is hiring?".
- **Names who to write to.** Up to 3 people per company, founders first.
- **Says how sure it is.** Every email address carries a label: **Published** (written on a public page, with the link), **Pattern** (built from a format the company uses) or **Guess**.
- **Gives you facts worth mentioning.** Each one is a checkable fact with a link to its source.
- **Tracks every lead** from found to offer, with follow-up reminders.
- **Checks a draft you wrote.** It shows problems by line. It never rewrites your text.

## What it will never do

- Write or send your emails, cover letters or form answers.
- Show an unchecked fact as checked.
- Log in to LinkedIn or X to scrape, use leaked data, or test addresses against mail servers.
- Send your data to us. There is no "us" to send it to: the app is a static site.

These rules are in [FRD.md](FRD.md) §4, and they win over everything else.

## Where it stands

This is being built in the open. It is not deployed yet, so for now you run it on your own machine.

| Works today | Not yet |
|---|---|
| Sample mode: explore the app with invented leads and no key | Reading a PDF, such as a PDF CV or a LinkedIn export |
| A real hunt of the Hacker News "Who is hiring?" thread, on a free Google Gemini key or OpenRouter | Reading a job post from its link (you paste the text for now) |
| Funding news (Worldwide, UK, France) and fresh LinkedIn and X posts, once you add a Firecrawl key next to your AI key. Posts are read from search previews only | Turning a CV into a finished page or PDF |
| Your profile, filled in by your AI from a Word CV or a portfolio page (the page also needs a Firecrawl key). Nothing is saved until you press Save | AI rewording of CV lines, with a check of each line against your facts |
| A bank of true facts about your work, from your write-ups, your CV, your profile, or typed by hand | |
| Applications: keep the job post, mark what it asks for, link the facts that back it, and track each one on a board | |
| A CV proposed for one job from your facts, which you edit by hand and save | |
| Follow-up rules, a do-not-contact list, a draft checker, undo, notes, search and filters | |
| Backup as a ZIP, and a linked folder in Chrome and Edge | |
| Install as an app and read your leads offline | |
| A monthly spending cap, and an optional passphrase for your keys | |

## Run it

You need [Bun](https://bun.sh).

```sh
bun install
bun run dev
```

Open http://localhost:5173 and choose **Try with sample data**.

| Command | What it does |
|---|---|
| `bun run dev` | Run the app at http://localhost:5173 |
| `bun run test` | Run the unit tests once |
| `bun run typecheck` | Check types |
| `bun run build` | Check types, then build the static site into `dist/` |

## How it is built

- **Static.** Vite, React and TypeScript in strict mode. No server code, no proxy.
- **Your key, your provider.** AI calls go from your browser straight to the provider you picked, through the Vercel AI SDK. Keys are stored apart from your data and never leave in a backup.
- **Checked in code.** What a model returns is checked before it reaches a screen. A company, a quote or an address that is not in the source text is dropped.
- **Nothing from other sites.** Fonts and icons ship with the app. A strict Content Security Policy allows requests only to the app itself, the AI providers, Firecrawl and the Hacker News search API.
- **Accessible.** WCAG 2.2 AA, full keyboard use, reduced motion.

## Read more

- [FRD.md](FRD.md): what the app does. Requirements, acceptance criteria, data format, limits.
- [DESIGN.md](DESIGN.md): how it looks. The design system is called Ink: black and white, round and flat, with no lines anywhere.
- [RESEARCH.md](RESEARCH.md): the evidence behind the CV part.
- [CLAUDE.md](CLAUDE.md): notes for coding agents, and the most detailed record of what is built.

The app shares its method and its file format (`profile.md`, `leads.csv`, `runs/`) with the `get-me-hired` agent skill, so both can work from one folder.

In the CSV files, a value that starts with `=`, `+`, `-`, `@`, a tab or a carriage return is written with a leading `'` (for example `'+44 20 7946 0000`), so a spreadsheet keeps it as text, the `'` showing, and never runs it as a formula. The app takes the `'` off again when it reads the file.

## Contributing

Issues and pull requests are welcome. Three rules matter most:

- **Fixtures hold no real people.** Use invented companies, names and addresses.
- **Every new dependency needs a reason,** and none may load anything from another site at run time.
- **All interface text lives in one file,** in plain English.

## Licence

MIT. The licence file is not in the repo yet.
