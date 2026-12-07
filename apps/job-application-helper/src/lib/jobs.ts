import { and, eq, inArray, notExists, notInArray, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { dismissKey, findDismissedKeys } from "@/lib/dismissed";
import { applications, jobs, syncStatus, type jobSourceEnum } from "@/lib/db/schema";

export interface NormalizedJob {
  source: (typeof jobSourceEnum.enumValues)[number];
  externalId: string;
  url: string;
  title: string;
  company: string;
  location?: string;
  rawDescription: string;
  postedAt?: Date;
}

const BATCH_SIZE = 200;

// varchar limits in schema.ts — longer values would make Postgres reject the
// whole batch, so they are cut to fit instead.
const MAX_LENGTH = { externalId: 256, title: 256, company: 256, location: 256 } as const;

function truncate(value: string, max: number): string {
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

/**
 * Makes a fetched batch safe to upsert: drops repeated (source, externalId)
 * pairs, keeping the last one — Postgres refuses an ON CONFLICT upsert that
 * touches the same row twice in one statement, which would fail the whole
 * sync — and truncates fields to their column lengths. Jobs whose externalId
 * exceeds the column length are dropped (truncating could collide).
 */
export function prepareJobsForUpsert(normalized: NormalizedJob[]): NormalizedJob[] {
  const byKey = new Map<string, NormalizedJob>();
  for (const job of normalized) {
    if (!job.externalId || job.externalId.length > MAX_LENGTH.externalId) continue;
    byKey.set(`${job.source}::${job.externalId}`, {
      ...job,
      title: truncate(job.title, MAX_LENGTH.title),
      company: truncate(job.company, MAX_LENGTH.company),
      location: job.location ? truncate(job.location, MAX_LENGTH.location) : job.location,
    });
  }
  return [...byKey.values()];
}

export async function upsertJobs(fetched: NormalizedJob[], trackedBoardId?: string) {
  const prepared = prepareJobsForUpsert(fetched);
  // Jobs discarded on /jobs or removed by cleanup stay out (see dismissed.ts).
  const dismissed = await findDismissedKeys(prepared);
  const normalized = prepared.filter(
    (job) => !dismissed.has(dismissKey(job.source, job.externalId)),
  );
  if (normalized.length === 0) return { processed: 0 };

  for (let i = 0; i < normalized.length; i += BATCH_SIZE) {
    const batch = normalized.slice(i, i + BATCH_SIZE).map((job) => ({ ...job, trackedBoardId }));

    await db
      .insert(jobs)
      .values(batch)
      .onConflictDoUpdate({
        target: [jobs.source, jobs.externalId],
        set: {
          url: sql`excluded.url`,
          title: sql`excluded.title`,
          company: sql`excluded.company`,
          location: sql`excluded.location`,
          rawDescription: sql`excluded.raw_description`,
          postedAt: sql`excluded.posted_at`,
        },
      });
  }

  return { processed: normalized.length };
}

/** Records when an aggregator (or any non-tracked-board target) last synced. */
export async function recordSyncStatus(id: string) {
  await db
    .insert(syncStatus)
    .values({ id, lastSyncedAt: new Date() })
    .onConflictDoUpdate({ target: syncStatus.id, set: { lastSyncedAt: new Date() } });
}

/**
 * For sources that return their *complete* current listing on every fetch
 * (a Greenhouse/Lever board, RemoteOK), any stored job from that listing
 * that's missing from the latest fetch has been closed. Deletes those —
 * except jobs someone tracks in applications, which are kept so their
 * history stays intact. An empty fetch is ignored (an API hiccup must not
 * wipe a board). Not for incremental sources (Arbeitnow, LinkedIn).
 */
export async function removeClosedJobs(
  scope: { source: NormalizedJob["source"]; trackedBoardId?: string },
  fetched: Pick<NormalizedJob, "externalId">[],
): Promise<{ removed: number }> {
  if (fetched.length === 0) return { removed: 0 };
  const liveIds = [...new Set(fetched.map((job) => job.externalId))];

  const removed = await db
    .delete(jobs)
    .where(
      and(
        eq(jobs.source, scope.source),
        scope.trackedBoardId ? eq(jobs.trackedBoardId, scope.trackedBoardId) : undefined,
        notInArray(jobs.externalId, liveIds),
        notExists(db.select().from(applications).where(eq(applications.jobId, jobs.id))),
      ),
    )
    .returning({ id: jobs.id });
  return { removed: removed.length };
}

/**
 * Deletes the given postings of one source unless someone tracks them in
 * applications. For postings a sync decided not to keep (e.g. remote jobs
 * limited to North America) that were stored before.
 */
export async function removeUntrackedJobs(
  source: NormalizedJob["source"],
  externalIds: string[],
): Promise<number> {
  if (externalIds.length === 0) return 0;
  const removed = await db
    .delete(jobs)
    .where(
      and(
        eq(jobs.source, source),
        inArray(jobs.externalId, [...new Set(externalIds)]),
        notExists(db.select().from(applications).where(eq(applications.jobId, jobs.id))),
      ),
    )
    .returning({ id: jobs.id });
  return removed.length;
}
