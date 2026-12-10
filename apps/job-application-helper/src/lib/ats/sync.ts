import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { syncStatus } from "@/lib/db/schema";
import {
  recordSyncStatus,
  removeClosedJobs,
  removeUntrackedJobs,
  upsertJobs,
  type NormalizedJob,
} from "@/lib/jobs";
import { isNorthAmericaOnlyRemote } from "@/lib/region-lock";
import { fetchArbeitnowJobs, fetchRemoteOkJobs } from "./aggregators";
import { fetchAshbyJobs } from "./ashby";
import { fetchGreenhouseJobs } from "./greenhouse";
import { fetchHackerNewsHiringJobs } from "./hackernews";
import { fetchLeverJobs } from "./lever";
import { fetchHimalayasJobs, fetchJobicyJobs, fetchRemotiveJobs } from "./remote-boards";
import type { AggregatorId, BoardSource } from "./sources";

interface AggregatorFetcher {
  /** `sinceMs` is the last successful sync, for incremental sources. */
  fetch: (sinceMs?: number) => Promise<NormalizedJob[]>;
  /** True when a fetch returns the complete current listing, so missing jobs are closed. */
  fullListing: boolean;
}

const AGGREGATORS: Record<AggregatorId, AggregatorFetcher> = {
  remoteok: { fetch: () => fetchRemoteOkJobs(), fullListing: true },
  arbeitnow: { fetch: (sinceMs) => fetchArbeitnowJobs(sinceMs), fullListing: false },
  remotive: { fetch: () => fetchRemotiveJobs(), fullListing: false },
  himalayas: { fetch: (sinceMs) => fetchHimalayasJobs(sinceMs), fullListing: false },
  jobicy: { fetch: () => fetchJobicyJobs(), fullListing: false },
  // Only the current month's thread; untouched posts age out via the cleanup cron.
  hackernews: { fetch: () => fetchHackerNewsHiringJobs(), fullListing: false },
};

export interface AggregatorSyncResult {
  processed: number;
  /** Remote postings limited to the US/Canada, not saved (and removed if stored earlier). */
  skippedNorthAmericaOnly: number;
}

/**
 * Fetches one aggregator, drops remote postings limited to North America,
 * saves the rest, closes removed ones, and records the sync time.
 */
export async function syncAggregatorSource(id: AggregatorId): Promise<AggregatorSyncResult> {
  const statusId = `aggregator:${id}`;
  const [status] = await db.select().from(syncStatus).where(eq(syncStatus.id, statusId)).limit(1);
  const aggregator = AGGREGATORS[id];
  const fetched = await aggregator.fetch(status?.lastSyncedAt.getTime());

  const kept: NormalizedJob[] = [];
  const skippedIds: string[] = [];
  for (const job of fetched) {
    if (isNorthAmericaOnlyRemote(job)) skippedIds.push(job.externalId);
    else kept.push(job);
  }

  const { processed } = await upsertJobs(kept);
  await removeUntrackedJobs(id, skippedIds);
  if (aggregator.fullListing) await removeClosedJobs({ source: id }, kept);
  await recordSyncStatus(statusId);
  return { processed, skippedNorthAmericaOnly: skippedIds.length };
}

export function fetchBoardJobs(source: BoardSource, boardToken: string, companyName: string) {
  switch (source) {
    case "greenhouse":
      return fetchGreenhouseJobs(boardToken, companyName);
    case "lever":
      return fetchLeverJobs(boardToken, companyName);
    case "ashby":
      return fetchAshbyJobs(boardToken, companyName);
  }
}
