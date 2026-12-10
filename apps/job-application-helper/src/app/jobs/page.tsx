import { Badge, Card, CardContent, CardHeader, CardTitle } from "@repo/ui";
import { and, desc, eq, getTableColumns, ilike, or, sql } from "drizzle-orm";
import Link from "next/link";
import { requireUserId } from "@/lib/auth";
import { db } from "@/lib/db";
import { qualified } from "@/lib/db/sql";
import {
  aggregatorSettings,
  applications,
  jobs,
  jobSourceEnum,
  linkedinSavedSearches,
  matches,
  profiles,
  searchPreferences,
  syncStatus,
  trackedBoards,
} from "@/lib/db/schema";
import { DISMISS_RETENTION_DAYS, listRecentlyDiscarded } from "@/lib/dismissed";
import { formatTimeAgo } from "@/lib/format";
import { escapeLike, preferenceWhereClause } from "@/lib/preferences";
import { SyncScoreCard } from "@/components/sync-score-card";
import { AppShell } from "@/components/app-shell";
import { getScoringStatus } from "@/lib/auto-match";
import { SelectAllCheckbox } from "@/components/select-all-checkbox";
import { SubmitButton } from "@/components/submit-button";
import { clearUnmatchedJobs, discardSelectedJobs, restoreDismissedJob } from "./actions";
import { JobSources } from "./job-sources";
import { inputClass } from "./options";

// Server actions on this page (Sync, Run) inherit the route's time limit.
export const maxDuration = 300;

const PAGE_SIZE = 50;

const SOURCE_OPTIONS = jobSourceEnum.enumValues;

/** Statuses at which a job has been applied to; hidden from the list by default. */
const APPLIED_OR_LATER = ["applied", "interviewing", "rejected", "offer"] as const;

export default async function JobsPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string; q?: string; source?: string; applied?: string }>;
}) {
  const userId = await requireUserId();
  const { page: pageParam, q, source, applied } = await searchParams;
  const showApplied = applied === "1";
  const page = Math.max(1, Number(pageParam) || 1);
  const sourceFilter = SOURCE_OPTIONS.includes(source as (typeof SOURCE_OPTIONS)[number])
    ? (source as (typeof SOURCE_OPTIONS)[number])
    : undefined;

  // Independent reads run concurrently — each is a separate HTTP round trip on neon-http.
  const [
    boards,
    savedSearches,
    aggregatorSettingsRows,
    [prefs],
    [latestProfile],
    recentlyDiscarded,
    syncRows,
    scoring,
  ] = await Promise.all([
    db.select().from(trackedBoards).orderBy(desc(trackedBoards.createdAt)),
    userId
      ? db
          .select()
          .from(linkedinSavedSearches)
          .where(eq(linkedinSavedSearches.userId, userId))
          .orderBy(desc(linkedinSavedSearches.createdAt))
      : Promise.resolve([]),
    db.select().from(aggregatorSettings),
    userId
      ? db.select().from(searchPreferences).where(eq(searchPreferences.userId, userId)).limit(1)
      : Promise.resolve([]),
    userId
      ? db
          .select()
          .from(profiles)
          .where(eq(profiles.userId, userId))
          .orderBy(desc(profiles.createdAt))
          .limit(1)
      : Promise.resolve([]),
    listRecentlyDiscarded(),
    db.select().from(syncStatus),
    userId ? getScoringStatus(userId) : Promise.resolve(null),
  ]);
  const aggregatorAutoSync = new Map(
    aggregatorSettingsRows.map((row) => [row.id, row.autoSyncEnabled]),
  );
  const lastSynced = new Map(syncRows.map((row) => [row.id, row.lastSyncedAt]));

  // Jobs you've already applied to (or got further with) live on
  // /applications; they're left out here unless ?applied=1.
  const hideAppliedClause =
    userId && !showApplied
      ? sql`NOT EXISTS (
          SELECT 1 FROM ${applications}
          WHERE ${qualified(applications.jobId)} = ${qualified(jobs.id)}
            AND ${qualified(applications.userId)} = ${userId}
            AND ${qualified(applications.status)} IN (${sql.join(
              APPLIED_OR_LATER.map((status) => sql`${status}`),
              sql`, `,
            )})
        )`
      : undefined;

  // Filter in SQL before LIMIT — filtering in JS after truncating to a page
  // of recent rows would silently miss matches outside that page.
  const prefsClause = prefs ? preferenceWhereClause(prefs) : undefined;
  const extraClauses = [
    q
      ? or(
          ilike(jobs.title, `%${escapeLike(q)}%`),
          ilike(jobs.company, `%${escapeLike(q)}%`),
          ilike(jobs.rawDescription, `%${escapeLike(q)}%`),
        )
      : undefined,
    sourceFilter ? eq(jobs.source, sourceFilter) : undefined,
    hideAppliedClause,
  ].filter((clause): clause is NonNullable<typeof clause> => clause !== undefined);
  const whereClause =
    prefsClause && extraClauses.length > 0
      ? and(prefsClause, ...extraClauses)
      : extraClauses.length > 0
        ? and(...extraClauses)
        : prefsClause;
  // A tracked job that's still shown (not applied yet, or ?applied=1) sorts
  // to the end of the list (in SQL, so it holds across pages) and carries
  // its application status as a badge.
  const applicationStatusSql = userId
    ? sql<string | null>`(
        SELECT ${qualified(applications.status)} FROM ${applications}
        WHERE ${qualified(applications.jobId)} = ${qualified(jobs.id)} AND ${qualified(applications.userId)} = ${userId}
        ORDER BY ${qualified(applications.updatedAt)} DESC LIMIT 1
      )`
    : sql<string | null>`NULL`;
  const progressedRank = userId
    ? sql<number>`(CASE WHEN EXISTS (
        SELECT 1 FROM ${applications}
        WHERE ${qualified(applications.jobId)} = ${qualified(jobs.id)} AND ${qualified(applications.userId)} = ${userId}
      ) THEN 1 ELSE 0 END)`
    : sql<number>`0`;
  // Your most recent match score for the job, across your profiles.
  const scoreSql = userId
    ? sql<number | null>`(
        SELECT ${qualified(matches.score)} FROM ${matches}
        INNER JOIN ${profiles} ON ${qualified(profiles.id)} = ${qualified(matches.profileId)}
        WHERE ${qualified(matches.jobId)} = ${qualified(jobs.id)} AND ${qualified(profiles.userId)} = ${userId}
        ORDER BY ${qualified(matches.createdAt)} DESC LIMIT 1
      )`
    : sql<number | null>`NULL`;
  const [countRows, filteredJobs, latestScores] = await Promise.all([
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(jobs)
      .where(whereClause),
    db
      .select({
        ...getTableColumns(jobs),
        applicationStatus: applicationStatusSql,
        score: scoreSql,
      })
      .from(jobs)
      .where(whereClause)
      .orderBy(progressedRank, desc(jobs.discoveredAt))
      .limit(PAGE_SIZE)
      .offset((page - 1) * PAGE_SIZE),
    // Latest score per job (a re-run match adds a new row), best first.
    latestProfile
      ? db
          .selectDistinctOn([matches.jobId], {
            job: jobs,
            score: matches.score,
            applicationStatus: applicationStatusSql,
          })
          .from(matches)
          .innerJoin(jobs, eq(matches.jobId, jobs.id))
          .where(and(eq(matches.profileId, latestProfile.id), hideAppliedClause))
          .orderBy(matches.jobId, desc(matches.createdAt))
      : Promise.resolve([]),
  ]);
  const filteredCount = countRows[0]?.count ?? 0;
  const totalPages = Math.max(1, Math.ceil(filteredCount / PAGE_SIZE));
  const recommended = latestScores.sort((a, b) => b.score - a.score).slice(0, 10);

  const pageHref = (targetPage: number) => {
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    if (sourceFilter) params.set("source", sourceFilter);
    if (showApplied) params.set("applied", "1");
    params.set("page", String(targetPage));
    return `/jobs?${params.toString()}`;
  };

  const hrefWithout = (param: "q" | "source") => {
    const params = new URLSearchParams();
    if (q && param !== "q") params.set("q", q);
    if (sourceFilter && param !== "source") params.set("source", sourceFilter);
    if (showApplied) params.set("applied", "1");
    return params.toString() ? `/jobs?${params.toString()}` : "/jobs";
  };

  const appliedToggleHref = (() => {
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    if (sourceFilter) params.set("source", sourceFilter);
    if (!showApplied) params.set("applied", "1");
    return params.toString() ? `/jobs?${params.toString()}` : "/jobs";
  })();

  return (
    <AppShell>
      <div className="space-y-8">
        <div className="flex items-center justify-between gap-4">
          <div className="space-y-1">
            <h1 className="text-2xl font-semibold tracking-tight">Jobs</h1>
            <p className="text-sm text-muted">
              Track boards, sync aggregators, or paste one in by hand.
            </p>
          </div>
          <Link href="/preferences" className="shrink-0 text-sm text-accent hover:underline">
            Search preferences →
          </Link>
        </div>

        <SyncScoreCard lastSynced={lastSynced} autoSync={aggregatorAutoSync} scoring={scoring} />

        {recommended.length > 0 && (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Recommended for you</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {recommended.map(({ job, score, applicationStatus }) => (
                <Link
                  key={job.id}
                  href={`/jobs/${job.id}`}
                  className="flex items-center justify-between gap-3 rounded-md border border-border p-3 text-sm transition-colors hover:border-accent/40"
                >
                  <span className="min-w-0 truncate">
                    {job.title} <span className="text-muted">— {job.company}</span>
                  </span>
                  <span className="flex shrink-0 items-center gap-1.5">
                    {applicationStatus ? (
                      <Badge variant="outline" className="capitalize">
                        {applicationStatus}
                      </Badge>
                    ) : null}
                    <Badge variant={score >= 70 ? "accent" : "default"} className="tabular-nums">
                      {score}/100
                    </Badge>
                  </span>
                </Link>
              ))}
            </CardContent>
          </Card>
        )}

        <JobSources
          boards={boards}
          savedSearches={savedSearches}
          aggregatorAutoSync={aggregatorAutoSync}
        />

        <Card>
          <CardHeader className="flex-row items-start justify-between gap-3 space-y-0">
            <div>
              <CardTitle className="text-base">
                {prefs ? "Jobs matching preferences" : "Jobs"}
              </CardTitle>
              <p className="mt-1 text-xs text-muted">
                {filteredCount} total · showing {filteredJobs.length} · page {page} of {totalPages}
                {userId ? (
                  <>
                    {" · "}
                    <Link href={appliedToggleHref} className="text-accent hover:underline">
                      {showApplied ? "Hide applied jobs" : "Show applied jobs"}
                    </Link>
                  </>
                ) : null}
              </p>
            </div>
            {prefs ? (
              <form action={clearUnmatchedJobs}>
                <SubmitButton
                  size="sm"
                  variant="ghost"
                  className="text-red-500"
                  pendingText="Clearing…"
                >
                  Clear all non-matching jobs
                </SubmitButton>
              </form>
            ) : null}
          </CardHeader>
          <CardContent className="space-y-3">
            <form className="flex flex-wrap items-end gap-2" action="/jobs">
              {showApplied ? <input type="hidden" name="applied" value="1" /> : null}
              <div className="flex-1 space-y-1">
                <label htmlFor="jobs-search-q" className="text-xs text-muted">
                  Search
                </label>
                <input
                  id="jobs-search-q"
                  name="q"
                  defaultValue={q ?? ""}
                  placeholder="Title, company, description…"
                  className={inputClass}
                />
              </div>
              <div className="w-auto space-y-1">
                <label htmlFor="jobs-search-source" className="text-xs text-muted">
                  Platform
                </label>
                <select
                  id="jobs-search-source"
                  name="source"
                  defaultValue={sourceFilter ?? ""}
                  className={`${inputClass} w-auto`}
                >
                  <option value="">Any platform</option>
                  {SOURCE_OPTIONS.map((value) => (
                    <option key={value} value={value}>
                      {value}
                    </option>
                  ))}
                </select>
              </div>
              <SubmitButton size="sm" variant="outline" pendingText="Filtering…">
                Search
              </SubmitButton>
            </form>

            {q || sourceFilter ? (
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                <span className="text-muted">Filtering by:</span>
                {q ? (
                  <Link
                    href={hrefWithout("q")}
                    className="inline-flex items-center gap-1 rounded-full border border-border px-2 py-0.5 hover:border-accent/40"
                  >
                    “{q}” <span aria-hidden="true">×</span>
                    <span className="sr-only">Remove search filter</span>
                  </Link>
                ) : null}
                {sourceFilter ? (
                  <Link
                    href={hrefWithout("source")}
                    className="inline-flex items-center gap-1 rounded-full border border-border px-2 py-0.5 capitalize hover:border-accent/40"
                  >
                    {sourceFilter} <span aria-hidden="true">×</span>
                    <span className="sr-only">Remove platform filter</span>
                  </Link>
                ) : null}
                <Link href="/jobs" className="text-accent hover:underline">
                  Clear all
                </Link>
              </div>
            ) : null}

            {filteredJobs.length === 0 ? (
              <p className="text-sm text-muted">
                {q || sourceFilter
                  ? "No jobs match this search — try different keywords or clear the filters."
                  : prefs
                    ? "No jobs match your search preferences yet."
                    : "No jobs yet."}
              </p>
            ) : (
              <form action={discardSelectedJobs} className="space-y-2">
                <div className="flex items-center gap-2 border-b border-border pb-2 text-xs text-muted">
                  <label className="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center">
                    <SelectAllCheckbox name="jobIds" />
                  </label>
                  <span>Select all on this page</span>
                </div>
                <ul className="space-y-2">
                  {filteredJobs.map((job) => (
                    <li
                      key={job.id}
                      className={`flex items-center gap-2 rounded-md border border-border p-3 text-sm transition-colors hover:border-accent/40 ${
                        job.applicationStatus ? "opacity-60" : ""
                      }`}
                    >
                      <label className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center">
                        <input
                          type="checkbox"
                          name="jobIds"
                          value={job.id}
                          className="h-4 w-4 accent-accent"
                        />
                      </label>
                      <Link
                        href={`/jobs/${job.id}`}
                        className="flex min-w-0 flex-1 items-center justify-between gap-3"
                      >
                        <span className="min-w-0 space-y-0.5">
                          <span className="block truncate font-medium">
                            {job.title}{" "}
                            <span className="font-normal text-muted">— {job.company}</span>
                          </span>
                          <span className="block truncate text-xs text-muted">
                            {job.location ? `${job.location} · ` : ""}
                            {job.postedAt
                              ? `posted ${formatTimeAgo(job.postedAt)}`
                              : `found ${formatTimeAgo(job.discoveredAt)}`}
                          </span>
                        </span>
                        <span className="flex shrink-0 items-center gap-1.5">
                          {job.score !== null ? (
                            <Badge
                              variant={job.score >= 70 ? "accent" : "default"}
                              className="tabular-nums"
                              title="Your latest match score"
                            >
                              {Math.round(job.score)}
                            </Badge>
                          ) : null}
                          {job.applicationStatus ? (
                            <Badge variant="accent" className="capitalize">
                              {job.applicationStatus}
                            </Badge>
                          ) : null}
                          <Badge variant="outline">{job.source}</Badge>
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
                <div className="flex flex-wrap items-center gap-3">
                  <SubmitButton
                    size="sm"
                    variant="outline"
                    className="text-red-500"
                    pendingText="Discarding…"
                  >
                    Discard selected
                  </SubmitButton>
                  <label className="flex items-center gap-1.5 text-xs text-muted">
                    <input
                      type="checkbox"
                      name="includeTracked"
                      value="true"
                      className="h-3.5 w-3.5 accent-accent"
                    />
                    Include tracked jobs (also deletes their application history)
                  </label>
                </div>
              </form>
            )}

            {totalPages > 1 ? (
              <div className="flex items-center justify-center gap-3 pt-2 text-sm">
                {page > 1 ? (
                  <Link
                    href={pageHref(page - 1)}
                    className="rounded-md border border-border px-2.5 py-1 text-xs transition-colors hover:border-accent/40"
                  >
                    ← Prev
                  </Link>
                ) : (
                  <span className="rounded-md border border-border px-2.5 py-1 text-xs text-muted opacity-50">
                    ← Prev
                  </span>
                )}
                <span className="text-xs text-muted">
                  Page {page} of {totalPages}
                </span>
                {page < totalPages ? (
                  <Link
                    href={pageHref(page + 1)}
                    className="rounded-md border border-border px-2.5 py-1 text-xs transition-colors hover:border-accent/40"
                  >
                    Next →
                  </Link>
                ) : (
                  <span className="rounded-md border border-border px-2.5 py-1 text-xs text-muted opacity-50">
                    Next →
                  </span>
                )}
              </div>
            ) : null}
          </CardContent>
        </Card>

        {recentlyDiscarded.length > 0 ? (
          <details className="group rounded-lg border border-border">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 p-4 marker:content-none">
              <span className="text-sm font-medium">Recently discarded</span>
              <span className="flex items-center gap-2 text-xs text-muted">
                {recentlyDiscarded.length} shown · kept out of syncs for{" "}
                {DISMISS_RETENTION_DAYS.discarded} days
                <span className="inline-block transition-transform group-open:rotate-180">▾</span>
              </span>
            </summary>
            <ul className="space-y-2 border-t border-border p-4">
              {recentlyDiscarded.map((dismissed) => (
                <li
                  key={`${dismissed.source}:${dismissed.externalId}`}
                  className="flex items-center justify-between gap-2 rounded-md border border-border p-2 text-sm"
                >
                  <span className="min-w-0 truncate">
                    {dismissed.title ?? dismissed.externalId}{" "}
                    <span className="text-muted">
                      {dismissed.company ? `— ${dismissed.company} · ` : ""}
                      {formatTimeAgo(dismissed.dismissedAt)}
                    </span>
                  </span>
                  <form action={restoreDismissedJob} className="shrink-0">
                    <input type="hidden" name="source" value={dismissed.source} />
                    <input type="hidden" name="externalId" value={dismissed.externalId} />
                    <SubmitButton size="sm" variant="ghost" pendingText="Restoring…">
                      Allow again
                    </SubmitButton>
                  </form>
                </li>
              ))}
            </ul>
            <p className="px-4 pb-4 text-xs text-muted">
              &ldquo;Allow again&rdquo; lets the posting return on the next sync, if it&apos;s still
              listed.
            </p>
          </details>
        ) : null}
      </div>
    </AppShell>
  );
}
