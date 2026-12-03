import { and, desc, eq, notInArray } from "drizzle-orm";
import { db } from "@/lib/db";
import { jobs, matches, profiles, searchPreferences } from "@/lib/db/schema";
import { isGeminiQuotaExhaustedForToday } from "@/lib/gemini";
import { preferenceWhereClause } from "@/lib/preferences";
import { matchJobToProfile } from "@/lib/matching";
import { profileDataSchema } from "@/lib/profile-schema";

// Gemini free-tier's actual limit (confirmed from a real 429 body) is a
// hard 20 requests/day for this model — shared across auto-match, manual
// match, cover letter drafts, and CV parsing. Automatic matching on every
// sync burned through that budget before any manual button click got a
// chance at it. Disabled by setting the per-run cap to 0 — Gemini now only
// runs when a "Match against profile" / "Draft cover letter" button is
// clicked. Raise this above 0 to re-enable auto-match.
const MAX_AUTO_MATCHES_PER_RUN = 0;

export async function autoMatchNewJobsForUser(userId: string) {
  if (MAX_AUTO_MATCHES_PER_RUN <= 0) return { matched: 0, skipped: "auto-match disabled" };

  const [prefs] = await db
    .select()
    .from(searchPreferences)
    .where(eq(searchPreferences.userId, userId))
    .limit(1);
  if (!prefs) return { matched: 0, skipped: "no search preferences configured" };

  const [profile] = await db
    .select()
    .from(profiles)
    .where(eq(profiles.userId, userId))
    .orderBy(desc(profiles.createdAt))
    .limit(1);
  if (!profile) return { matched: 0, skipped: "no profile" };

  const profileData = profileDataSchema.parse(profile.data);

  const alreadyMatched = await db
    .select({ jobId: matches.jobId })
    .from(matches)
    .where(eq(matches.profileId, profile.id));
  const matchedJobIds = alreadyMatched.map((row) => row.jobId);

  // Filter in SQL (preferences + not-already-matched) before LIMIT, so a
  // matching job further back in discovery order isn't skipped just because
  // a smaller unfiltered page was taken first.
  const conditions = [preferenceWhereClause(prefs), matchedJobIds.length > 0 ? notInArray(jobs.id, matchedJobIds) : undefined].filter(
    (condition): condition is NonNullable<typeof condition> => condition !== undefined,
  );

  const candidates = await db
    .select()
    .from(jobs)
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(desc(jobs.discoveredAt))
    .limit(MAX_AUTO_MATCHES_PER_RUN);

  // withGeminiRetry() throttles every call process-wide (see src/lib/gemini.ts) —
  // no extra spacing needed here on top of that.
  let matched = 0;
  for (const job of candidates) {
    if (await isGeminiQuotaExhaustedForToday()) break; // rest of the batch would just fail too

    const result = await matchJobToProfile(job.title, job.company, job.rawDescription, profileData, job.location);
    if (result) {
      await db.insert(matches).values({
        jobId: job.id,
        profileId: profile.id,
        score: result.score,
        rationale: result.rationale,
      });
      matched += 1;
    }
  }

  return { matched, candidatesConsidered: candidates.length };
}
