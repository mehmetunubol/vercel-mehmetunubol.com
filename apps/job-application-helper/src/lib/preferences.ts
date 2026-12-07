import { and, ilike, inArray, isNull, not, or, type SQL } from "drizzle-orm";
import { REMOTE_ONLY_SOURCES } from "@/lib/ats/sources";
import { jobs } from "@/lib/db/schema";

export interface SearchPreferenceFilter {
  keywords: string[];
  excludeKeywords: string[];
  locations: string[];
  remoteOnly: boolean;
  /** Regions a remote job may be restricted to; empty = any remote job. */
  remoteRegions?: string[];
}

// Escape SQL LIKE/ILIKE wildcards so a keyword containing "%" or "_" is
// matched literally instead of as a pattern.
export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (char) => `\\${char}`);
}

function textMatches(needle: string): SQL {
  const pattern = `%${escapeLike(needle)}%`;
  return or(ilike(jobs.title, pattern), ilike(jobs.rawDescription, pattern))!;
}

/**
 * Builds a SQL WHERE clause from search preferences, so filtering happens in
 * the query (before any LIMIT) instead of in JS after truncating to a page of
 * recent rows — otherwise a matching job outside that page is silently missed.
 * Returns undefined when there's nothing to filter on (matches everything).
 */
export function preferenceWhereClause(prefs: SearchPreferenceFilter): SQL | undefined {
  const clauses: SQL[] = [];

  if (prefs.keywords.length > 0) {
    clauses.push(or(...prefs.keywords.map(textMatches))!);
  }

  for (const keyword of prefs.excludeKeywords) {
    clauses.push(not(textMatches(keyword)));
  }

  // A job passes the location filter if its location contains one of the
  // listed places, or — with remoteOnly on — if it is remote. "Remote" is
  // detected from the location, the title (e.g. "Engineer (Remote)"), or the
  // source being remote-only. With remote regions set, a remote job also
  // needs its location to name one of them, or to name no region at all
  // (plain "Remote" / empty).
  const locationMatches: SQL[] = prefs.locations.map((location) =>
    ilike(jobs.location, `%${escapeLike(location)}%`),
  );
  if (prefs.remoteOnly) {
    const isRemote = or(
      ilike(jobs.location, "%remote%"),
      ilike(jobs.title, "%remote%"),
      inArray(jobs.source, [...REMOTE_ONLY_SOURCES]),
    )!;
    const regions = (prefs.remoteRegions ?? []).filter((region) => region.trim());
    locationMatches.push(
      regions.length === 0
        ? isRemote
        : and(
            isRemote,
            or(
              isNull(jobs.location),
              ilike(jobs.location, "remote"),
              ilike(jobs.location, ""),
              ...regions.map((region) => ilike(jobs.location, `%${escapeLike(region)}%`)),
            ),
          )!,
    );
  }
  if (locationMatches.length > 0) {
    clauses.push(or(...locationMatches)!);
  }

  if (clauses.length === 0) return undefined;
  return and(...clauses);
}
