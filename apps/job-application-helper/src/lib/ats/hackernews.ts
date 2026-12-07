import type { NormalizedJob } from "@/lib/jobs";
import { decodeHtmlEntities, htmlToPlainText } from "@/lib/html";

// Hacker News "Ask HN: Who is hiring?" — a monthly thread posted by the
// `whoishiring` account where every top-level comment is one job post.
// Read through HN's official Algolia search API (keyless, public):
//   search_by_date?tags=story,author_whoishiring  → find the latest thread
//   items/<id>                                    → the thread with comments

const ALGOLIA = "https://hn.algolia.com/api/v1";
const WHO_IS_HIRING_TITLE = /^ask hn: who is hiring\?/i;

interface AlgoliaHit {
  objectID?: string;
  title?: string;
  created_at_i?: number;
}

interface HnItem {
  id?: number;
  text?: string | null;
  author?: string | null;
  created_at?: string;
  children?: HnItem[];
}

async function getJson(url: string): Promise<unknown> {
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error(`Hacker News fetch failed: ${res.status}`);
  return res.json();
}

/** The newest "Ask HN: Who is hiring?" story among the whoishiring account's posts. */
export function pickLatestHiringThread(data: unknown): string | undefined {
  const hits = (data as { hits?: AlgoliaHit[] } | null)?.hits;
  if (!Array.isArray(hits)) return undefined;
  const threads = hits
    .filter((hit) => hit.objectID && hit.title && WHO_IS_HIRING_TITLE.test(hit.title))
    .sort((a, b) => (b.created_at_i ?? 0) - (a.created_at_i ?? 0));
  return threads[0]?.objectID;
}

/** Link targets in a comment — HN shortens long link text with "...", so the href is the real URL. */
export function extractHrefs(html: string): string[] {
  const urls = new Set<string>();
  for (const match of html.matchAll(/href="([^"]+)"/gi)) {
    const url = decodeHtmlEntities(match[1]!);
    if (/^https?:\/\//i.test(url)) urls.add(url);
  }
  return [...urls];
}

const ROLE_WORDS =
  /engineer|developer|scientist|designer|manager|architect|lead|director|analyst|devops|sre|researcher|programmer|head of|founding|intern|cto|specialist|consultant|administrator|recruiter|writer/i;
const WORKPLACE_WORDS = /remote|onsite|on-site|on site|hybrid|in[- ]office/i;
const URL_OR_DOMAIN = /^(https?:\/\/|www\.)|\.(com|io|ai|co|dev|org|net|app)(\/|$)/i;
const SALARY = /[$€£]\s?\d|\d+\s?k\b|equity|salary/i;

/**
 * Splits the conventional first line — "Company | Role | Location | REMOTE |
 * $150k | https://…" — into company / title / location. Posts that don't
 * follow it fall back to the first line as the title.
 */
export function parseHiringHeader(firstLine: string): {
  company: string;
  title: string;
  location?: string;
} {
  const parts = firstLine
    .split(/\s+\|\s+|\s*\|\s*/)
    .map((part) => part.trim())
    .filter(Boolean);
  if (parts.length < 2) {
    return { company: "Unknown", title: firstLine.slice(0, 120) || "Hiring post" };
  }

  const [company, ...rest] = parts;
  const roles = rest.filter((part) => ROLE_WORDS.test(part) && !URL_OR_DOMAIN.test(part));
  const workplace = rest.filter((part) => WORKPLACE_WORDS.test(part) && !roles.includes(part));
  const places = rest.filter(
    (part) =>
      !roles.includes(part) &&
      !workplace.includes(part) &&
      !URL_OR_DOMAIN.test(part) &&
      !SALARY.test(part) &&
      /^[A-Z][\p{L} .,'()/-]+$/u.test(part) &&
      part.length <= 60,
  );

  const title =
    roles.join(" / ") || rest.find((part) => !URL_OR_DOMAIN.test(part)) || "Hiring post";
  const locationText = [...places, ...workplace].join(", ");
  let location: string | undefined = locationText || undefined;
  if (location && /remote/i.test(location) && !/^remote/i.test(location)) {
    // Keep the region next to "Remote" so the remote-regions preference can match it.
    location = `Remote (${location})`;
  }
  return { company: company!.slice(0, 120), title: title.slice(0, 200), location };
}

export function parseHiringComments(thread: unknown): NormalizedJob[] {
  const children = (thread as HnItem | null)?.children;
  if (!Array.isArray(children)) throw new Error("Hacker News thread had no comments list");

  const jobs: NormalizedJob[] = [];
  for (const comment of children) {
    // Deleted/dead comments come back with no text or author.
    if (!comment.id || !comment.text || !comment.author) continue;
    const html = comment.text.replace(/<p>/gi, "\n\n");
    const text = htmlToPlainText(html);
    const [firstLine = ""] = text.split("\n");
    const header = parseHiringHeader(firstLine.trim());
    const links = extractHrefs(comment.text).filter((url) => !text.includes(url));
    const posted = comment.created_at ? new Date(comment.created_at) : undefined;

    jobs.push({
      source: "hackernews",
      externalId: String(comment.id),
      url: `https://news.ycombinator.com/item?id=${comment.id}`,
      title: header.title,
      company: header.company,
      location: header.location,
      rawDescription: links.length > 0 ? `${text}\n\nLinks:\n${links.join("\n")}` : text,
      postedAt: posted && !Number.isNaN(posted.getTime()) ? posted : undefined,
    });
  }
  return jobs;
}

/** Every job post in the current month's "Who is hiring?" thread. */
export async function fetchHackerNewsHiringJobs(): Promise<NormalizedJob[]> {
  const threadId = pickLatestHiringThread(
    await getJson(`${ALGOLIA}/search_by_date?tags=story,author_whoishiring&hitsPerPage=20`),
  );
  if (!threadId) throw new Error("Couldn't find the latest “Who is hiring?” thread");
  return parseHiringComments(await getJson(`${ALGOLIA}/items/${threadId}`));
}
