import { and, eq, gte, lt, notExists } from "drizzle-orm";
import { NextResponse } from "next/server";
import { DAILY_RUN_MAX_REQUESTS, autoMatchNewJobsForUser } from "@/lib/auto-match";
import { db } from "@/lib/db";
import { pruneDismissed, recordDismissed } from "@/lib/dismissed";
import { pruneLoginAttempts } from "@/lib/login-limit";
import { applications, jobs, matches, searchPreferences } from "@/lib/db/schema";

const RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
/** A job with any score at or above this is kept regardless of age. */
const KEEP_MIN_SCORE = 40;

// Scoring runs here (an hour after the fetch-jobs cron), batched Gemini
// requests that can take minutes — so this route gets the full time limit.
export const maxDuration = 300;
const AUTO_MATCH_DEADLINE_OFFSET_MS = 250_000;

// Vercel Cron calls this with `Authorization: Bearer $CRON_SECRET` — see
// vercel.json. Excluded from the auth proxy matcher (see src/proxy.ts).
//
// Deletes jobs older than a week that never scored KEEP_MIN_SCORE or more
// and were never carried into an application — i.e. jobs nobody acted on,
// including ones auto-match scored as a poor fit. Then scores new postings
// (see auto-match below).
export async function GET(request: Request) {
  const authHeader = request.headers.get("authorization");
  if (!process.env.CRON_SECRET || authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const startedAt = Date.now();
  const cutoff = new Date(startedAt - RETENTION_MS);

  const deleted = await db
    .delete(jobs)
    .where(
      and(
        lt(jobs.discoveredAt, cutoff),
        notExists(
          db
            .select()
            .from(matches)
            .where(and(eq(matches.jobId, jobs.id), gte(matches.score, KEEP_MIN_SCORE))),
        ),
        notExists(db.select().from(applications).where(eq(applications.jobId, jobs.id))),
      ),
    )
    .returning({
      source: jobs.source,
      externalId: jobs.externalId,
      title: jobs.title,
      company: jobs.company,
    });

  // Remember them so the next sync doesn't re-insert the same stale postings
  // as "new"; old dismissals are pruned so still-live postings can return.
  await recordDismissed(deleted, "expired");
  const prunedDismissals = await pruneDismissed();
  const prunedLoginAttempts = await pruneLoginAttempts();

  // Score the new postings for everyone with preferences, within the
  // per-run request cap (the rest of the day's Gemini quota stays free for
  // manual matches and cover letters).
  const autoMatchResults: Record<string, unknown> = {};
  const usersWithPrefs = await db
    .select({ userId: searchPreferences.userId })
    .from(searchPreferences);
  for (const { userId } of usersWithPrefs) {
    try {
      autoMatchResults[userId] = await autoMatchNewJobsForUser(userId, {
        maxRequests: DAILY_RUN_MAX_REQUESTS,
        deadlineMs: startedAt + AUTO_MATCH_DEADLINE_OFFSET_MS,
      });
    } catch (error) {
      console.error(`Auto-match failed for user ${userId}:`, error);
      autoMatchResults[userId] = { error: error instanceof Error ? error.message : String(error) };
    }
  }

  return NextResponse.json({
    ok: true,
    deleted: deleted.length,
    prunedDismissals,
    prunedLoginAttempts,
    autoMatchResults,
  });
}
