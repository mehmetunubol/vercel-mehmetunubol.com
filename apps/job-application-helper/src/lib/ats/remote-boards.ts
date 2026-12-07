import type { NormalizedJob } from "@/lib/jobs";
import { decodeHtmlEntities, htmlToPlainText } from "@/lib/html";
import { remoteLocation } from "./aggregators";

// Remote-job boards with free, keyless public APIs. The response shapes are
// parsed defensively: a row missing an id, title or link is skipped rather
// than failing the whole sync, and unparseable dates become undefined.

const USER_AGENT = "job-application-helper (personal use)";

function text(value: unknown): string | undefined {
  if (typeof value === "number") return String(value);
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed : undefined;
}

/** Accepts ISO strings, "YYYY-MM-DD HH:MM:SS" (read as UTC) and unix seconds or milliseconds. */
export function parseLooseDate(value: unknown): Date | undefined {
  let date: Date | undefined;
  if (typeof value === "number" && Number.isFinite(value)) {
    date = new Date(value < 1e12 ? value * 1000 : value);
  } else if (typeof value === "string" && value.trim()) {
    const raw = value.trim();
    const isoish = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2})?$/.test(raw)
      ? `${raw.replace(" ", "T")}Z`
      : raw;
    date = new Date(isoish);
  }
  return date && !Number.isNaN(date.getTime()) ? date : undefined;
}

async function getJson(url: string, label: string): Promise<unknown> {
  const res = await fetch(url, { cache: "no-store", headers: { "User-Agent": USER_AGENT } });
  if (!res.ok) throw new Error(`${label} fetch failed: ${res.status}`);
  return res.json();
}

function jobsArray(data: unknown): Record<string, unknown>[] {
  const list = (data as { jobs?: unknown } | null)?.jobs;
  return Array.isArray(list)
    ? list.filter((item): item is Record<string, unknown> => !!item && typeof item === "object")
    : [];
}

// --- Remotive ---------------------------------------------------------------
// https://remotive.com/api/remote-jobs — asks to be called at most a few times
// a day and to link back to the posting on Remotive (the stored url does).

export function parseRemotiveJobs(data: unknown): NormalizedJob[] {
  const result: NormalizedJob[] = [];
  for (const job of jobsArray(data)) {
    const id = text(job.id);
    const url = text(job.url);
    const title = text(job.title);
    if (!id || !url || !title) continue;
    result.push({
      source: "remotive",
      externalId: id,
      url,
      title: decodeHtmlEntities(title),
      company: decodeHtmlEntities(text(job.company_name) ?? "Unknown"),
      location: remoteLocation(text(job.candidate_required_location)),
      rawDescription: htmlToPlainText(text(job.description) ?? ""),
      postedAt: parseLooseDate(job.publication_date),
    });
  }
  return result;
}

export async function fetchRemotiveJobs(): Promise<NormalizedJob[]> {
  return parseRemotiveJobs(await getJson("https://remotive.com/api/remote-jobs", "Remotive"));
}

// --- Himalayas --------------------------------------------------------------
// https://himalayas.app/jobs/api?limit=&offset= — small pages, newest first.

const HIMALAYAS_PAGE_SIZE = 20;
const HIMALAYAS_MAX_PAGES = 10;

export function parseHimalayasJobs(data: unknown): NormalizedJob[] {
  const result: NormalizedJob[] = [];
  for (const job of jobsArray(data)) {
    const guid = text(job.guid);
    const url = text(job.applicationLink) ?? guid;
    const title = text(job.title);
    const id = guid ?? url;
    if (!id || !url || !title) continue;
    const regions = Array.isArray(job.locationRestrictions)
      ? job.locationRestrictions.map(text).filter((value): value is string => !!value)
      : [];
    result.push({
      source: "himalayas",
      externalId: id,
      url,
      title: decodeHtmlEntities(title),
      company: decodeHtmlEntities(text(job.companyName) ?? "Unknown"),
      // No restriction listed = open worldwide.
      location: remoteLocation(regions.length > 0 ? regions.join(", ") : "Worldwide"),
      rawDescription: htmlToPlainText(text(job.description) ?? text(job.excerpt) ?? ""),
      postedAt: parseLooseDate(job.pubDate),
    });
  }
  return result;
}

/** Pages until a page is short, every job on it is older than `sinceMs`, or the page cap. */
export async function fetchHimalayasJobs(sinceMs?: number): Promise<NormalizedJob[]> {
  const all: NormalizedJob[] = [];
  for (let page = 0; page < HIMALAYAS_MAX_PAGES; page++) {
    const url = `https://himalayas.app/jobs/api?limit=${HIMALAYAS_PAGE_SIZE}&offset=${page * HIMALAYAS_PAGE_SIZE}`;
    const data = await getJson(url, "Himalayas");
    const rawCount = jobsArray(data).length;
    const jobs = parseHimalayasJobs(data);
    const fresh = sinceMs
      ? jobs.filter((job) => !job.postedAt || job.postedAt.getTime() > sinceMs)
      : jobs;
    all.push(...fresh);
    if (rawCount < HIMALAYAS_PAGE_SIZE) break;
    if (sinceMs && jobs.length > 0 && fresh.length === 0) break;
  }
  return all;
}

// --- Jobicy -----------------------------------------------------------------
// https://jobicy.com/api/v2/remote-jobs — returns the latest postings; asks
// not to be polled more than about once an hour.

export function parseJobicyJobs(data: unknown): NormalizedJob[] {
  const result: NormalizedJob[] = [];
  for (const job of jobsArray(data)) {
    const id = text(job.id);
    const url = text(job.url);
    const title = text(job.jobTitle);
    if (!id || !url || !title) continue;
    result.push({
      source: "jobicy",
      externalId: id,
      url,
      title: decodeHtmlEntities(title),
      company: decodeHtmlEntities(text(job.companyName) ?? "Unknown"),
      location: remoteLocation(text(job.jobGeo)),
      rawDescription: htmlToPlainText(text(job.jobDescription) ?? text(job.jobExcerpt) ?? ""),
      postedAt: parseLooseDate(job.pubDate),
    });
  }
  return result;
}

export async function fetchJobicyJobs(): Promise<NormalizedJob[]> {
  return parseJobicyJobs(await getJson("https://jobicy.com/api/v2/remote-jobs?count=50", "Jobicy"));
}
