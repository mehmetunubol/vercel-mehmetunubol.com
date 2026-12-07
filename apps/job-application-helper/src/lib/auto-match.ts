import { and, desc, eq, notExists, sql, type SQL } from "drizzle-orm";
import { db } from "@/lib/db";
import { jobs, matches, profiles, searchPreferences } from "@/lib/db/schema";
import { isGeminiQuotaExhaustedForToday } from "@/lib/gemini";
import { matchJobsBatch } from "@/lib/matching";
import { preferenceWhereClause } from "@/lib/preferences";
import { profileDataSchema } from "@/lib/profile-schema";

// Gemini's free tier caps requests per model per day (20 each), and that
// budget is shared with manual matches, cover letters and CV parsing. So
// auto-match scores JOBS_PER_REQUEST jobs per request and spends at most a
// fixed number of requests per run, leaving the rest of the day's quota for
// the buttons.
export const JOBS_PER_REQUEST = 8;
export const DAILY_RUN_MAX_REQUESTS = 8;
export const MANUAL_RUN_MAX_REQUESTS = 3;

export interface AutoMatchResult {
  matched: number;
  /** Jobs that pass your preferences and still have no score. */
  remaining: number;
  skipped?: string;
}

/** Jobs passing the user's preferences that have no score for this profile yet. */
function unscoredWhere(prefs: Parameters<typeof preferenceWhereClause>[0], profileId: string) {
  const conditions: SQL[] = [
    notExists(
      db
        .select({ one: sql`1` })
        .from(matches)
        .where(and(eq(matches.jobId, jobs.id), eq(matches.profileId, profileId))),
    ),
  ];
  const prefsClause = preferenceWhereClause(prefs);
  if (prefsClause) conditions.push(prefsClause);
  return and(...conditions);
}

async function loadContext(userId: string) {
  const [[prefs], [profile]] = await Promise.all([
    db.select().from(searchPreferences).where(eq(searchPreferences.userId, userId)).limit(1),
    db
      .select()
      .from(profiles)
      .where(eq(profiles.userId, userId))
      .orderBy(desc(profiles.createdAt))
      .limit(1),
  ]);
  return { prefs, profile };
}

export type ScoringStatus =
  { state: "no-preferences" } | { state: "no-profile" } | { state: "ready"; unscored: number };

/** Whether scoring can run for this user, and how many jobs are waiting. */
export async function getScoringStatus(userId: string): Promise<ScoringStatus> {
  const { prefs, profile } = await loadContext(userId);
  if (!prefs) return { state: "no-preferences" };
  if (!profile) return { state: "no-profile" };
  const [row] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(jobs)
    .where(unscoredWhere(prefs, profile.id));
  return { state: "ready", unscored: row?.count ?? 0 };
}

/**
 * Scores the newest unscored jobs that pass the user's preferences against
 * their latest profile, JOBS_PER_REQUEST per Gemini request, for at most
 * `maxRequests` requests or until `deadlineMs`, and saves the scores.
 */
export async function autoMatchNewJobsForUser(
  userId: string,
  { maxRequests, deadlineMs }: { maxRequests: number; deadlineMs?: number },
): Promise<AutoMatchResult> {
  const { prefs, profile } = await loadContext(userId);
  if (!prefs) return { matched: 0, remaining: 0, skipped: "no search preferences configured" };
  if (!profile) return { matched: 0, remaining: 0, skipped: "no profile" };
  const profileData = profileDataSchema.parse(profile.data);
  const where = unscoredWhere(prefs, profile.id);

  const candidates = await db
    .select()
    .from(jobs)
    .where(where)
    .orderBy(desc(jobs.discoveredAt))
    .limit(maxRequests * JOBS_PER_REQUEST);

  let matched = 0;
  let skipped: string | undefined;
  for (let start = 0; start < candidates.length; start += JOBS_PER_REQUEST) {
    if (deadlineMs !== undefined && Date.now() >= deadlineMs) {
      skipped = "out of time";
      break;
    }
    if (await isGeminiQuotaExhaustedForToday()) {
      skipped = "Gemini daily quota used up";
      break;
    }
    const batch = candidates.slice(start, start + JOBS_PER_REQUEST);
    const results = await matchJobsBatch(
      batch.map((job) => ({
        title: job.title,
        company: job.company,
        location: job.location,
        description: job.rawDescription,
      })),
      profileData,
    );
    const rows = batch.flatMap((job, index) => {
      const result = results[index];
      return result
        ? [
            {
              jobId: job.id,
              profileId: profile.id,
              score: result.score,
              rationale: result.rationale,
            },
          ]
        : [];
    });
    if (rows.length === 0) {
      // Nothing usable came back (quota, outage, malformed reply) — stop
      // rather than spend more requests that would likely fail the same way.
      skipped = "Gemini returned no scores";
      break;
    }
    await db.insert(matches).values(rows);
    matched += rows.length;
  }

  const [remainingRow] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(jobs)
    .where(where);
  return { matched, remaining: remainingRow?.count ?? 0, skipped };
}
