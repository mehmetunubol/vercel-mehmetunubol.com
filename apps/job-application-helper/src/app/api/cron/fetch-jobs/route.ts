import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { AGGREGATOR_IDS, isBoardSource } from "@/lib/ats/sources";
import { fetchBoardJobs, syncAggregatorSource } from "@/lib/ats/sync";
import { db } from "@/lib/db";
import { aggregatorSettings, linkedinSavedSearches, trackedBoards } from "@/lib/db/schema";
import { removeClosedJobs, upsertJobs } from "@/lib/jobs";
import { runSavedSearch } from "@/lib/linkedin";

// Vercel's ceiling for this plan. LinkedIn runs are paced at 2-5s per
// request, so they get until LINKEDIN_DEADLINE_OFFSET_MS into the run and stop early
// (resuming next run) instead of the function being killed mid-way.
export const maxDuration = 300;
const LINKEDIN_DEADLINE_OFFSET_MS = 240_000;

async function isAggregatorAutoSyncEnabled(id: string): Promise<boolean> {
  const [setting] = await db
    .select()
    .from(aggregatorSettings)
    .where(eq(aggregatorSettings.id, id))
    .limit(1);
  return setting?.autoSyncEnabled ?? true; // no row yet = default on
}

type StepResult =
  | number
  | { error: string }
  | { processed: number; incomplete: true; stoppedBy?: string }
  | { processed: number; skippedNorthAmericaOnly: number };

/** Runs one sync target, turning a throw into an error entry so the rest of the run continues. */
async function step(label: string, fn: () => Promise<StepResult>): Promise<StepResult> {
  try {
    return await fn();
  } catch (error) {
    console.error(`Cron step "${label}" failed:`, error);
    return { error: error instanceof Error ? error.message : String(error) };
  }
}

// Vercel Cron calls this with `Authorization: Bearer $CRON_SECRET` — see
// vercel.json. Excluded from the auth proxy matcher (see src/proxy.ts).
export async function GET(request: Request) {
  const authHeader = request.headers.get("authorization");
  if (!process.env.CRON_SECRET || authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const startedAt = Date.now();
  const results: Record<string, StepResult> = {};

  const boards = await db
    .select()
    .from(trackedBoards)
    .where(and(eq(trackedBoards.active, true), eq(trackedBoards.autoSyncEnabled, true)));
  for (const board of boards) {
    results[`board:${board.companyName}`] = await step(board.companyName, async () => {
      if (!isBoardSource(board.source)) throw new Error(`Unsupported board source ${board.source}`);
      const normalized = await fetchBoardJobs(board.source, board.boardToken, board.companyName);
      const { processed } = await upsertJobs(normalized, board.id);
      await removeClosedJobs({ source: board.source, trackedBoardId: board.id }, normalized);
      await db
        .update(trackedBoards)
        .set({ lastFetchedAt: new Date() })
        .where(eq(trackedBoards.id, board.id));
      return processed;
    });
  }

  for (const id of AGGREGATOR_IDS) {
    if (!(await isAggregatorAutoSyncEnabled(id))) continue;
    results[id] = await step(id, () => syncAggregatorSource(id));
  }

  const linkedinDeadline = startedAt + LINKEDIN_DEADLINE_OFFSET_MS;
  const savedSearches = await db
    .select()
    .from(linkedinSavedSearches)
    .where(eq(linkedinSavedSearches.active, true));
  // Once LinkedIn throttles or blocks one search, every later request in this
  // run would fail the same way — skip the rest instead of adding to it.
  let linkedinThrottled = false;
  for (const savedSearch of savedSearches) {
    if (Date.now() >= linkedinDeadline) {
      results[`linkedin:${savedSearch.name}`] = { error: "skipped — out of time this run" };
      continue;
    }
    if (linkedinThrottled) {
      results[`linkedin:${savedSearch.name}`] = { error: "skipped — LinkedIn throttled an earlier search" };
      continue;
    }
    results[`linkedin:${savedSearch.name}`] = await step(savedSearch.name, async () => {
      const run = await runSavedSearch(savedSearch, linkedinDeadline);
      const { processed } = await upsertJobs(run.jobs);
      // Only advance the cutoff once the whole window was walked; a failed
      // or cut-short run retries the same window next time.
      if (run.stoppedBy === "rate_limited" || run.stoppedBy === "blocked") linkedinThrottled = true;
      if (!run.complete) return { processed, incomplete: true, stoppedBy: run.stoppedBy };
      await db
        .update(linkedinSavedSearches)
        .set({ lastRunAt: new Date() })
        .where(eq(linkedinSavedSearches.id, savedSearch.id));
      return processed;
    });
  }

  return NextResponse.json({ ok: true, results });
}
