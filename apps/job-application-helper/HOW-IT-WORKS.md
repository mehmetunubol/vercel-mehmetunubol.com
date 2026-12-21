# How job tracking works

> Keep this doc in sync: whenever tracking, filtering, or auto-match behavior
> changes, update the relevant section here in the same change.

Short version: **nothing runs automatically unless it's deployed to production.**
Locally, every sync is a button you click. In production, one daily cron job
clicks those same buttons for you.

## What's shared and what's per-user

- **Shared by all users**: the `jobs` table, tracked boards, aggregator
  settings and sync status. Any signed-in user can sync, pause or delete a
  board.
- **Per-user**: profiles, search preferences, LinkedIn saved searches,
  match scores (via the user's own profiles) and applications. Every read
  and write of these is scoped to the signed-in user: a job's detail page
  shows only your match score, cover letter and tracking status; Match /
  Draft / Track only accept one of your own profiles; status changes on
  `/applications` only apply to your own applications; `/jobs` and the
  dashboard list only your saved searches; "Matches scored" counts only your
  matches.

Code for `/jobs`: server actions in `src/app/jobs/actions.ts`, the "Manage
job sources" panel in `src/app/jobs/job-sources.tsx`, form option lists in
`src/app/jobs/options.ts`.

## The four ways jobs get into the database

1. **Tracked boards** (Greenhouse / Lever / Ashby) — you register a specific company's
   job board once, then sync it (manually, or via the daily cron in prod) to
   pull every open posting from that one company.
2. **Aggregators** (RemoteOK / Arbeitnow / Remotive / Himalayas / Jobicy /
   HN Who is hiring) —
   broad feeds, no company-specific setup. Syncing pulls whatever is
   currently listed across many companies. The list lives in
   `src/lib/ats/sources.ts`; `syncAggregatorSource()` (`src/lib/ats/sync.ts`)
   runs one for both the Sync button and the daily cron, passing the stored
   `lastSyncedAt` for `aggregator:<id>` (`sync_status` table) to sources
   that fetch incrementally.
   - RemoteOK: full current listing each sync (~100 jobs, no pagination).
   - Arbeitnow: paginates (~175 jobs/page); follows `links.next` up to 10
     pages, stopping once results are older than the last sync.
   - Remotive (`remotive.com/api/remote-jobs`): every current remote job,
     one request. Remotive asks to be called only a few times a day.
   - Himalayas (`himalayas.app/jobs/api`): 20 jobs per page, up to 10 pages,
     stopping once a page holds only jobs older than the last sync.
   - Jobicy (`jobicy.com/api/v2/remote-jobs`): the latest 50 remote jobs.
     Jobicy asks not to be polled more than about once an hour.
   - HN Who is hiring (`hn.algolia.com/api/v1`): finds the newest "Ask HN:
     Who is hiring?" story by the `whoishiring` account, then loads that
     thread and stores every top-level comment as a job (deleted comments
     skipped). The job links to the comment on news.ycombinator.com. The
     first line's `Company | Role | Location | REMOTE | …` convention is
     split into company, title (segments that name a role) and location
     (place names plus the remote/onsite segment; prefixed `Remote (…)` when
     it says remote); a post without that header keeps its first line as the
     title and "Unknown" as the company. Full link targets are appended to
     the description under "Links:" (HN shortens long link text).
   Rows missing an id, title or link are skipped; unparseable dates are
   stored as empty.
   Every aggregator sync skips **remote postings limited to the US or
   Canada** (`isNorthAmericaOnlyRemote()`, `src/lib/region-lock.ts`) and
   deletes any such posting stored earlier, unless it has an `applications`
   row. A posting counts as remote by its source (RemoteOK, Remotive,
   Himalayas, Jobicy) or "remote" in its location or title; it counts as
   limited when its location, title or the first 4000 characters of its
   description say e.g. "Remote (US)", "US only", "US-based", "Canada only",
   "Remote within North America", "must be based in the US", "authorized to
   work in the United States", "US citizenship", "green card" or "security
   clearance". Only uppercase "US"/"U.S."/"USA" counts as the country. It is
   kept anyway when its location/title/first line, or the text within 150
   characters of the restriction, names somewhere else (worldwide, anywhere,
   global, Europe, EU, EMEA, UK, Turkey, LATAM, APAC, …). Non-remote postings
   and tracked boards aren't filtered. The Sync button reports how many were
   skipped; the cron reports it as `skippedNorthAmericaOnly`.
3. **LinkedIn saved searches** — see the dedicated section below.
4. **Paste a job** — you paste in a posting by hand (for job boards with no
   API, or a one-off you found on LinkedIn).

All four write into the same `jobs` table via `upsertJobs()`
(`src/lib/jobs.ts`) — re-syncing an existing job updates it in place instead
of duplicating it. Before inserting, `prepareJobsForUpsert()` keeps one row
per `(source, externalId)` in the batch (the last one), truncates title /
company / location to 256 characters, and drops rows whose `externalId` is
empty or longer than 256 characters.

Descriptions sent as HTML are converted to plain text by `htmlToPlainText()`
(`src/lib/html.ts`); input whose tags are themselves entity-escaped
(`&lt;p&gt;…`, as Greenhouse sends it) is unescaped once first.

Dismissed jobs are skipped: `upsertJobs()` drops any `(source, externalId)`
present in the `dismissed_jobs` table (see "Dismissed jobs" below), and
LinkedIn runs skip dismissed job ids before fetching their descriptions.

Locations: every job from a remote-only board (RemoteOK, Remotive, Himalayas,
Jobicy), every Arbeitnow job flagged `remote`, and every Ashby job marked
remote is stored with "Remote" in its location (`Remote`, or
`Remote (<region>)`). The region is the board's own text — Remotive's
candidate location, Himalayas' country restrictions (none listed =
`Remote (Worldwide)`), Jobicy's job geo.

## Adding a tracked board

Go to `/jobs` → "Track a company job board":

- **Board token / site slug** — the company identifier in that ATS's public
  URL, not a secret:
  - Greenhouse: `https://job-boards.greenhouse.io/<TOKEN>` → the `<TOKEN>` part
  - Lever: `https://jobs.lever.co/<TOKEN>` → the `<TOKEN>` part
  - Ashby: `https://jobs.ashbyhq.com/<TOKEN>` → the `<TOKEN>` part. Postings
    marked unlisted are skipped; remote postings get `Remote (<locations>)`.
  - Find it by visiting the company's careers page and checking which ATS
    they use (often linked at the bottom, or visible in the page URL if they
    embed the board directly).
- **Company name** — just a label for the UI, doesn't affect fetching.

**Track** fetches the board once before saving it: an unknown token shows an
inline error and nothing is saved, and the same source + token can't be
tracked twice. On success the board's current postings are stored right away.

Once added, it shows up in the tracked list with a **Sync** button, plus an
**Untrack** button. Untracking sets the board to paused (`active = false`) —
it stops showing up for Sync and the daily cron skips it, but its jobs stay in
the database. Hit **Retrack** to resume it, or **Delete** (only shown while
paused) to remove the board itself — its jobs stay in the database, just
detached from the board.

## LinkedIn saved searches

Go to `/jobs` → "LinkedIn saved searches" to add one:

- **Search name** — a label for the saved search.
- **Keywords** — free text, passed through as-is.
- **Location** — a place name (e.g. "Türkiye"); resolved to a LinkedIn geoId
  on first run via the typeahead endpoint and cached on the saved search row
  (`geo_id` column) so it isn't re-resolved every run.
- **Posted within** — last week (default) / 24h / 1h. Searches never look
  further back than a week: saved searches stored with no window or "month"
  are run as "week" (`effectivePostedWithin()`).
- **Experience** — intern / entry / associate / senior / director / executive.
- **Workplace** and **job type** — multi-select checkboxes.
- **Easy Apply only** / **Few applicants** — checkboxes.

Hit **Run** to run it immediately, or **Delete** to remove it. Saved searches
also run as part of the daily cron (see below).

Implementation: `src/lib/linkedin/`.

- `filters.ts` serializes the typed options above into LinkedIn's guest-search
  `f_*`/`sortBy`/`start` query params (`serializeFilters()`); callers never
  construct those params directly.
- `scraper.ts`'s `pageSearch()` is an async generator that pages
  `jobs-guest/jobs/api/seeMoreJobPostings/search` sequentially with a
  randomized 2–5s delay between pages, up to `maxPages` pages (runs pass
  `MAX_PAGES_PER_RUN` = 4, i.e. the 100 newest cards) and never past
  `start` = 1000 (LinkedIn's guest pagination ceiling). A `429` response
  throws `RateLimitError` immediately, no retry. A 0-card page
  is checked against `assertNotBlocked()`: a short response body throws
  `BlockedError` instead of being treated as "no results," since a
  soft-blocked response and a genuinely empty one both come back as a 0-card
  200. `parse.ts`'s `parseSearchResults()` additionally throws whenever a
  non-empty body parses to zero cards at all (selector breakage), even for
  longer bodies.
- `parse.ts` (cheerio) turns each `<li>` card into `{jobId, title, company,
  location, url, postedAt}`; all CSS selectors live in `selectors.ts`'s
  `SELECTORS` constant, called out there as volatile.
- `dedupe.ts`'s `normalizedJobKey()` (lowercased, whitespace-collapsed
  `company::title::location`) and `buildDuplicateKeyIndex()` catch postings
  already present under a different source (e.g. pasted by hand) — a
  LinkedIn find whose normalized key already exists in the `jobs` table is
  dropped before it's added, so it isn't duplicated. Same-source re-finds are
  already deduplicated by the `(source, external_id)` unique index via
  `upsertJobs()`.
- Incremental re-runs: `runSavedSearch()` passes the saved search's own
  `last_run_at` to `pageSearch()` as a `sinceMs` cutoff. LinkedIn cards carry
  only a posting date (no time), so the cutoff is rounded down to the start
  of `last_run_at`'s UTC day minus one day (`linkedinDayCutoff()`). Under the
  default "newest" sort, cards dated before that are dropped and paging stops
  once a page's oldest card is before it — so re-running the same saved search only fetches
  postings newer than its last run instead of re-walking the same window
  every time. A card with no parsed `postedAt` is always kept (treated as
  fresh) rather than guessed at. Under "relevance" sort the cutoff is
  ignored entirely, since result order isn't chronological there — every
  page is fetched in full regardless of dates. Either way, anything already
  in the `jobs` table is separately caught by `dedupe.ts`, so a re-run can
  never insert the same posting twice even without the cutoff.
- `index.ts`'s `runSavedSearch()` ties it together: resolves/caches the
  geoId, pages results (with the cutoff above), drops cross-source
  duplicates and dismissed jobs, fetches a description per new listing via
  `fetchJobDescription()` (also 2–5s delayed), and returns
  `{ jobs, complete, stoppedBy }` for `upsertJobs()`. If one posting's detail
  request fails for any reason other than a rate limit or soft block, that
  job is saved with an empty description and the run continues.
- Each run has a request budget: at most 4 search pages and at most
  `MAX_NEW_JOBS_PER_RUN` = 15 new jobs (one description request each), so a
  run makes about 20 requests at most. A run stops early with
  `complete: false` and keeps the jobs it already collected when:
  - it collects 15 new jobs (`stoppedBy: "budget"`),
  - it reaches its deadline (manual Run: 240s; cron: 240s from the start of
    the cron run) (`"deadline"`),
  - LinkedIn answers with a 429 (`"rate_limited"`) or a soft block
    (`"blocked"`).
- Callers save the collected jobs either way, but only set `last_run_at`
  when `complete` is true, so a cut-short run re-walks the same window next
  time (already-saved jobs are skipped by the dedupe check before any
  description fetch). A manual Run reports how many postings it saved and
  why it stopped. In the daily cron, once one saved search is rate-limited
  or blocked, the remaining saved searches are skipped for that run.
- Discovered LinkedIn jobs land in the same `jobs` table as every other
  source, at the same pre-application state as any other newly discovered
  job — nothing about them is marked "applied" until you draft a cover
  letter or otherwise create an `applications` row for them.

LinkedIn's User Agreement prohibits automated access to the site even though
the underlying job data is public. This integration only hits the
unauthenticated guest endpoints (no login, no cookies, no headless browser)
and is intended for personal use at a low, human-paced request rate — a
managed job-data provider (e.g. Adzuna, Jooble) would be the appropriate
choice at any larger scale.

## What "automatic" actually means

- **Locally (`pnpm dev`)**: nothing is automatic. You click Sync on a board,
  Sync on an aggregator, or Run on a saved search, whenever you want
  fresh postings.
- **In production (Vercel)**: `vercel.json` defines a daily cron
  (`0 7 * * *`, once a day — Vercel's Hobby plan caps cron frequency) that
  hits `/api/cron/fetch-jobs`. That route re-syncs every tracked board,
  aggregator, and LinkedIn saved search that has **auto-sync enabled**, in
  sequence, no user interaction needed. It's protected by a `CRON_SECRET`
  bearer token so only Vercel's scheduler can trigger it (requests are
  rejected if `CRON_SECRET` is unset). Each board, aggregator and saved
  search runs in its own try/catch: a failure is logged and reported as
  `{ error }` in the JSON response without stopping the rest of the run. The
  route sets `maxDuration = 300`; saved searches still pending after 240s are
  skipped for that run.

Auto-sync is a separate switch from whether something is tracked/manually
runnable at all:

- **Boards**: **Untrack** disables both manual Sync and the cron for that
  board. While tracked, **Disable auto-sync** / **Enable auto-sync** controls
  only whether the cron includes it — manual Sync keeps working either way.
- **Aggregators**: each aggregator has its own **Disable
  auto-sync** / **Enable auto-sync** toggle (`aggregator_settings` table,
  defaults to enabled). Manual Sync buttons ignore this toggle.
- **LinkedIn saved searches**: the same **Disable auto-sync** / **Enable
  auto-sync** toggle on each saved search (the `active` column). Manual Run
  always works regardless of this setting.

So: add a board or saved search once, and in production it keeps itself
fresh daily unless you've disabled its auto-sync. Locally, sync it yourself
when you want to check.

## Search preferences filter what you see (`/preferences`)

This is a separate step from *fetching* jobs — preferences don't control what
gets pulled in, they control what's **shown to you** on `/jobs` out of
everything that's already in the database:

- **Keywords** — a job must match at least one (checked against title +
  description).
- **Exclude keywords** — a job is dropped if it matches any of these, even if
  it also matched a keyword.
- **Locations** — a job's location must contain at least one of these
  strings. Leave empty to allow any location.
- **Remote jobs** (`remote_only` column) — if on, remote jobs also pass the
  location filter: a job counts as remote if its location or title contains
  "remote", or its source is a remote-only board (RemoteOK, Remotive,
  Himalayas, Jobicy). With no locations listed this means remote jobs only;
  with locations, those places plus remote jobs.
- **Remote regions** (`remote_regions` column, used only with Remote jobs on)
  — when set, a remote job passes only if its location contains one of
  these strings, or names no region at all (empty or exactly "Remote"). So
  `Remote (USA)` is hidden unless "USA" is listed. It matches location text,
  so countries have to be listed too (Himalayas names countries, e.g.
  `Remote (Germany, Turkey)`). Empty = every remote job passes. **Clear all
  non-matching jobs** applies this filter too.

No preferences configured yet → nothing is filtered, and no auto-match runs
either (see below) — configure it once on `/preferences` to turn both on.

The filter runs as a SQL `WHERE` clause (`preferenceWhereClause()` in
`src/lib/preferences.ts`), applied **before** the "50 most recent" limit on
`/jobs` and before the auto-match candidate limit — not as a JS `.filter()`
after truncating to a page of recent rows. That matters: filtering after a
limit would silently miss a matching job that's older than the 50 most
recent postings. If this ever gets rewritten, keep the filter ahead of any
`LIMIT`.

## Auto-match against your CV

Jobs are scored in batches: `matchJobsBatch()` (`src/lib/matching.ts`)
sends `JOBS_PER_REQUEST` (8) postings in one Gemini request — descriptions
cut to 3500 characters — and gets back a score, up to 4 strengths, up to 4
gaps and a short summary per job, under the same location rules as a manual
match. Results are matched back by index; a job the reply skips stays
unscored.

`autoMatchNewJobsForUser()` (`src/lib/auto-match.ts`) takes the newest jobs
that pass your search preferences and have no score for your latest profile,
scores them batch by batch, and saves each score as a `matches` row. A run
stops at its request cap, at its deadline, when every Gemini model's daily
quota is used up, or when a batch returns no usable scores. It does nothing
without search preferences or a profile.

- **Daily**: the `/api/cron/cleanup-jobs` cron (08:00 UTC, an hour after the
  fetch cron) runs it for every user with preferences, up to
  `DAILY_RUN_MAX_REQUESTS` (8) requests — 64 jobs — and stops starting
  batches 250s into the run. Results are in the cron's JSON
  (`autoMatchResults`: matched, remaining, skipped reason).
- **Score new jobs** (on `/jobs` and the dashboard, shown while jobs are
  waiting) runs it now, up to `MANUAL_RUN_MAX_REQUESTS` (3) requests — 24
  jobs — and reports how many were scored and how many are still waiting.
- Syncs never score on their own.

The **Sync & score** card's scoring line (`getScoringStatus()`) shows one
of: a link to set search preferences (none saved), a link to add a profile
(no CV yet), "Every job matching your preferences is scored", or the number
of jobs waiting with the **Score new jobs** button. The count uses the same
preference filter and no-score condition as the run.

Each Gemini free-tier model is a hard **20 requests per day**
(confirmed from a real 429 body's `quotaId:
GenerateRequestsPerDayPerProjectPerModel-FreeTier`) — not a per-minute
limit — and that budget is per model, not shared. The app is configured
with a priority list of models (`GEMINI_MODELS` env var, comma-separated;
defaults to `gemini-3.5-flash,gemini-3.5-flash-lite,gemini-3.1-flash-lite` if
unset)
and falls back to the next one once the current model's daily quota is hit.

Every Gemini call funnels through `withGeminiRetry()` (`src/lib/gemini.ts`),
which picks the active model and passes it into the caller's callback:

- Enforces a process-wide minimum 4s gap between calls regardless of which
  feature triggered them, so back-to-back actions across different parts of
  the app don't race the same quota window.
- On a 429, checks whether it's the daily-quota error specifically. If so,
  it does **not** retry that model (the `retryDelay` a daily-quota 429
  reports doesn't mean the daily cap actually resets that soon — retrying
  just fails again) and instead marks that model exhausted until the next
  midnight Pacific time (when Gemini's daily quotas reset;
  `nextPacificMidnight()`), then immediately retries the same call against
  the next configured model. Exhaustion is stored in the `sync_status` table
  (`id = gemini-quota:<model>`, `last_synced_at` = exhausted until), so every
  serverless instance skips the model; each instance re-reads it at most
  once a minute. `getActiveGeminiModel()` recomputes the first
  non-exhausted model on every call (rather than sticking wherever it last
  switched to), so a model tried again the next day is the primary one
  first, not whatever fallback was last used. Only once every configured
  model is exhausted does a call fail — `isGeminiQuotaExhaustedForToday()`
  lets callers show "daily quota used up, try again after it resets"
  instead of a generic failure message in that case.
- Any other 429 (a genuine per-minute/transient limit) backs off using the
  API's own `retryDelay` when given, or a longer backoff than a transient
  503/network error would get otherwise, and does retry the same model.

Scored jobs appear in the **"Recommended for you"** section on `/jobs`,
sorted by score, with a score badge in the job list, and under **Top
matches** on the dashboard.

## The job list on `/jobs`

The page opens with a **Sync & score** card: one row per aggregator with its
last sync time (amber if never or more than 48h ago), an `auto-sync off`
label when the cron skips it, and its **Sync** button (which reports
`Synced N jobs · skipped M remote US/Canada-only.`). **Sync all** syncs every
aggregator in turn; one failing doesn't stop the others and the failures are
named in the result. Below the header, a scoring line shows what's waiting
to be scored, with **Score new jobs** (see "Auto-match against your CV"). Auto-sync toggles and tracked boards stay in the collapsible **Manage
job sources** panel.


The filtered list is paginated, 50 per page (`?page=` in the URL). A search
box (`?q=`, matched against title/company/description) and a platform
dropdown (`?source=`) narrow it further, on top of whatever the preferences
filter already applies; both are plain GET params so the URL is shareable.
Each row has a checkbox; check some and hit **Discard selected** to delete
just those jobs. **Clear all non-matching jobs** (shown when preferences are
configured) deletes every job that currently fails the preferences filter in
one click. Both bulk-delete actions skip any job that already has an
`applications` row. Discard selected has an **Include tracked jobs** option
that also deletes jobs you are tracking (and your applications for them),
but never jobs another user is tracking.

Jobs you've applied to — your application is `applied`, `interviewing`,
`rejected` or `offer` — are left out of the list, its count, and
"Recommended for you"; they're on `/applications`. **Show applied jobs**
(next to the count, `?applied=1`, kept by search and paging) brings them
back; **Hide applied jobs** removes them again. Any job shown that has an
`applications` row gets its status as a badge, is shown dimmed, and sorts
to the end of the list. All of this is computed in SQL so it holds across
pages, not just within one page.

## Errors on `/jobs`

Track, Sync (boards and aggregators), Run (saved searches) and Add job all
return a result to the page: a failure (bad board token, an upstream API
error, LinkedIn rate-limit/block) is shown inline under the button instead of
throwing. The page sets `maxDuration = 300` so these actions get the full
function time limit.

A page that fails to render shows an error screen with **Try again** (re-renders
the page) and a link to the dashboard. A job id that doesn't exist — or isn't a
valid id — shows a not-found page linking back to `/jobs`; this is what an old
link to a closed or discarded job leads to.

## Sync progress indicator

Any Sync/Run/Discard/Clear button sets `aria-busy="true"` on itself while its
server action is in flight (`SubmitButton`, via React's `useFormStatus`).
Global CSS in `globals.css` keys off that attribute with a `:has()` selector
to dim the page and show an indeterminate progress bar at the top — no extra
state wiring, so it applies to every existing and future form on the page
automatically.

## Status bar (job page)

Right under the job's title (when you have a profile), a status bar shows:

- **✓ Mark as applied** while the job isn't tracked or its application is
  still `discovered`/`matched`/`drafted`/`ready`; otherwise a badge with the
  current status.
- A **Status** dropdown that saves as soon as a status is picked.
- Your latest match score, if any.

Both use `setApplicationStatus()`: it updates your application's status
(recording the change in the status history when it differs), or — when the
job isn't tracked yet — creates the application against your latest profile
(linked to your latest match for it, if any) with the chosen status and
records that.

## How to apply (job page)

A job whose description names e-mail addresses — or a Hacker News post with
links — shows a **How to apply** card (`extractApplyContacts()` in
`src/lib/apply-contacts.ts`):

- E-mail addresses, including `name [at] domain [dot] com` / `name(at)…`
  forms and `name at domain dot com` (a bare "at" counts only with a
  spelled-out "dot"). Each is a mail link with the subject
  `Application: <title> at <company>` and, if the application has a cover
  letter of at most 1800 characters, that letter as the body; a longer
  letter is left out of the link (copy it from the application card). Your
  CV is attached by hand in the mail app.
- Links in the text (up to 6), the ones that look like an application or
  careers page first; news.ycombinator.com links are left out.
- **I sent it — mark as applied** does the same as the status bar's
  **Mark as applied** (below). Nothing is sent by the app.

## Turning a job into a tracked application

On a job's detail page (`/jobs/[id]`), **Track in applications** creates an
`applications` row for it — status `matched` if a match score already exists
for it, otherwise `discovered` — which is what makes it show up on
`/applications`. Drafting a cover letter also creates this row if one doesn't
exist yet (with status `drafted`); if the row exists with status
`discovered` or `matched` it moves to `drafted`, while later statuses are
left as they are. Running a match on a tracked job whose status is
`discovered` moves it to `matched` and links the new score. The match card
shows the summary plus the strengths and gaps lists. Running a match again re-scores the same
job (button reads **Re-run match** once a score exists) — if Gemini fails or
is rate-limited, the error is shown inline next to the button and the button
stays there to retry.

## Editing an application

Once a job is tracked, its detail page shows a **Your application** card:
status dropdown, an editable cover letter (pre-filled with the Gemini draft,
with a **Copy** button) and free-text **Notes**. **Save** writes all three
(empty text is stored as null) and shows "Saved."; drafting a new letter
replaces the cover letter text. Cards on `/applications` show "cover letter"
/ "notes" when those fields are filled in.

## Status history and follow-ups

Every status change is logged in `application_status_events`
(`src/lib/status-history.ts`): tracking, matching, drafting, the kanban
(drag or dropdown) and the job page's status dropdown. Moving to the status
an application already has logs nothing. Migration `0006` backfilled one
event per existing application (its current status, dated at its last
update).

- The job page's **Your application** card lists the **History** (status
  and date, oldest first).
- Each kanban card shows how long it has been in its current stage ("applied
  3d ago" / "in this stage 5d ago"); `applied` cards at least
  `FOLLOW_UP_AFTER_DAYS` (14) old show **follow up**.
- The dashboard's **Follow up** card lists your applications still in
  `applied` 14+ days after they got there, oldest first, linking to the job.

## Discarding from the job page

A job that no user tracks has a **Discard this job** button on its page. It
deletes the job, records a `discarded` dismissal (as **Discard selected**
does) and returns to `/jobs`. A tracked job can't be discarded there.

## Job list rows

Each row on `/jobs` shows the title, company, location and age: "posted
… ago" from `postedAt` when the source gives one, otherwise "found … ago"
from `discoveredAt`. Badges show your latest match score for the job (across
your profiles; highlighted at 70+) and your application status if tracked.

"Recommended for you" lists your 10 best-scoring jobs for your latest
profile, using each job's most recent score (re-running a match replaces its
entry rather than adding another), with your application status if tracked.

## Dashboard

Stats: **Jobs in pool** (all jobs in the shared table), **Active
applications** (yours, excluding `rejected` and `offer`), **Matches scored**
(yours). A **Pipeline** card lists your application count per status (only
non-zero statuses) and links to `/applications`. **Top matches** lists up to
8 jobs whose latest score is 60 or more and that aren't in your
applications, best first. **Sync & score** is the same card as on `/jobs`
(per-aggregator Sync, Sync all, Score new jobs). **Boards & LinkedIn** lists
every tracked board and your saved searches with the time since last sync:
green under 24h, amber under 72h, red otherwise or never. Sources the daily
cron skips are muted and labelled `paused` (untracked board) or `auto-sync
off`.

## Profile upload

CV PDFs up to 4 MB are accepted (`serverActions.bodySizeLimit: "4mb"` in
`next.config.ts`; larger files get an inline error). Gemini's JSON replies
for CV parsing and matching go through `safeJsonParse()`: malformed output is
reported as a normal Gemini failure instead of crashing the action.

## Sign-in

Failed sign-ins are logged in `login_attempts` (`src/lib/login-limit.ts`).
After 5 failures for a username, or 20 from one IP (first
`x-forwarded-for` address), within 15 minutes, further attempts are refused
without checking the password and the login page says to wait. A successful
sign-in clears that username's failures; the cleanup cron deletes attempts
older than a day. Usernames are compared case-insensitively for this.

Visiting a page while signed out redirects to `/login?callbackUrl=<path>`;
after signing in you land on that page (only same-site paths are accepted,
otherwise `/dashboard`).

## Closed postings

Greenhouse/Lever/Ashby boards and RemoteOK return their complete current
listing on every sync. After each such sync (manual or cron),
`removeClosedJobs()` deletes that board's (or RemoteOK's) stored jobs that are no longer in the
listing — except jobs that have an `applications` row, which are kept. Their
match scores are deleted with them. A fetch that returns zero jobs removes
nothing. Arbeitnow, Remotive, Himalayas, Jobicy and LinkedIn are not treated
as full listings, so their jobs are only removed by the cleanup cron.

## Dismissed jobs

Removing a job from the shared pool records its `(source, externalId)`,
title and company in `dismissed_jobs` (`src/lib/dismissed.ts`), so syncs
don't re-insert it:

| Removed by | Reason | Kept out of syncs for |
| --- | --- | --- |
| **Discard selected** on `/jobs` | `discarded` | 180 days |
| **Clear all non-matching jobs** | `expired` | 30 days |
| Cleanup cron (below) | `expired` | 30 days |

A later `discarded` overrides an `expired` row. The cleanup cron prunes rows
past their period, after which a still-listed posting can come back.
`/jobs` has a collapsible **Recently discarded** list (latest 20 discards)
with **Allow again**, which deletes the row so the posting returns on the
next sync if it's still listed.

Tables added by a migration that hasn't been applied yet are tolerated
(`tolerateMissingTable()` in `src/lib/db/tolerant.ts`): reads return empty /
"not blocked", writes are skipped, with one console warning per table. This
covers `dismissed_jobs` (0005), `application_status_events` and
`login_attempts` (0006).

## Automatic cleanup

A second daily cron (`/api/cron/cleanup-jobs`, `0 8 * * *`, an hour after the
fetch cron) deletes jobs that are:

- older than **7 days** (by `discoveredAt`), **and**
- never scored **40 or more** (no `matches` row with `score >= 40` — unscored
  jobs and jobs scored as a poor fit both qualify), **and**
- never carried into an application (no `applications` row).

Their match rows go with them. Deleted jobs are recorded as `expired`
dismissals (see above), and expired dismissal rows are pruned in the same
run. Anything scored 40+ or applied-to is kept regardless of age. The same
run then scores new jobs (see "Auto-match against your CV"). Same
`CRON_SECRET` protection as the fetch cron.

## Everyday flow

1. Set your list once on `/preferences`.
2. Add the company boards you care about on `/jobs` (or just rely on the two
   aggregators).
3. In production, ignore it — the daily cron keeps things fresh and
   auto-scores new matches. Locally, hit Sync when you want to check.
4. Check "Recommended for you" and the filtered job list on `/jobs`.
5. Click into a job, draft a cover letter, and track it through
   `/applications`.

## Moving a card on `/applications`

Each card is draggable — drop it on another column to change its status.
Every card also keeps a status dropdown + **Update** button as a
non-drag alternative. Both call the same server action
(`updateApplicationStatus` in `src/app/applications/page.tsx`) and update the
card optimistically (`src/components/kanban-board.tsx`); on failure the move
is rolled back and an inline error is shown.

## Installing on a phone (PWA)
The app ships a web app manifest (`src/app/manifest.ts`, served at
`/manifest.webmanifest`) and icons in `public/icons/`, so it can be added to
a home screen and opens full-screen (standalone) at `/dashboard`.
- iOS Safari: Share → Add to Home Screen.
- Android Chrome: menu → Install app (or Add to Home screen).

The manifest and icons are public (excluded from the auth proxy matcher).
There's no service worker: nothing is cached offline, and every page still
needs network and a signed-in session.
