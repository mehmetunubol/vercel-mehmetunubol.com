import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle } from "@repo/ui";
import { and, desc, eq, gte, notExists, sql } from "drizzle-orm";
import Link from "next/link";
import { requireUserId } from "@/lib/auth";
import { db } from "@/lib/db";
import {
  aggregatorSettings,
  applicationStatusEnum,
  applications,
  jobs,
  linkedinSavedSearches,
  matches,
  profiles,
  syncStatus,
  trackedBoards,
} from "@/lib/db/schema";
import { scoreNewJobsAction, syncAllAggregators } from "@/app/jobs/actions";
import { ActionForm } from "@/components/action-form";
import { AggregatorSyncList } from "@/components/aggregator-sync-list";
import { AppShell } from "@/components/app-shell";
import { countUnscoredJobs } from "@/lib/auto-match";
import { formatTimeAgo } from "@/lib/format";
import { FOLLOW_UP_AFTER_DAYS, listFollowUps } from "@/lib/status-history";

/** Dot + text color for a sync target — lets a stale target stand out from a fresh one at a glance. */
function syncFreshness(date: Date | null, paused: boolean): { dot: string; text: string } {
  if (paused) return { dot: "bg-muted/40", text: "text-muted" };
  if (!date) return { dot: "bg-red-500", text: "text-red-500" };

  const diffHours = (Date.now() - date.getTime()) / 3_600_000;
  if (diffHours < 24) return { dot: "bg-accent", text: "text-muted" };
  if (diffHours < 72) return { dot: "bg-amber-500", text: "text-amber-500" };
  return { dot: "bg-red-500", text: "text-red-500" };
}

const TOP_MATCH_MIN_SCORE = 60;

export default async function DashboardPage() {
  const userId = await requireUserId();

  const countSql = sql<number>`count(*)::int`;
  const [
    jobCountRows,
    applicationRows,
    matchCountRows,
    boards,
    aggregatorSyncs,
    savedSearches,
    aggregatorToggles,
  ] = userId
    ? await Promise.all([
        db.select({ count: countSql }).from(jobs),
        db.select().from(applications).where(eq(applications.userId, userId)),
        db
          .select({ count: countSql })
          .from(matches)
          .innerJoin(profiles, eq(matches.profileId, profiles.id))
          .where(eq(profiles.userId, userId)),
        db.select().from(trackedBoards).orderBy(desc(trackedBoards.createdAt)),
        db.select().from(syncStatus),
        db
          .select()
          .from(linkedinSavedSearches)
          .where(eq(linkedinSavedSearches.userId, userId))
          .orderBy(desc(linkedinSavedSearches.createdAt)),
        db.select().from(aggregatorSettings),
      ])
    : [[], [], [], [], [], [], []];
  const jobCount = jobCountRows[0]?.count ?? 0;
  const matchCount = matchCountRows[0]?.count ?? 0;

  const aggregatorSyncMap = new Map(aggregatorSyncs.map((row) => [row.id, row.lastSyncedAt]));
  const aggregatorAutoSync = new Map(aggregatorToggles.map((row) => [row.id, row.autoSyncEnabled]));
  // `inactive` targets aren't refreshed by the daily cron, so a stale time
  // there is expected — shown muted with the reason instead of red.
  const syncTargets: { label: string; lastSyncedAt: Date | null; inactive: string | null }[] = [
    ...boards.map((board) => ({
      label: `${board.companyName} (${board.source})`,
      lastSyncedAt: board.lastFetchedAt,
      inactive: !board.active ? "paused" : !board.autoSyncEnabled ? "auto-sync off" : null,
    })),
    ...savedSearches.map((search) => ({
      label: `${search.name} (LinkedIn)`,
      lastSyncedAt: search.lastRunAt,
      inactive: search.active ? null : "auto-sync off",
    })),
  ];

  const activeApplications = applicationRows.filter(
    (application) => application.status !== "rejected" && application.status !== "offer",
  ).length;

  const stats = [
    { label: "Jobs in pool", value: jobCount },
    { label: "Active applications", value: activeApplications },
    { label: "Matches scored", value: matchCount },
  ];

  const [followUps, unscoredCount, topMatchRows] = userId
    ? await Promise.all([
        listFollowUps(userId),
        countUnscoredJobs(userId),
        // Latest score per job, for jobs you haven't started an application for.
        db
          .selectDistinctOn([matches.jobId], {
            jobId: jobs.id,
            title: jobs.title,
            company: jobs.company,
            location: jobs.location,
            score: matches.score,
          })
          .from(matches)
          .innerJoin(profiles, eq(matches.profileId, profiles.id))
          .innerJoin(jobs, eq(matches.jobId, jobs.id))
          .where(
            and(
              eq(profiles.userId, userId),
              gte(matches.score, TOP_MATCH_MIN_SCORE),
              notExists(
                db
                  .select({ one: sql`1` })
                  .from(applications)
                  .where(and(eq(applications.jobId, jobs.id), eq(applications.userId, userId))),
              ),
            ),
          )
          .orderBy(matches.jobId, desc(matches.createdAt)),
      ])
    : [[], 0, []];
  const topMatches = [...topMatchRows].sort((a, b) => b.score - a.score).slice(0, 8);

  const statusCounts = applicationStatusEnum.enumValues
    .map((status) => ({
      status,
      count: applicationRows.filter((application) => application.status === status).length,
    }))
    .filter((entry) => entry.count > 0);

  return (
    <AppShell>
      <div className="space-y-8">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">Dashboard</h1>
          <p className="text-sm text-muted">
            Job intake, CV matching, and cover-letter drafting in one place — you still click
            submit.
          </p>
        </div>

        <div className="grid grid-cols-3 gap-3">
          {stats.map((stat) => (
            <Card
              key={stat.label}
              className="border-l-2 border-l-accent/50 p-4 transition-colors hover:border-l-accent"
            >
              <p className="text-3xl font-semibold tabular-nums">{stat.value}</p>
              <p className="mt-1 text-[11px] font-medium tracking-wide text-muted uppercase">
                {stat.label}
              </p>
            </Card>
          ))}
        </div>

        {statusCounts.length > 0 ? (
          <Link href="/applications" className="block">
            <Card className="p-4 transition-colors hover:border-accent/40">
              <p className="mb-2 text-[11px] font-medium tracking-wide text-muted uppercase">
                Pipeline
              </p>
              <div className="flex flex-wrap gap-2">
                {statusCounts.map(({ status, count }) => (
                  <Badge key={status} variant="outline" className="capitalize tabular-nums">
                    {status} · {count}
                  </Badge>
                ))}
              </div>
            </Card>
          </Link>
        ) : null}

        {followUps.length > 0 ? (
          <Card className="border-amber-500/40">
            <CardHeader>
              <CardTitle className="text-base">Follow up</CardTitle>
              <CardDescription>
                Applied {FOLLOW_UP_AFTER_DAYS}+ days ago with no status change since.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
              {followUps.map((item) => (
                <Link
                  key={item.applicationId}
                  href={`/jobs/${item.jobId}`}
                  className="flex items-center justify-between gap-3 rounded-md border border-border p-2 text-sm transition-colors hover:border-accent/40"
                >
                  <span className="min-w-0 truncate">
                    {item.title} <span className="text-muted">— {item.company}</span>
                  </span>
                  <span className="shrink-0 text-xs text-amber-500 tabular-nums">
                    applied {formatTimeAgo(item.appliedAt)}
                  </span>
                </Link>
              ))}
            </CardContent>
          </Card>
        ) : null}

        {topMatches.length > 0 ? (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Top matches</CardTitle>
              <CardDescription>
                Scored {TOP_MATCH_MIN_SCORE}+ and not in your applications yet.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
              {topMatches.map((match) => (
                <Link
                  key={match.jobId}
                  href={`/jobs/${match.jobId}`}
                  className="flex items-center justify-between gap-3 rounded-md border border-border p-2 text-sm transition-colors hover:border-accent/40"
                >
                  <span className="min-w-0 truncate">
                    {match.title} <span className="text-muted">— {match.company}</span>
                    {match.location ? (
                      <span className="text-xs text-muted"> · {match.location}</span>
                    ) : null}
                  </span>
                  <Badge
                    variant={match.score >= 70 ? "accent" : "default"}
                    className="shrink-0 tabular-nums"
                  >
                    {Math.round(match.score)}
                  </Badge>
                </Link>
              ))}
            </CardContent>
          </Card>
        ) : null}

        <Card>
          <CardHeader className="flex-row flex-wrap items-start justify-between gap-3 space-y-0">
            <div>
              <CardTitle className="text-base">Sync & score</CardTitle>
              <CardDescription>
                Daily at 07:00 UTC; new matching jobs are scored at 08:00 UTC.
                {unscoredCount > 0 ? ` ${unscoredCount} waiting to be scored.` : ""}
              </CardDescription>
            </div>
            <div className="flex flex-wrap items-start gap-2">
              <ActionForm
                action={syncAllAggregators}
                submitLabel="Sync all"
                pendingText="Syncing every source…"
                size="sm"
              />
              {unscoredCount > 0 ? (
                <ActionForm
                  action={scoreNewJobsAction}
                  submitLabel="Score new jobs"
                  pendingText="Scoring…"
                  size="sm"
                  variant="outline"
                />
              ) : null}
            </div>
          </CardHeader>
          <CardContent>
            <AggregatorSyncList lastSynced={aggregatorSyncMap} autoSync={aggregatorAutoSync} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Boards & LinkedIn</CardTitle>
            <CardDescription>
              Last sync per tracked board and saved search. The daily cron refreshes everything
              without a muted label.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {syncTargets.length === 0 ? (
              <p className="text-xs text-muted">No tracked boards or LinkedIn searches.</p>
            ) : null}
            {syncTargets.map((target) => {
              const freshness = syncFreshness(target.lastSyncedAt, target.inactive !== null);
              return (
                <div
                  key={target.label}
                  className="flex items-center justify-between gap-2 rounded-md border border-border p-2 text-sm"
                >
                  <span className="flex min-w-0 items-center gap-2 truncate">
                    <span
                      className={`h-1.5 w-1.5 shrink-0 rounded-full ${freshness.dot}`}
                      aria-hidden="true"
                    />
                    {target.label}{" "}
                    {target.inactive ? <Badge variant="default">{target.inactive}</Badge> : null}
                  </span>
                  <span className={`shrink-0 tabular-nums ${freshness.text}`}>
                    {formatTimeAgo(target.lastSyncedAt)}
                  </span>
                </div>
              );
            })}
          </CardContent>
        </Card>

        <div className="grid gap-4 sm:grid-cols-3">
          <Link href="/jobs" className="group">
            <Card className="h-full transition-colors group-hover:border-accent/40">
              <CardHeader>
                <CardTitle className="flex items-center justify-between gap-2 group-hover:text-accent">
                  Jobs <span aria-hidden="true">→</span>
                </CardTitle>
                <CardDescription>Track boards, sync aggregators, paste postings.</CardDescription>
              </CardHeader>
            </Card>
          </Link>
          <Link href="/applications" className="group">
            <Card className="h-full transition-colors group-hover:border-accent/40">
              <CardHeader>
                <CardTitle className="flex items-center justify-between gap-2 group-hover:text-accent">
                  Applications <span aria-hidden="true">→</span>
                </CardTitle>
                <CardDescription>Kanban board across every application status.</CardDescription>
              </CardHeader>
            </Card>
          </Link>
          <Link href="/preferences" className="group">
            <Card className="h-full transition-colors group-hover:border-accent/40">
              <CardHeader>
                <CardTitle className="flex items-center justify-between gap-2 group-hover:text-accent">
                  Search preferences <span aria-hidden="true">→</span>
                </CardTitle>
                <CardDescription>Keywords and locations that filter the Jobs list.</CardDescription>
              </CardHeader>
            </Card>
          </Link>
        </div>
      </div>
    </AppShell>
  );
}
