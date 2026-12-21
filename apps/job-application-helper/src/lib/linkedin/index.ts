import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { loadDismissedIds } from "@/lib/dismissed";
import { linkedinSavedSearches } from "@/lib/db/schema";
import type { NormalizedJob } from "@/lib/jobs";
import { buildDuplicateKeyIndex, normalizedJobKey } from "./dedupe";
import type { LinkedInSearchFilters } from "./filters";
import { resolveGeoId } from "./geo";
import { BlockedError, RateLimitError } from "./errors";
import { fetchJobDescription, pageSearch } from "./scraper";

export { RateLimitError, BlockedError } from "./errors";
export type { LinkedInSearchFilters } from "./filters";

type SavedSearch = typeof linkedinSavedSearches.$inferSelect;

/**
 * Per-run request budget. LinkedIn throttles datacenter IPs (Vercel) after a
 * few dozen guest requests, so a run reads at most MAX_PAGES_PER_RUN result
 * pages and fetches at most MAX_NEW_JOBS_PER_RUN descriptions (one request
 * each); the rest is picked up by the next run.
 */
export const MAX_PAGES_PER_RUN = 4;
export const MAX_NEW_JOBS_PER_RUN = 15;

const RECENT_WINDOWS = new Set(["1h", "24h", "week"]);

/**
 * Searches only ever look at the last week: an unset or "month" window is
 * narrowed to "week". Older postings aren't worth the requests.
 */
export function effectivePostedWithin(value: string | null): LinkedInSearchFilters["postedWithin"] {
  return value && RECENT_WINDOWS.has(value) ? (value as LinkedInSearchFilters["postedWithin"]) : "week";
}

async function resolveFilters(savedSearch: SavedSearch): Promise<LinkedInSearchFilters> {
  let geoId = savedSearch.geoId ?? undefined;
  if (savedSearch.location && !geoId) {
    geoId = await resolveGeoId(savedSearch.location);
    if (geoId) {
      await db
        .update(linkedinSavedSearches)
        .set({ geoId })
        .where(eq(linkedinSavedSearches.id, savedSearch.id));
    }
  }

  return {
    keywords: savedSearch.keywords || undefined,
    geoId,
    postedWithin: effectivePostedWithin(savedSearch.postedWithin),
    experience: (savedSearch.experience ?? undefined) as LinkedInSearchFilters["experience"],
    jobType: savedSearch.jobType.length
      ? (savedSearch.jobType as LinkedInSearchFilters["jobType"])
      : undefined,
    workplace: savedSearch.workplace.length
      ? (savedSearch.workplace as LinkedInSearchFilters["workplace"])
      : undefined,
    easyApplyOnly: savedSearch.easyApplyOnly,
    fewApplicants: savedSearch.fewApplicants,
    sort: savedSearch.sort === "R" ? "relevance" : "newest",
    radiusMiles: savedSearch.radiusMiles ?? undefined,
  };
}

/**
 * One posting's detail page failing (removed listing, changed markup) must
 * not abort the whole run — the card is still saved, with an empty
 * description. Rate limits and soft blocks still propagate: every later
 * request would fail the same way.
 */
async function fetchDescriptionOrEmpty(jobId: string): Promise<string> {
  try {
    return await fetchJobDescription(jobId);
  } catch (error) {
    if (error instanceof RateLimitError || error instanceof BlockedError) throw error;
    console.warn(
      `LinkedIn description fetch failed for job ${jobId}; saving without description:`,
      error,
    );
    return "";
  }
}

function delay(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 2000 + Math.random() * 3000));
}

export type RunStopReason = "deadline" | "budget" | "rate_limited" | "blocked";

export interface SavedSearchRunResult {
  jobs: NormalizedJob[];
  /** False when the run stopped early — more postings may remain. */
  complete: boolean;
  /** Why an incomplete run stopped. */
  stoppedBy?: RunStopReason;
}

/**
 * Runs a saved LinkedIn search: resolves/caches the geoId, pages the guest
 * search API (newest first, last week at most, MAX_PAGES_PER_RUN pages) with
 * the saved search's own `lastRunAt` as the incremental cutoff, drops anything
 * already in the jobs table or dismissed, fetches a description per new
 * listing, and returns NormalizedJob rows ready for `upsertJobs()`.
 *
 * The run stops early, returning what it has with `complete: false`, when it
 * reaches `deadlineMs`, collects `maxNewJobs` jobs, or LinkedIn answers with a
 * 429 / soft block. Callers should persist those jobs but NOT advance
 * `lastRunAt`, so the next run re-walks the same window; already-saved jobs
 * are skipped without a request.
 */
export async function runSavedSearch(
  savedSearch: SavedSearch,
  deadlineMs?: number,
  maxNewJobs: number = MAX_NEW_JOBS_PER_RUN,
): Promise<SavedSearchRunResult> {
  const filters = await resolveFilters(savedSearch);
  const duplicateIndex = await buildDuplicateKeyIndex();
  const dismissedIds = await loadDismissedIds("linkedin");
  const sinceMs = savedSearch.lastRunAt?.getTime();
  const outOfTime = () => deadlineMs !== undefined && Date.now() >= deadlineMs;

  const results: NormalizedJob[] = [];
  const stop = (stoppedBy: RunStopReason): SavedSearchRunResult => ({
    jobs: results,
    complete: false,
    stoppedBy,
  });

  try {
    for await (const page of pageSearch(filters, sinceMs, MAX_PAGES_PER_RUN)) {
      for (const card of page) {
        const key = normalizedJobKey(card.company, card.title, card.location);
        if (duplicateIndex.has(key) || dismissedIds.has(card.jobId)) continue;
        if (outOfTime()) return stop("deadline");
        if (results.length >= maxNewJobs) return stop("budget");

        const description = await fetchDescriptionOrEmpty(card.jobId);
        await delay();

        results.push({
          source: "linkedin",
          externalId: card.jobId,
          url: card.url,
          title: card.title,
          company: card.company,
          location: card.location,
          rawDescription: description,
          postedAt: card.postedAt,
        });
        duplicateIndex.set(key, card.jobId);
      }
      if (outOfTime()) return stop("deadline");
    }
  } catch (error) {
    if (error instanceof RateLimitError) return stop("rate_limited");
    if (error instanceof BlockedError) return stop("blocked");
    throw error;
  }
  return { jobs: results, complete: true };
}
