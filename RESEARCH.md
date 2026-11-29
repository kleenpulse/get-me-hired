# Get Me Hired: Research for the CV half

| | |
|---|---|
| Status | Draft v0.2 |
| Date | 2026-11-29 |
| Feeds | [FRD.md](FRD.md) (what to build), [DESIGN.md](DESIGN.md) (how it looks) |
| Saved sources | Every claim below links to its source. This file began as the research for a separate tool, Custom CV, which is now part of this app (FRD D15). The audit of one person's own CV is summed up, not copied. |

This file answers four questions before any code is written:

1. What goes wrong with a CV, for a person and for a machine?
2. How are applications really screened in 2026, and does tailoring help?
3. What can a static web app do: read job posts, write a PDF, check its own output?
4. Should this be built at all, when tools already exist?

Each finding ends with **So:** the thing the product does because of it.

## 1. Summary

| # | Finding | So |
|---|---|---|
| 1 | The best material is often not on the CV. In the test case, the strong facts sat in project write-ups, and the CV had 13 short bullets across 6 jobs. | The product starts from a **fact bank** built from every source the person has, not from the CV alone. |
| 2 | A person's CV, write-ups and profile drift apart on dates, counts and links (§3). | The bank is the one place facts live. Conflicts are shown and settled once. |
| 3 | A parser does not see what a person sees. One mainstream reader gets `E X P E R I E N C E` for the section headings, and no URL is in the text at all (§2). | Every exported PDF is read back by a parser, and the app shows what came out. |
| 4 | ATS software files and sorts. It rarely rejects. Knockout questions and volume do the rejecting (§4). | Check knockouts first. Do not show a fake "ATS score". |
| 5 | Ashby and Greenhouse now read a CV against the role's criteria, one criterion at a time, and a person decides (§4.2). | The core object is a **requirement to evidence map**: each thing the job asks for, next to the line on the CV that proves it. |
| 6 | Tailored CVs got about 2x the interviews in one large data set. People who tailor by hand change about 1 bullet in 5. AI drafts rewrite nearly everything, and people then rewrite most of the AI's summary (§5). | Tailor by choosing and ordering first. Reword last and little. The user writes the summary. |
| 7 | The real risk with AI is not "AI touched it". It is sameness, and claims the person can't defend (§6). | A truth guard in code: no number, tool, title or date reaches the CV unless it is in the bank. |
| 8 | Greenhouse, Ashby and Lever serve job posts as public JSON and answer any origin (§7). | A static app with no server can read most startup job posts from a pasted link. Pasted text is always the fallback. |
| 9 | A CV made from HTML is printed by a browser. A browser app can't get those bytes back from a print dialog (§8). | Make the PDF inside the app, so the same bytes can be checked and saved. |
| 10 | Open-source tools exist that tailor a CV (§9). None hold a sourced fact bank, check claims in code, or run as a static page on a free AI key. | Build it, small. Fix the master CV by hand first, because those fixes need no tool. |

## 2. What goes wrong with a CV

### 2.1 Method

One real CV was the test case: 2 pages, made by headless Chrome from an HTML file, set in Mozilla Text. Its content is private and is not in this repo.

It was read three ways on 2026-11-29:

- **As a person:** both pages, top to bottom.
- **As a parser:** text taken out with pdf.js 6.5 (`getTextContent`, items grouped into lines by their y position), plus the link annotations. pdf.js is the reader OpenResume's parser uses ([source](https://github.com/xitanggg/open-resume)).
- **As a second parser:** the text layer as read by a second PDF reader. Two readers matter because they disagree.

### 2.2 What a parser sees

| Finding | Evidence | Fix | Lives in |
|---|---|---|---|
| Section headings come out as spaced letters in pdf.js: `E X P E R I E N C E`. The second reader got `EXPERIENCE`. So it depends on the parser. | pdf.js output. Cause: CSS `letter-spacing` on the headings. | No letter-spacing on any text in the PDF. Headings are plain words: Experience, Projects, Skills, Education. | Template |
| No URL is in the text. The contact line reads `Portfolio · GitHub · LinkedIn`. The three addresses exist only as link annotations. | Text search for `http`, `github.com`, `linkedin.com`: no match. Annotations: 3. | Print the addresses as text (`github.com/example`), and keep them as links too. | Template |
| Words broken across lines keep the break. pdf.js gives `account-` then `facing`. The second reader joined them as `accountfacing`. | Both readers, page 1. | Turn hyphenation off in the PDF. | Template |
| No location, time zone or "remote" anywhere on the page. | Text search for the country, `Remote`, `UTC`: no match. | One line under the name with place, time zone and overlap hours. The wording is the user's. | Bank |
| Good: one column, real text, fonts embedded, sensible title in the file's metadata. | pdf.js metadata and reading order. | Keep. | Template |

Not known: whether a given ATS reads link annotations. Nothing found proves it either way, so the product treats a URL that is not in the text as missing.

### 2.3 What a person sees

| Finding | Evidence | Fix | Lives in |
|---|---|---|---|
| The top of page 1 does not say what kind of engineer this is or what they have shipped. There is a title and no summary. | Page 1. A recruiter's first look is short and goes to titles and headings ([Ladders, 2018 eye-tracking study, 7.4 seconds](https://www.theladders.com/career-advice/is-it-true-that-recruiters-reject-a-resume-in-six-seconds)). | Two or three lines under the name, with a number in them. | Bank (stock summaries), tailor |
| The strongest proof is on page 2, below the oldest and least relevant jobs. | Page order. | Projects move up when the job is product or startup work. Old roles shrink to one line each. | Tailor |
| Bullets are few and short: 13 across 6 jobs, most under 100 characters. In one data set, CVs with 21 to 30 bullets got interviews at 7.92% against 4.94% for 1 to 5, at 150 to 200 characters each ([Huntr Q1 2026](https://huntr.co/research/job-search-trends-q1-2026)). | Count from the CV. | 3 to 5 bullets for the roles that matter, each one a thing built or fixed, with its tool and its number. The person's own write-ups often already have this text. | Bank |
| Bullets describe the job, not the work, and the same two lines appear under two jobs. | Two short entries. | Replace with facts from the write-ups, or fold both into one "Earlier work" line. | Bank, tailor |
| The skills block reads like words copied from one job ad. It lists one skill twice under two spellings ("React.js", "React"), and leaves out skills the person lists elsewhere. | Skills section. | Skills come from the bank, grouped, in the job's order. One name per skill, with the job's spelling when the bank lists it as an alias. | Bank, tailor |
| No role lists its stack. A reader can't tell which tools a job meant. | Experience section. | A short stack line per role, from the bank. | Bank, template |
| The education line names a field and years, and no degree. | Education section. | The user says what is true. The bank prints exactly that. | Bank |
| A short "How I work" section is the most distinct part of the CV: real counts, and open about AI use. | Page 2. | Keep it. It is also the product's first rule for a CV: true facts only. | Bank |
| Two pages. For 3 to 9 years of experience, one page got 7.58% against 5.80% for two or more, on over 21,000 CVs ([Huntr Q1 2026](https://huntr.co/research/job-search-trends-q1-2026)). | Page count. | One page by default, two allowed. The page count is a setting per application, and the app shows what was cut. | Tailor |

## 3. The sources disagree

The test CV, its owner's project write-ups and their job-hunt profile were compared on 2026-11-29. They disagreed in seven places: the dates of three jobs, the size of one project, the counts behind one role, the address of the portfolio, and which projects were listed at all. The details are private and are not in this repo.

A recruiter who opens a portfolio next to a CV can see gaps like these. A CV that says its numbers are real must match its sources.

**So:** the bank stores each fact once, with where it came from. Import shows every conflict and the user picks the true value. Nothing is settled by the app.

## 4. How applications are screened

### 4.1 The ATS is a filing cabinet

- **Auto-rejection by the ATS is rare.** In 25 interviews with US recruiters (September to October 2025), 92% said their ATS does not reject CVs on format, design or content. 2 of 25 had it set to reject on content or a match score. All 25 use knockout questions (work permit, licence, place). 44% of the systems offer an AI fit score, and 56% of recruiters turn it off or ignore it ([Enhancv study, via HR.com](https://www.hr.com/en/app/blog/2026/04/ats-rejection-myth-debunked-92-of-recruiters-confi_mntajhyq.html)). The "75% of CVs are rejected by a bot" number has no source.
- **Volume is the barrier.** The same recruiters said remote tech roles often pass 1,000 applicants in the first week, and 52% said applying in the first 48 to 72 hours helps, because shortlists fill early.
- **What they look for:** easy to skim (92%), relevant experience and skills (88%), keywords used naturally (76%), short bullets (72%), simple format (68%), one to two pages (64%), results with numbers (52%).
- **Which systems.** Of applications sent by Huntr users in Q1 2026: Greenhouse 23.73%, Workday 21.72%, Ashby 15.41%, Lever 6.95% (down from 13.84%), Workable 2.77%. Huntr's own line: "Knockout questions reject you, resume parsing does not" ([Huntr Q1 2026](https://huntr.co/research/job-search-trends-q1-2026)).
- **Search still reads the parsed text.** When a recruiter searches their pile for a skill, the system looks at the text it pulled from the file ([ATS Verification](https://atsverification.com/blog/how-recruiters-sort-candidates-ats-2026/), a vendor blog). This is why §2.2 matters even though nothing is auto-rejected.

Limits: Enhancv and Huntr sell CV tools. The recruiter study has 25 people. Huntr's rates are self-reported by its users.

**So:** show knockouts before any tailoring (place, time zone, permit, years asked). Never show a number that claims to predict an ATS. Make the file easy to parse and easy to skim.

### 4.2 AI review reads against criteria

- **Ashby.** The recruiter writes criteria for the role. The AI reads each CV and marks each criterion "Meets" or "Does not meet". In Ashby's words, "No scoring or ranking is involved", and a person decides ([Ashby blog](https://www.ashbyhq.com/blog/recruiting/ai-assisted-application-review-in-practice), [Ashby docs](https://docs.ashbyhq.com/ai-assisted-application-review)). One outside write-up says a column shows the share of criteria met and the queue can be sorted by it ([Culturro](https://culturro.com/hr-software/ai-sourcing-screening/ashby/)).
- **Greenhouse.** Talent Matching gives match scores against criteria the employer sets. Greenhouse calls it "assistive AI" that "does not automatically advance or reject candidates" ([Greenhouse support](https://support.greenhouse.io/hc/en-us/articles/41396009937307-Talent-Matching)).

**So:** a criterion is met only if the proof is written on the page in plain words. The product pulls the requirements out of the job post, and for each one shows the line on the CV that backs it, or shows a gap. This serves the AI reviewer and the 7-second human reader with the same work.

## 5. Does tailoring work, and how much to change

- **About 2x.** Across all applications Huntr users logged, CVs made with its tailoring tool led to interviews at 4.23%, against 2.07% for the base CV ([Huntr Q1 2026](https://huntr.co/research/job-search-trends-q1-2026)). Limits: a vendor measuring its own feature, self-reported, and people who tailor may also choose jobs better.
- **Fewer, better.** Users who sent 11 to 20 applications in the quarter got interviews at 9.25% each. Users who sent 100 or more got 2.58% (same source).
- **By hand, people change little.** In 70,639 CVs tailored on Enhancv (August to October 2026), US job seekers who tailored by hand changed the headline in 70%, the summary in 76%, some bullets in 66% and skills in 51%. Worldwide they rewrote, added or cut about 22% of bullets ([Enhancv](https://enhancv.com/blog/resume-tailoring-statistics/)).
- **AI drafts change nearly everything, and people undo it.** AI drafts rewrote the headline, summary and bullets in 97 to 100% of cases. People kept the AI's summary as written 34% of the time and rewrote 63% (same source).
- **Skills are the cheap gap.** Before tailoring, the typical CV had 33% of the hard skills in the ad. After, 44% in the US and 50% worldwide. Enhancv's read: some missing skills are ones people have and never wrote down (same source).
- **Time.** A close-fit job took a typical 9 minutes by hand, a stretch job 15, including reading the ad (same source).
- **Numbers in the summary.** Summaries with a dollar figure: 6.97%. No digits at all: 4.78%. Huntr calls this "suggestive rather than ironclad" ([Huntr Q1 2026](https://huntr.co/research/job-search-trends-q1-2026)).

**So:**

- Tailoring has three levels, in this order: **choose** (which roles, projects and bullets show), **order** (what is on top), **reword** (the job's own words, where true). The first two never change a word.
- The app shows a change count ("7 of 22 lines changed") so the user can see how far a version moved from the master.
- The summary is a draft, marked as one. The user keeps, edits or replaces it.
- The skills gap view separates "you have it, it's in the bank, it wasn't on the page" from "not in the bank". Only the first is fixed with one click.
- Target: a reviewed, tailored CV in under 10 minutes.

## 6. AI-written CVs

- **No reliable rejection rate exists.** Reported numbers run from about 20% to 49%, mostly from vendors, and they measure different things. The high numbers attach to AI use that is "suspected or lacks personalization" ([Click Hired review of the surveys, October 2026](https://clickhired.ai/blog/do-recruiters-reject-ai-resumes-2026), itself a vendor).
- **What hiring teams say they catch.** As reported from Greenhouse's 2025 AI in Hiring report: 65% of hiring managers had caught applicants using AI in a deceptive way, and 22% had caught hidden text meant to steer an AI reader. 39% run more in-person interviews to check that people are real (same review; the Greenhouse release was not read directly).
- **Recruiters hear the sameness.** "I know when it's ChatGPT. Make sure it's accurate, and tailored" (a recruiter in the [Enhancv study](https://www.hr.com/en/app/blog/2026/04/ats-rejection-myth-debunked-92-of-recruiters-confi_mntajhyq.html)).

**So:**

- **True facts only, checked in code.** The model may pick facts and reword them. A reworded line is thrown away if it holds a number, tool or name that its source facts do not. Asking the model to be honest is not a check.
- **Every line can be defended.** Each line on the CV links to its fact and the fact's public proof (a write-up, a repo, a live site).
- **No hidden text, ever.** It is the one trick recruiters report catching.
- **Keep the user's voice.** The master CV is written in plain, short English. A reword must stay that way. A list of stock AI words ("spearheaded", "leveraged", "passionate") is flagged.
- **Job posts are untrusted text.** A post can hold instructions aimed at AI tools. The guard means such text can't add a fact. The app also shows any line in a post that reads like an instruction to applicants, because some are tests on purpose.

## 7. Reading job posts from a static app

### 7.1 Public job APIs

Each of the three gives a job's text as JSON with no key.

| ATS | Get one job | Fields that matter | Docs |
|---|---|---|---|
| Greenhouse | `GET https://boards-api.greenhouse.io/v1/boards/{board_token}/jobs/{job_id}` | `title`, `location.name`, `content` (HTML, entity-encoded), `absolute_url`, `first_published` | [Job Board API](https://docs.greenhouse.io/job-board.html) |
| Ashby | `GET https://api.ashbyhq.com/posting-api/job-board/{board}?includeCompensation=true` (returns every job on the board; find the one by id) | `title`, `location`, `isRemote`, `descriptionPlain`, `descriptionHtml`, `publishedAt`, `employmentType`, `jobUrl`, `compensation` | [Public Job Posting API](https://developers.ashbyhq.com/docs/public-job-posting-api) |
| Lever | `GET https://api.lever.co/v0/postings/{company}/{id}` (EU: `api.eu.lever.co`) | `text`, `categories`, `descriptionPlain`, `lists` (requirements and so on), `additionalPlain`, `workplaceType`, `salaryDescriptionPlain`, `hostedUrl` | [Postings API](https://github.com/lever/postings-api) |

Together these three were 46% of the ATS applications Huntr users sent in Q1 2026 (§4.1), and they are the usual choice at startups.

### 7.2 Can a browser call them?

Checked 2026-11-29 with a `GET` carrying an `Origin` header from another site:

| Endpoint | Status | `access-control-allow-origin` |
|---|---|---|
| Greenhouse `boards/airbnb/jobs` | 200 | `*` |
| Ashby `job-board/ramp` | 200 | `*` |
| Lever `postings/leverdemo` | 200 | `*` |

All three answer any origin. Lever's docs say cross-origin calls are allowed "from your company's domains", which is narrower than what the server sent, so this may change.

Limit: this was a header check from a terminal, not a call from a page. It must be repeated in a real browser, in Chrome, Firefox and Safari (FRD §17, spike). Repeated from a page in Chrome 158 on 2026-11-30: all three were read (FRD §19 finding 14). Firefox and Safari are still to do.

### 7.3 Everything else

Workday, LinkedIn, company pages and job boards can't be read from a browser on another origin, and LinkedIn needs a login. The paths, in order:

1. **Paste the text.** Always works, costs nothing, needs no key. This is the P0 path.
2. **Optional Firecrawl key** to read a page, as the hunt plans (FR-2.3). Not yet proven to work from a browser.
3. **The AI provider's page reader.** The text never reaches the app's own code, so quotes can't be checked against it. Facts read this way are labelled "read by the provider, not checked", the same rule as FRD D14.

**So:** link in, text out for the three ATSes. Paste for the rest. A requirement only counts when its quote is found in text the app holds.

## 8. Making the PDF

The need: a clean text layer (§2.2), bytes the app can read back and save under a good name, and the same file from every browser.

| Option | How | Good | Bad |
|---|---|---|---|
| Print stylesheet + the browser's print dialog | One HTML template, `window.print()` | Simple. One template for screen and paper. Close to how a CV is usually made from HTML. | The app never gets the bytes, so it can't check or save the file. The user must choose "Save as PDF" each time. Firefox and Safari make different files. |
| **`@react-pdf/renderer`** in the browser | React components draw the PDF. The preview is the PDF itself. | Bytes in the app: check, name and save in one click. Same output everywhere. OpenResume does exactly this, with pdf.js as the reader ([source](https://github.com/xitanggg/open-resume)). | Its own layout engine. Copied text can be wrong with some fonts because of ligatures ([issue #915](https://github.com/diegomura/react-pdf/issues/915)). Hyphenation is on by default and must be turned off ([docs](https://react-pdf.org/docs/v4/advanced/hyphenation)). |
| Typst compiled to WebAssembly | A Typst template, compiled in the page | Best typesetting. Real text. | Heavy: 7.62 MB compiler plus 4.42 MB of fonts, gzipped ([typst.ts docs](https://myriad-dreamin.github.io/typst.ts/cookery/get-started.html)). A second template language. |
| pdfmake, jsPDF, pdf-lib | Draw by hand | Small | Low level. Every layout rule is hand-written. |

**Lean: `@react-pdf/renderer`, decided by a test, not by taste.** The test is the one already run in §2:

1. Render the master CV with the candidate engine and font.
2. Read it back with pdf.js.
3. Pass only if: every heading is a whole word; lines come out in reading order; the email, phone and all three URLs are in the text; no word is split or wrongly joined; every character maps back to the right letter (no ligature damage); page count matches.
4. Time a re-render after one edit.

If react-pdf fails, try Typst. If Typst is too heavy, fall back to the print stylesheet and ask the user to drop the saved file back in for checking.

Not checked: react-pdf's bundle size and its fit with React 19, and which font passes. Mozilla Text is the first font to try, since the app's body text uses it.

## 9. Existing tools: build or use?

Open source, from a comparison checked on GitHub in October 2026 ([Resume Matcher's blog](https://resumematcher.fyi/blog/open-source-resume-builders/); its author builds Resume Matcher and says so):

| Tool | What it is | Licence | Why it is not the answer here |
|---|---|---|---|
| [Resume Matcher](https://github.com/srbhr/Resume-Matcher) | Tailors a master CV to one job post. Bring your own model. | Apache-2.0 | Closest match. Needs Docker, or Python 3.13 and Node 22, on the machine. No fact bank with sources, no claim checks in code. |
| [Reactive Resume](https://github.com/reactive-resume/reactive-resume) | CV builder with optional AI and an application tracker | MIT | A builder first. Needs a server to self-host. |
| [OpenResume](https://github.com/xitanggg/open-resume) | Browser-only builder and CV parser (react-pdf + pdf.js) | AGPL-3.0 | Proof the PDF approach works with no server. No tailoring. Last push October 2024. AGPL: read it for ideas, don't copy its code into an MIT project. |
| [RenderCV](https://github.com/rendercv/rendercv), [YAMLResume](https://github.com/yamlresume/yamlresume) | CV as a YAML file, built by a command | MIT | A terminal tool, not a dashboard. No tailoring. |
| [JSON Resume](https://github.com/jsonresume/jsonresume.org) | A shared JSON format for CVs | MIT | A format, not a tool. Worth exporting to later. |

Paid tools (Jobscan, Teal, Rezi, Huntr, Enhancv and others) do tailoring and tracking. Their prices and limits were **not checked**. The project spends nothing on tools (`CLAUDE.md`, 2026-11-14), which rules them out anyway.

**Verdict: build it, and keep it small.** The reasons are specific:

1. **The fact bank.** No tool found starts from a person's own write-ups and counts and refuses to print anything else. This is the difference between "tailored" and "tailored and still true".
2. **Free to run.** A static page on a free AI key, like the hunt. It also works with no key at all, by hand.
3. **It checks itself.** The parse check in §2 becomes a feature.
4. **It fits the hunt.** A lead becomes an application, in the same app.

**One warning.** Building the tool must not delay applying. The fixes in §2 and §3 (print the URLs, drop letter-spacing, settle the dates, move projects up, add a summary and a location line, bring the write-ups' facts into the bullets) need no tool. They also become the first content of the bank.

## 10. Beyond the CV

The CV is one part. From the same Huntr report, so the same limits apply:

- **Where the job was found matters.** Applications found through Google led to interviews at 7.12%, Wellfound 5.02%, LinkedIn 2.94%.
- **Remote-only posts answer least:** 3.63%, against 5.76% for on-site. More people apply.
- **Applying 8 or more times to one company** drops the rate to 1.91%, against 6.07% for one application.

The hunt's method (write to the founder in the first day) goes around the form. A tailored CV still helps there, as the file attached to the email or handed over after a reply.

**So:** the app records where each application came from and whether it led to an interview, so the user can see their own numbers by source and by CV version, not only a vendor's.

## 11. Not checked

Stated plainly, so nobody builds on a guess:

- Whether any ATS reads link annotations in a PDF.
- The three job APIs from a real browser page (only the response headers were checked).
- `@react-pdf/renderer`: bundle size, React 19, which fonts survive the parse check.
- How well a free model (`gemini-3.1-flash-lite`, the app's default) pulls requirements and picks facts. The guard catches bad output. It does not make weak output good.
- Paid tools' prices and features.
- The Greenhouse AI in Hiring report itself. Its numbers in §6 come through a third party.

## 12. Sources

Read on 2026-11-29.

| Source | Used for | Kind |
|---|---|---|
| [Huntr, Q1 2026 Job Search Trends Report](https://huntr.co/research/job-search-trends-q1-2026) | Tailoring lift, volume, ATS share, length, bullets, sources of jobs | Vendor data, 139,927 applications, self-reported |
| [Enhancv study of 25 recruiters, via HR.com](https://www.hr.com/en/app/blog/2026/04/ats-rejection-myth-debunked-92-of-recruiters-confi_mntajhyq.html) | ATS auto-rejection, knockouts, timing, what recruiters want | Vendor study, 25 interviews |
| [Enhancv, Resume Tailoring Statistics 2026](https://enhancv.com/blog/resume-tailoring-statistics/) | How much people change, AI drafts, skills gap, time | Vendor data, 70,639 CVs |
| [Click Hired, Do Recruiters Reject AI-Written Resumes in 2026?](https://clickhired.ai/blog/do-recruiters-reject-ai-resumes-2026) | AI rejection numbers and their weak sourcing | Vendor review of surveys |
| [Ladders, eye-tracking study (2018)](https://www.theladders.com/career-advice/is-it-true-that-recruiters-reject-a-resume-in-six-seconds) | The 7.4-second first look | Vendor study |
| [Ashby, AI-Assisted Application Review](https://www.ashbyhq.com/blog/recruiting/ai-assisted-application-review-in-practice) and [docs](https://docs.ashbyhq.com/ai-assisted-application-review) | Criteria-based review | First party |
| [Greenhouse, Talent Matching](https://support.greenhouse.io/hc/en-us/articles/41396009937307-Talent-Matching) | Match scores, no auto-reject | First party |
| [Greenhouse Job Board API](https://docs.greenhouse.io/job-board.html), [Ashby Posting API](https://developers.ashbyhq.com/docs/public-job-posting-api), [Lever Postings API](https://github.com/lever/postings-api) | Endpoints and fields | First party |
| [OpenResume](https://github.com/xitanggg/open-resume) | react-pdf and pdf.js in a browser-only app | Project README |
| [typst.ts docs](https://myriad-dreamin.github.io/typst.ts/cookery/get-started.html), [react-pdf issue #915](https://github.com/diegomura/react-pdf/issues/915), [react-pdf hyphenation](https://react-pdf.org/docs/v4/advanced/hyphenation) | PDF engine trade-offs | Project docs |
| [Resume Matcher, Open Source Resume Builders (2026)](https://resumematcher.fyi/blog/open-source-resume-builders/) | Open-source tool comparison | Author-disclosed comparison |
| One real CV, with its owner's write-ups and profile | §2 and §3 | Private files, not in this repo |
