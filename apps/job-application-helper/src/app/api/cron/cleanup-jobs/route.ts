import { and, eq, lt, notExists } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { pruneDismissed, recordDismissed } from "@/lib/dismissed";
import { pruneLoginAttempts } from "@/lib/login-limit";
import { applications, jobs, matches } from "@/lib/db/schema";

const RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

// Vercel Cron calls this with `Authorization: Bearer $CRON_SECRET` — see
// vercel.json. Excluded from the auth proxy matcher (see src/proxy.ts).
//
// Deletes jobs older than a week that never got scored (no match row) and
// were never carried into an application (no application row) — i.e. jobs
// nobody acted on. Anything matched or applied-to is kept regardless of age.
export async function GET(request: Request) {
  const authHeader = request.headers.get("authorization");
  if (!process.env.CRON_SECRET || authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const cutoff = new Date(Date.now() - RETENTION_MS);

  const deleted = await db
    .delete(jobs)
    .where(
      and(
        lt(jobs.discoveredAt, cutoff),
        notExists(db.select().from(matches).where(eq(matches.jobId, jobs.id))),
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

  return NextResponse.json({
    ok: true,
    deleted: deleted.length,
    prunedDismissals,
    prunedLoginAttempts,
  });
}
