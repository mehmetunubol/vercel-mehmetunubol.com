import { and, desc, eq, inArray, lt, or } from "drizzle-orm";
import { db } from "@/lib/db";
import { dismissedJobs, type dismissReasonEnum, type jobSourceEnum } from "@/lib/db/schema";

type JobSource = (typeof jobSourceEnum.enumValues)[number];
type DismissReason = (typeof dismissReasonEnum.enumValues)[number];

export interface DismissableJob {
  source: JobSource;
  externalId: string;
  title?: string | null;
  company?: string | null;
}

// How long a dismissal suppresses a posting before it may come back on a
// later sync (if it's still live). Bulk/automatic removals are short-lived so
// a changed preference can bring jobs back; a deliberate discard lasts longer.
export const DISMISS_RETENTION_DAYS: Record<DismissReason, number> = {
  expired: 30,
  discarded: 180,
};

export function dismissKey(source: string, externalId: string): string {
  return `${source}::${externalId}`;
}

/**
 * True for Postgres "relation does not exist" (42P01). The dismissed_jobs
 * table arrives via a manually applied migration; until it exists every
 * function here degrades to "nothing dismissed" instead of failing syncs.
 */
export function isMissingTableError(error: unknown): boolean {
  for (let current: unknown = error; current; current = (current as { cause?: unknown }).cause) {
    if ((current as { code?: unknown }).code === "42P01") return true;
  }
  return false;
}

let warnedMissingTable = false;
function warnMissingTable() {
  if (warnedMissingTable) return;
  warnedMissingTable = true;
  console.warn(
    "dismissed_jobs table is missing — run `pnpm db:migrate`. Dismissals are not remembered until then.",
  );
}

/** Keys (`source::externalId`) of the given jobs that are currently dismissed. */
export async function findDismissedKeys(
  candidates: Pick<DismissableJob, "source" | "externalId">[],
): Promise<Set<string>> {
  if (candidates.length === 0) return new Set();
  const externalIds = [...new Set(candidates.map((job) => job.externalId))];
  try {
    const rows = await db
      .select({ source: dismissedJobs.source, externalId: dismissedJobs.externalId })
      .from(dismissedJobs)
      .where(inArray(dismissedJobs.externalId, externalIds));
    return new Set(rows.map((row) => dismissKey(row.source, row.externalId)));
  } catch (error) {
    if (isMissingTableError(error)) {
      warnMissingTable();
      return new Set();
    }
    throw error;
  }
}

/** Every dismissed externalId for one source — for skipping work before fetching details (LinkedIn). */
export async function loadDismissedIds(source: JobSource): Promise<Set<string>> {
  try {
    const rows = await db
      .select({ externalId: dismissedJobs.externalId })
      .from(dismissedJobs)
      .where(eq(dismissedJobs.source, source));
    return new Set(rows.map((row) => row.externalId));
  } catch (error) {
    if (isMissingTableError(error)) {
      warnMissingTable();
      return new Set();
    }
    throw error;
  }
}

/**
 * Remembers removed jobs. A "discarded" dismissal overrides an earlier
 * "expired" one (it lasts longer); re-dismissing refreshes the timestamp.
 * Never throws for a missing table — the delete it accompanies still happens.
 */
export async function recordDismissed(
  removed: DismissableJob[],
  reason: DismissReason,
): Promise<void> {
  if (removed.length === 0) return;
  const rows = removed.map((job) => ({
    source: job.source,
    externalId: job.externalId,
    title: job.title?.slice(0, 256) ?? null,
    company: job.company?.slice(0, 256) ?? null,
    reason,
  }));
  try {
    for (let i = 0; i < rows.length; i += 500) {
      await db
        .insert(dismissedJobs)
        .values(rows.slice(i, i + 500))
        .onConflictDoUpdate({
          target: [dismissedJobs.source, dismissedJobs.externalId],
          set:
            reason === "discarded"
              ? { reason, dismissedAt: new Date() }
              : { dismissedAt: new Date() },
        });
    }
  } catch (error) {
    if (isMissingTableError(error)) {
      warnMissingTable();
      return;
    }
    throw error;
  }
}

/** Drops dismissals older than their retention, so still-live postings can return. */
export async function pruneDismissed(now = Date.now()): Promise<number> {
  const cutoff = (reason: DismissReason) =>
    new Date(now - DISMISS_RETENTION_DAYS[reason] * 86_400_000);
  try {
    const deleted = await db
      .delete(dismissedJobs)
      .where(
        or(
          and(
            eq(dismissedJobs.reason, "expired"),
            lt(dismissedJobs.dismissedAt, cutoff("expired")),
          ),
          and(
            eq(dismissedJobs.reason, "discarded"),
            lt(dismissedJobs.dismissedAt, cutoff("discarded")),
          ),
        ),
      )
      .returning({ externalId: dismissedJobs.externalId });
    return deleted.length;
  } catch (error) {
    if (isMissingTableError(error)) {
      warnMissingTable();
      return 0;
    }
    throw error;
  }
}

/** Most recent user discards, for the "Recently discarded" list on /jobs. */
export async function listRecentlyDiscarded(limit = 20) {
  try {
    return await db
      .select()
      .from(dismissedJobs)
      .where(eq(dismissedJobs.reason, "discarded"))
      .orderBy(desc(dismissedJobs.dismissedAt))
      .limit(limit);
  } catch (error) {
    if (isMissingTableError(error)) {
      warnMissingTable();
      return [];
    }
    throw error;
  }
}

/** Forgets a dismissal; the posting comes back on the next sync if it's still live. */
export async function restoreDismissed(source: JobSource, externalId: string): Promise<void> {
  await db
    .delete(dismissedJobs)
    .where(and(eq(dismissedJobs.source, source), eq(dismissedJobs.externalId, externalId)));
}
