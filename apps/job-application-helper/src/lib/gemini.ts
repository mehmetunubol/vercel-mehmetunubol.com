import { ApiError, GoogleGenAI } from "@google/genai";
import { like } from "drizzle-orm";
import { db } from "@/lib/db";
import { syncStatus } from "@/lib/db/schema";

export const gemini = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

/**
 * Parses a JSON-mode response, tolerating a ```json fence around it; returns
 * undefined instead of throwing on malformed output so callers can report a
 * normal "Gemini failed" message rather than crash the action.
 */
export function safeJsonParse(text: string): unknown {
  const unfenced = text
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");
  try {
    return JSON.parse(unfenced);
  } catch {
    return undefined;
  }
}

// Free-tier models to try, in priority order. Each has its own daily quota
// (see isDailyQuotaError below), so when the primary model's quota is
// exhausted, calls fall back to the next one instead of failing outright.
// Override with GEMINI_MODELS="model-a,model-b" (comma-separated, priority
// first) without a code change or redeploy of this file.
// Checked against ai.google.dev/gemini-api/docs/models and /pricing
// (2026-07-29): gemini-2.5-flash/2.5-flash-lite/2.5-pro are 404ing for many
// callers ahead of their official Oct 16 2026 shutdown date, and
// gemini-2.0-flash was already shut down June 1 2026 — both dropped. The
// three below are all current, active, and confirmed on the free tier.
const DEFAULT_MODELS = ["gemini-3.5-flash", "gemini-3.5-flash-lite", "gemini-3.1-flash-lite"];

function configuredModels(): string[] {
  const raw = process.env.GEMINI_MODELS;
  if (!raw) return DEFAULT_MODELS;
  const parsed = raw
    .split(",")
    .map((model) => model.trim())
    .filter(Boolean);
  return parsed.length > 0 ? parsed : DEFAULT_MODELS;
}

/**
 * The model the next Gemini call will use — the first configured model whose
 * daily quota isn't currently exhausted, recomputed every call (rather than
 * a persisted pointer) so a model that was exhausted yesterday is tried
 * again first once its quota resets, instead of the app getting stuck on
 * whatever fallback it last switched to.
 */
export async function getActiveGeminiModel(): Promise<string | null> {
  const exhausted = await loadExhaustion();
  const now = Date.now();
  return configuredModels().find((model) => !((exhausted.get(model) ?? 0) > now)) ?? null;
}

function isRateLimitError(error: unknown): boolean {
  return error instanceof ApiError && error.status === 429;
}

// The SDK folds the raw API error body into `error.message` (see
// `@google/genai`'s error handling) rather than exposing it as a typed
// field. A 429 body includes a RetryInfo entry like `"retryDelay":"38s"` —
// pull that out and use it verbatim instead of guessing a backoff, since
// the server is telling us exactly how long the current quota window has
// left.
function retryDelayMsFromError(error: unknown): number | null {
  if (!(error instanceof Error)) return null;
  const match = error.message.match(/"retryDelay":\s*"(\d+(?:\.\d+)?)s"/);
  return match ? Number(match[1]) * 1000 : null;
}

// Free-tier quota is a hard per-model requests-per-day cap
// (`GenerateRequestsPerDayPerProjectPerModel-FreeTier`), not a per-minute
// one — confirmed from the actual 429 body's quotaId. The `retryDelay` a
// daily-quota 429 reports doesn't reflect when the quota resets — retrying
// after it just 429s again. So once this specific quota is hit, the model is
// marked exhausted until the next reset and skipped by every later call.
function isDailyQuotaError(error: unknown): boolean {
  return (
    error instanceof Error && error.message.includes("GenerateRequestsPerDayPerProjectPerModel")
  );
}

/**
 * Gemini's requests-per-day quotas reset at midnight Pacific time (per
 * Google's rate-limit docs), not UTC. Returns that instant (ms) after `now`,
 * DST-aware via Intl.
 */
export function nextPacificMidnight(now = Date.now()): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    year: "numeric",
    month: "numeric",
    day: "numeric",
  }).formatToParts(new Date(now));
  const part = (type: string) => Number(parts.find((entry) => entry.type === type)?.value);
  // Pacific is UTC-7 or UTC-8; start from 07:00 UTC on the next Pacific
  // calendar day and step to 08:00 UTC if that's still before midnight there.
  const candidate = Date.UTC(part("year"), part("month") - 1, part("day") + 1, 7);
  const hourThere = Number(
    new Intl.DateTimeFormat("en-US", {
      timeZone: "America/Los_Angeles",
      hour: "numeric",
      hourCycle: "h23",
    }).format(new Date(candidate)),
  );
  return hourThere === 0 ? candidate : candidate + 3_600_000;
}

// Exhaustion is shared across serverless instances through the sync_status
// table (`id = "gemini-quota:<model>"`, `last_synced_at` = exhausted until),
// cached in memory briefly so every call doesn't hit the database.
const QUOTA_ROW_PREFIX = "gemini-quota:";
const EXHAUSTION_CACHE_MS = 60_000;
let exhaustionCache: { loadedAt: number; until: Map<string, number> } | null = null;

async function loadExhaustion(): Promise<Map<string, number>> {
  if (exhaustionCache && Date.now() - exhaustionCache.loadedAt < EXHAUSTION_CACHE_MS) {
    return exhaustionCache.until;
  }
  const until = new Map<string, number>();
  try {
    const rows = await db
      .select()
      .from(syncStatus)
      .where(like(syncStatus.id, `${QUOTA_ROW_PREFIX}%`));
    for (const row of rows)
      until.set(row.id.slice(QUOTA_ROW_PREFIX.length), row.lastSyncedAt.getTime());
  } catch (error) {
    // A database hiccup must not block Gemini calls — fall back to whatever
    // this instance already knows.
    console.error("Couldn't load Gemini quota state:", error);
    if (exhaustionCache) return exhaustionCache.until;
  }
  exhaustionCache = { loadedAt: Date.now(), until };
  return until;
}

async function markExhausted(model: string): Promise<void> {
  const until = new Date(nextPacificMidnight());
  const cached = await loadExhaustion();
  cached.set(model, until.getTime());
  try {
    await db
      .insert(syncStatus)
      .values({ id: `${QUOTA_ROW_PREFIX}${model}`, lastSyncedAt: until })
      .onConflictDoUpdate({ target: syncStatus.id, set: { lastSyncedAt: until } });
  } catch (error) {
    console.error(`Couldn't persist Gemini quota state for ${model}:`, error);
  }
}

/** Lets callers show a specific "try again tomorrow" message instead of a generic failure. */
export async function isGeminiQuotaExhaustedForToday(): Promise<boolean> {
  return (await getActiveGeminiModel()) === null;
}

// Every Gemini caller in this app (manual match, cover letter draft, CV
// parsing, and each job scored inside auto-match's loop) funnels through
// this one function, so a single process-wide "last call" timestamp is
// enough to throttle across all of them — not just calls within the same
// loop. Without this, a manual click landing shortly after another Gemini
// call (from auto-match, another tab, or another manual action) hits the
// same free-tier per-minute quota window and 429s immediately, with no
// memory of that recent call to space around.
const MIN_GAP_MS = 4000;
let lastCallAt = 0;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForThrottleSlot(): Promise<void> {
  const wait = lastCallAt + MIN_GAP_MS - Date.now();
  if (wait > 0) await sleep(wait);
  lastCallAt = Date.now();
}

// Free-tier models are prone to transient failures under load — 503
// overload responses and plain network timeouts alike — and to hitting
// their requests-per-minute quota (429). A 429 means "already over quota
// this window," so it backs off using the server's own `retryDelay` when
// given, falling back to a much longer backoff than a transient
// 503/network error would get; anything else keeps the short backoff. A 429
// against a model's daily quota instead switches to the next configured
// model (see isDailyQuotaError()) and retries immediately rather than
// backing off — a different model has its own separate quota.
//
// `fn` receives the active model name so callers don't hardcode one.
// `attempts` bounds transient-error retries on top of switching through
// every configured model on daily-quota errors, so it defaults relative to
// how many models are configured rather than a flat number.
export async function withGeminiRetry<T>(
  fn: (model: string) => Promise<T>,
  attempts = configuredModels().length + 2,
): Promise<T | null> {
  for (let attempt = 1; attempt <= attempts; attempt++) {
    const model = await getActiveGeminiModel();
    if (!model) {
      console.error(
        "Gemini daily quota already exhausted on every configured model — skipping call.",
      );
      return null;
    }

    await waitForThrottleSlot();
    try {
      return await fn(model);
    } catch (error) {
      if (isDailyQuotaError(error)) {
        await markExhausted(model);
        console.error(
          `Gemini daily quota exhausted for ${model}, trying next configured model:`,
          error,
        );
        continue;
      }
      if (attempt === attempts) {
        console.error("Gemini call failed after retries:", error);
        return null;
      }
      const retryDelayMs = isRateLimitError(error) ? retryDelayMsFromError(error) : null;
      const backoffMs = retryDelayMs ?? (isRateLimitError(error) ? attempt * 8000 : attempt * 1500);
      await sleep(backoffMs);
    }
  }
  return null;
}
