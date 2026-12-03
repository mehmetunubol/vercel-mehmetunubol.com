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
    postedWithin: (savedSearch.postedWithin ?? undefined) as LinkedInSearchFilters["postedWithin"],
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

export interface SavedSearchRunResult {
  jobs: NormalizedJob[];
  /** False when the run stopped early at its deadline — more postings may remain. */
  complete: boolean;
}

/**
 * Runs a saved LinkedIn search end to end: resolves/caches the geoId, pages
 * the guest search API — passing the saved search's own `lastRunAt` as the
 * incremental-fetch cutoff (only applied under "newest" sort) — drops
 * anything already in the jobs table (by normalized company+title+location,
 * since LinkedIn ids never collide with other sources' external ids),
 * fetches a description per new listing, and returns NormalizedJob rows
 * ready for `upsertJobs()`.
 *
 * `deadlineMs` (an absolute timestamp) bounds the run so it finishes inside
 * the serverless function's time limit: once reached, it stops and returns
 * what it has with `complete: false`. Callers should then persist those jobs
 * but NOT advance `lastRunAt`, so the next run re-walks the same window —
 * already-saved jobs are skipped cheaply by the dedupe check.
 *
 * Propagates RateLimitError/BlockedError instead of swallowing them — a
 * scheduled run must fail loudly, not report zero new jobs forever.
 */
export async function runSavedSearch(
  savedSearch: SavedSearch,
  deadlineMs?: number,
): Promise<SavedSearchRunResult> {
  const filters = await resolveFilters(savedSearch);
  const duplicateIndex = await buildDuplicateKeyIndex();
  const dismissedIds = await loadDismissedIds("linkedin");
  const sinceMs = savedSearch.lastRunAt?.getTime();
  const outOfTime = () => deadlineMs !== undefined && Date.now() >= deadlineMs;

  const results: NormalizedJob[] = [];
  for await (const page of pageSearch(filters, sinceMs)) {
    for (const card of page) {
      const key = normalizedJobKey(card.company, card.title, card.location);
      if (duplicateIndex.has(key) || dismissedIds.has(card.jobId)) continue;
      if (outOfTime()) return { jobs: results, complete: false };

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
    if (outOfTime()) return { jobs: results, complete: false };
  }
  return { jobs: results, complete: true };
}
