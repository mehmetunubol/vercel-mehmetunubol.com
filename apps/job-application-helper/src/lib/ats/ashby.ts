import type { NormalizedJob } from "@/lib/jobs";
import { htmlToPlainText } from "@/lib/html";
import { parseLooseDate } from "./remote-boards";

// Ashby's public job board API: https://api.ashbyhq.com/posting-api/job-board/{board}
// where {board} is the name in the company's jobs.ashbyhq.com/{board} URL.
// Returns the board's complete current listing.

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

export function parseAshbyJobs(data: unknown, companyName: string): NormalizedJob[] {
  const list = (data as { jobs?: unknown } | null)?.jobs;
  if (!Array.isArray(list)) throw new Error("Ashby response had no jobs list");

  const result: NormalizedJob[] = [];
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const job = item as Record<string, unknown>;
    if (job.isListed === false) continue;
    const id = text(job.id);
    const title = text(job.title);
    const url = text(job.jobUrl) ?? text(job.applyUrl);
    if (!id || !title || !url) continue;

    const secondary = Array.isArray(job.secondaryLocations)
      ? job.secondaryLocations
          .map((entry) => text((entry as { location?: unknown } | null)?.location))
          .filter((value): value is string => !!value)
      : [];
    const places = [text(job.location), ...secondary].filter((value): value is string => !!value);
    const remote = job.isRemote === true || job.workplaceType === "Remote";
    let location = places.join(" / ") || undefined;
    if (remote && !/remote/i.test(location ?? "")) {
      location = location ? `Remote (${location})` : "Remote";
    }

    result.push({
      source: "ashby",
      externalId: id,
      url,
      title,
      company: companyName,
      location: location?.slice(0, 256),
      rawDescription:
        text(job.descriptionPlain) ?? htmlToPlainText(text(job.descriptionHtml) ?? ""),
      postedAt: parseLooseDate(job.publishedAt),
    });
  }
  return result;
}

export async function fetchAshbyJobs(board: string, companyName: string): Promise<NormalizedJob[]> {
  const res = await fetch(
    `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(board)}`,
    { cache: "no-store" },
  );
  if (!res.ok) throw new Error(`Ashby fetch failed for board "${board}": ${res.status}`);
  return parseAshbyJobs(await res.json(), companyName);
}
