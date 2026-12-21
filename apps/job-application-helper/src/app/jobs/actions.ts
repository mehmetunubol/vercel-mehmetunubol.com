"use server";

import { and, eq, inArray, ne, not, notExists } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { randomUUID } from "node:crypto";
import type { ActionResult } from "@/components/action-form";
import { MANUAL_RUN_MAX_REQUESTS, autoMatchNewJobsForUser } from "@/lib/auto-match";
import {
  AGGREGATOR_IDS,
  AGGREGATOR_LABELS,
  isAggregatorId,
  isBoardSource,
} from "@/lib/ats/sources";
import { fetchBoardJobs, syncAggregatorSource } from "@/lib/ats/sync";
import { requireUserId } from "@/lib/auth";
import { db } from "@/lib/db";
import {
  aggregatorSettings,
  applications,
  jobs,
  jobSourceEnum,
  linkedinSavedSearches,
  searchPreferences,
  trackedBoards,
} from "@/lib/db/schema";
import { recordDismissed, restoreDismissed } from "@/lib/dismissed";
import { removeClosedJobs, upsertJobs } from "@/lib/jobs";
import { runSavedSearch, type RunStopReason } from "@/lib/linkedin";
import { preferenceWhereClause } from "@/lib/preferences";
import {
  EXPERIENCE_OPTIONS,
  JOB_TYPE_OPTIONS,
  POSTED_WITHIN_OPTIONS,
  WORKPLACE_OPTIONS,
} from "./options";

// Server actions for /jobs. Tracked boards, aggregators and the jobs table
// are a shared pool; saved searches, applications and preferences are
// per-user and every query on them is scoped to the signed-in user.

// LinkedIn runs stop at this point and resume on the next run, so the action
// returns before Vercel kills it (the page sets maxDuration = 300).
const LINKEDIN_RUN_BUDGET_MS = 240_000;

function includes<T extends string>(options: readonly T[], value: unknown): value is T {
  return typeof value === "string" && (options as readonly string[]).includes(value);
}

function oneOf<T extends string>(value: unknown, options: readonly T[]): T | null {
  return includes(options, value) ? value : null;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export async function addBoard(
  _prevState: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const userId = await requireUserId();
  if (!userId) return { ok: false, message: "Not signed in." };

  const source = formData.get("source");
  const boardToken = String(formData.get("boardToken") ?? "").trim();
  const companyName = String(formData.get("companyName") ?? "").trim();
  if (!isBoardSource(source)) return { ok: false, message: "Pick Greenhouse, Lever or Ashby." };
  if (!boardToken || !companyName)
    return { ok: false, message: "Board token and company name are required." };

  const [existing] = await db
    .select({ id: trackedBoards.id })
    .from(trackedBoards)
    .where(and(eq(trackedBoards.source, source), eq(trackedBoards.boardToken, boardToken)))
    .limit(1);
  if (existing) return { ok: false, message: "That board is already tracked." };

  // Fetch once up front: a typo'd token fails here instead of being saved
  // and failing silently on every later sync.
  let normalized;
  try {
    normalized = await fetchBoardJobs(source, boardToken, companyName);
  } catch (error) {
    return {
      ok: false,
      message: `Couldn't load that board — check the token. (${errorMessage(error)})`,
    };
  }

  const [board] = await db
    .insert(trackedBoards)
    .values({ source, boardToken, companyName, lastFetchedAt: new Date() })
    .returning({ id: trackedBoards.id });
  await upsertJobs(normalized, board!.id);
  revalidatePath("/jobs");
  revalidatePath("/dashboard");
  return { ok: true };
}

export async function syncBoard(
  _prevState: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const userId = await requireUserId();
  if (!userId) return { ok: false, message: "Not signed in." };

  const boardId = formData.get("boardId");
  if (typeof boardId !== "string") return { ok: false, message: "Missing board id." };

  const [board] = await db
    .select()
    .from(trackedBoards)
    .where(eq(trackedBoards.id, boardId))
    .limit(1);
  if (!board) return { ok: false, message: "Board not found." };
  if (!isBoardSource(board.source)) return { ok: false, message: "Unsupported board." };

  try {
    const normalized = await fetchBoardJobs(board.source, board.boardToken, board.companyName);
    await upsertJobs(normalized, board.id);
    await removeClosedJobs({ source: board.source, trackedBoardId: board.id }, normalized);
    await db
      .update(trackedBoards)
      .set({ lastFetchedAt: new Date() })
      .where(eq(trackedBoards.id, board.id));
  } catch (error) {
    console.error(`Board sync failed for ${board.companyName}:`, error);
    return { ok: false, message: `Sync failed: ${errorMessage(error)}` };
  }
  revalidatePath("/jobs");
  revalidatePath("/dashboard");
  return { ok: true };
}

export async function setBoardActive(formData: FormData) {
  const userId = await requireUserId();
  if (!userId) return;

  const boardId = formData.get("boardId");
  const active = formData.get("active") === "true";
  if (typeof boardId !== "string") return;

  await db.update(trackedBoards).set({ active }).where(eq(trackedBoards.id, boardId));
  revalidatePath("/jobs");
}

export async function deleteBoard(formData: FormData) {
  const userId = await requireUserId();
  if (!userId) return;

  const boardId = formData.get("boardId");
  if (typeof boardId !== "string") return;

  const [board] = await db
    .select()
    .from(trackedBoards)
    .where(eq(trackedBoards.id, boardId))
    .limit(1);
  if (!board || board.active) return; // only untracked (paused) boards can be deleted

  // trackedBoardId has no ON DELETE behavior — detach its jobs first so the
  // board row can be removed; the jobs themselves stay.
  await db.update(jobs).set({ trackedBoardId: null }).where(eq(jobs.trackedBoardId, boardId));
  await db.delete(trackedBoards).where(eq(trackedBoards.id, boardId));
  revalidatePath("/jobs");
  revalidatePath("/dashboard");
}

export async function toggleBoardAutoSync(formData: FormData) {
  const userId = await requireUserId();
  if (!userId) return;

  const boardId = formData.get("boardId");
  const autoSyncEnabled = formData.get("autoSyncEnabled") === "true";
  if (typeof boardId !== "string") return;

  await db.update(trackedBoards).set({ autoSyncEnabled }).where(eq(trackedBoards.id, boardId));
  revalidatePath("/jobs");
}

export async function toggleAggregatorAutoSync(formData: FormData) {
  const userId = await requireUserId();
  if (!userId) return;

  const id = formData.get("id");
  const autoSyncEnabled = formData.get("autoSyncEnabled") === "true";
  if (!isAggregatorId(id)) return;

  await db
    .insert(aggregatorSettings)
    .values({ id, autoSyncEnabled })
    .onConflictDoUpdate({ target: aggregatorSettings.id, set: { autoSyncEnabled } });
  revalidatePath("/jobs");
}

export async function toggleSavedSearchAutoSync(formData: FormData) {
  const userId = await requireUserId();
  if (!userId) return;

  const searchId = formData.get("searchId");
  const active = formData.get("active") === "true";
  if (typeof searchId !== "string") return;

  await db
    .update(linkedinSavedSearches)
    .set({ active })
    .where(and(eq(linkedinSavedSearches.id, searchId), eq(linkedinSavedSearches.userId, userId)));
  revalidatePath("/jobs");
}

export async function syncAggregator(
  _prevState: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const userId = await requireUserId();
  if (!userId) return { ok: false, message: "Not signed in." };

  const source = formData.get("source");
  if (!isAggregatorId(source)) return { ok: false, message: "Unknown aggregator." };

  try {
    const result = await syncAggregatorSource(source);
    revalidatePath("/jobs");
    revalidatePath("/dashboard");
    return {
      ok: true,
      message:
        `Synced ${result.processed} job${result.processed === 1 ? "" : "s"}` +
        (result.skippedNorthAmericaOnly > 0
          ? ` · skipped ${result.skippedNorthAmericaOnly} remote US/Canada-only`
          : "") +
        ".",
    };
  } catch (error) {
    console.error(`Aggregator sync failed for ${source}:`, error);
    return { ok: false, message: `Sync failed: ${errorMessage(error)}` };
  }
}

/** Syncs every aggregator one after another; one failing doesn't stop the rest. */
export async function syncAllAggregators(
  _prevState: ActionResult | null,
  _formData: FormData,
): Promise<ActionResult> {
  const userId = await requireUserId();
  if (!userId) return { ok: false, message: "Not signed in." };

  let processed = 0;
  let skipped = 0;
  const failed: string[] = [];
  for (const id of AGGREGATOR_IDS) {
    try {
      const result = await syncAggregatorSource(id);
      processed += result.processed;
      skipped += result.skippedNorthAmericaOnly;
    } catch (error) {
      console.error(`Aggregator sync failed for ${id}:`, error);
      failed.push(AGGREGATOR_LABELS[id]);
    }
  }
  revalidatePath("/jobs");
  revalidatePath("/dashboard");
  const summary =
    `Synced ${processed} jobs` +
    (skipped > 0 ? ` · skipped ${skipped} remote US/Canada-only` : "") +
    ".";
  return failed.length === AGGREGATOR_IDS.length
    ? { ok: false, message: "Every source failed — try again later." }
    : failed.length > 0
      ? {
          ok: false,
          message: `${summary} Failed: ${failed.join(", ")} (sync it alone to see why).`,
        }
      : { ok: true, message: summary };
}

/** Scores the newest unscored jobs that pass your preferences, a few Gemini requests' worth. */
export async function scoreNewJobsAction(
  _prevState: ActionResult | null,
  _formData: FormData,
): Promise<ActionResult> {
  const userId = await requireUserId();
  if (!userId) return { ok: false, message: "Not signed in." };

  const result = await autoMatchNewJobsForUser(userId, { maxRequests: MANUAL_RUN_MAX_REQUESTS });
  revalidatePath("/jobs");
  revalidatePath("/dashboard");
  if (result.matched === 0) {
    return {
      ok: false,
      message:
        result.skipped === "no search preferences configured"
          ? "Set your search preferences first."
          : result.skipped === "no profile"
            ? "Add a profile (CV) first."
            : result.remaining === 0
              ? "Nothing left to score."
              : `Couldn't score now (${result.skipped ?? "no result"}).`,
    };
  }
  return {
    ok: true,
    message: `Scored ${result.matched} job${result.matched === 1 ? "" : "s"} · ${result.remaining} still unscored.`,
  };
}

export async function pasteJob(
  _prevState: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const userId = await requireUserId();
  if (!userId) return { ok: false, message: "Not signed in." };

  const title = String(formData.get("title") ?? "").trim();
  const company = String(formData.get("company") ?? "").trim();
  const rawText = String(formData.get("rawText") ?? "").trim();
  const url = formData.get("url");
  if (!title || !company || !rawText)
    return { ok: false, message: "Title, company and description are required." };

  await upsertJobs([
    {
      source: "manual",
      externalId: randomUUID(),
      url: typeof url === "string" && url ? url : "",
      title,
      company,
      rawDescription: rawText,
    },
  ]);
  revalidatePath("/jobs");
  return { ok: true };
}

export async function addSavedSearch(formData: FormData) {
  const userId = await requireUserId();
  if (!userId) return;

  const name = String(formData.get("name") ?? "").trim();
  if (!name) return;

  await db.insert(linkedinSavedSearches).values({
    userId,
    name,
    keywords: String(formData.get("keywords") ?? "").trim(),
    location: String(formData.get("location") ?? "").trim(),
    postedWithin: oneOf(formData.get("postedWithin"), POSTED_WITHIN_OPTIONS),
    experience: oneOf(formData.get("experience"), EXPERIENCE_OPTIONS),
    jobType: formData
      .getAll("jobType")
      .filter((value) => includes(JOB_TYPE_OPTIONS, value)) as string[],
    workplace: formData
      .getAll("workplace")
      .filter((value) => includes(WORKPLACE_OPTIONS, value)) as string[],
    easyApplyOnly: formData.get("easyApplyOnly") === "on",
    fewApplicants: formData.get("fewApplicants") === "on",
  });
  revalidatePath("/jobs");
}

export async function runSavedSearchAction(
  _prevState: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const userId = await requireUserId();
  if (!userId) return { ok: false, message: "Not signed in." };

  const searchId = formData.get("searchId");
  if (typeof searchId !== "string") return { ok: false, message: "Missing search id." };

  const [savedSearch] = await db
    .select()
    .from(linkedinSavedSearches)
    .where(and(eq(linkedinSavedSearches.id, searchId), eq(linkedinSavedSearches.userId, userId)))
    .limit(1);
  if (!savedSearch) return { ok: false, message: "Saved search not found." };

  try {
    const run = await runSavedSearch(savedSearch, Date.now() + LINKEDIN_RUN_BUDGET_MS);
    await upsertJobs(run.jobs);
    // Only advance the incremental cutoff once the whole window was walked;
    // a cut-short run resumes from the same window next time.
    if (run.complete) {
      await db
        .update(linkedinSavedSearches)
        .set({ lastRunAt: new Date() })
        .where(eq(linkedinSavedSearches.id, searchId));
    }
    revalidatePath("/jobs");
    revalidatePath("/dashboard");

    if (!run.complete) {
      const saved = `Saved ${run.jobs.length} new posting${run.jobs.length === 1 ? "" : "s"}`;
      const why: Record<RunStopReason, string> = {
        deadline: "then stopped to stay inside the time limit — hit Run again to continue.",
        budget: "then stopped to stay under LinkedIn's rate limit — run again later to fetch more.",
        rate_limited:
          "then LinkedIn rate-limited the request (HTTP 429) — wait an hour or so before running again.",
        blocked: "then LinkedIn returned a soft block instead of results — try again later.",
      };
      const message = `${saved}, ${why[run.stoppedBy ?? "deadline"]}`;
      return run.jobs.length > 0 ? { ok: true, message } : { ok: false, message };
    }
    if (run.jobs.length === 0) {
      return {
        ok: false,
        message:
          "Ran with no errors but found 0 new postings from the last week — either none matched, or all were already tracked.",
      };
    }
    return { ok: true, message: `Saved ${run.jobs.length} new postings.` };
  } catch (error) {
    console.error("LinkedIn saved search run failed:", error);
    return { ok: false, message: "Search run failed unexpectedly — check server logs." };
  }
}

export async function deleteSavedSearch(formData: FormData) {
  const userId = await requireUserId();
  if (!userId) return;

  const searchId = formData.get("searchId");
  if (typeof searchId !== "string") return;

  await db
    .delete(linkedinSavedSearches)
    .where(and(eq(linkedinSavedSearches.id, searchId), eq(linkedinSavedSearches.userId, userId)));
  revalidatePath("/jobs");
}

const removedJobColumns = {
  source: jobs.source,
  externalId: jobs.externalId,
  title: jobs.title,
  company: jobs.company,
};

/** A job with an existing applications row is never bulk-deleted — it's being tracked. */
const notTrackedClause = notExists(
  db.select().from(applications).where(eq(applications.jobId, jobs.id)),
);

/** Jobs another user is tracking are never deleted, even with "include tracked" — that would cascade into their applications. */
function notTrackedByOthersClause(userId: string) {
  return notExists(
    db
      .select()
      .from(applications)
      .where(and(eq(applications.jobId, jobs.id), ne(applications.userId, userId))),
  );
}

export async function discardSelectedJobs(formData: FormData) {
  const userId = await requireUserId();
  if (!userId) return;

  const jobIds = formData
    .getAll("jobIds")
    .filter((value): value is string => typeof value === "string");
  if (jobIds.length === 0) return;
  const includeTracked = formData.get("includeTracked") === "true";

  const removed = await db
    .delete(jobs)
    .where(
      and(
        inArray(jobs.id, jobIds),
        includeTracked ? notTrackedByOthersClause(userId) : notTrackedClause,
      ),
    )
    .returning(removedJobColumns);
  await recordDismissed(removed, "discarded");
  revalidatePath("/jobs");
  revalidatePath("/dashboard");
  revalidatePath("/applications");
}

export async function clearUnmatchedJobs() {
  const userId = await requireUserId();
  if (!userId) return;

  const [prefs] = await db
    .select()
    .from(searchPreferences)
    .where(eq(searchPreferences.userId, userId))
    .limit(1);
  const whereClause = prefs ? preferenceWhereClause(prefs) : undefined;
  if (!whereClause) return; // no preferences configured — "not filtered" would mean "everything"

  // Short-lived suppression: a later preference change can bring them back.
  const removed = await db
    .delete(jobs)
    .where(and(not(whereClause), notTrackedClause))
    .returning(removedJobColumns);
  await recordDismissed(removed, "expired");
  revalidatePath("/jobs");
  revalidatePath("/dashboard");
}

export async function restoreDismissedJob(formData: FormData) {
  const userId = await requireUserId();
  if (!userId) return;

  const source = formData.get("source");
  const externalId = formData.get("externalId");
  if (!includes(jobSourceEnum.enumValues, source) || typeof externalId !== "string") return;

  await restoreDismissed(source, externalId);
  revalidatePath("/jobs");
}

/** Discards one job from its detail page, then returns to /jobs. Tracked jobs can't be discarded. */
export async function discardJobAction(
  _prevState: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const userId = await requireUserId();
  if (!userId) return { ok: false, message: "Not signed in." };

  const jobId = formData.get("jobId");
  if (typeof jobId !== "string") return { ok: false, message: "Missing job." };

  const removed = await db
    .delete(jobs)
    .where(and(eq(jobs.id, jobId), notTrackedClause))
    .returning(removedJobColumns);
  if (removed.length === 0) {
    return {
      ok: false,
      message: "This job is tracked in an application, so it can't be discarded.",
    };
  }
  await recordDismissed(removed, "discarded");
  revalidatePath("/jobs");
  revalidatePath("/dashboard");
  redirect("/jobs");
}
