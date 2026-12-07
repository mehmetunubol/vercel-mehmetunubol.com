import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { syncStatus } from "@/lib/db/schema";
import { recordSyncStatus, removeClosedJobs, upsertJobs, type NormalizedJob } from "@/lib/jobs";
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

/** Fetches one aggregator, saves its jobs, closes removed ones, and records the sync time. */
export async function syncAggregatorSource(id: AggregatorId): Promise<number> {
  const statusId = `aggregator:${id}`;
  const [status] = await db.select().from(syncStatus).where(eq(syncStatus.id, statusId)).limit(1);
  const aggregator = AGGREGATORS[id];
  const normalized = await aggregator.fetch(status?.lastSyncedAt.getTime());
  const { processed } = await upsertJobs(normalized);
  if (aggregator.fullListing) await removeClosedJobs({ source: id }, normalized);
  await recordSyncStatus(statusId);
  return processed;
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
