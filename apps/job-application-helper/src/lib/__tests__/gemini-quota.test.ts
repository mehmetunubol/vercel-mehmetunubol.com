import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { nextPacificMidnight } from "../gemini";

const utc = (iso: string) => new Date(iso).getTime();

describe("nextPacificMidnight", () => {
  it("returns 08:00 UTC the next day in winter (PST, UTC-8)", () => {
    expect(nextPacificMidnight(utc("2026-12-03T10:00:00Z"))).toBe(utc("2026-12-04T08:00:00Z"));
  });

  it("returns 07:00 UTC the next day in summer (PDT, UTC-7)", () => {
    expect(nextPacificMidnight(utc("2026-07-01T10:00:00Z"))).toBe(utc("2026-07-02T07:00:00Z"));
  });

  it("uses the Pacific calendar day, not the UTC one", () => {
    // 07:59 UTC on Dec 3 is still 23:59 on Dec 2 in Los Angeles.
    expect(nextPacificMidnight(utc("2026-12-03T07:59:00Z"))).toBe(utc("2026-12-03T08:00:00Z"));
  });

  it("handles the DST switch days", () => {
    // DST starts Mar 8 2026: the next midnight (Mar 9) is in PDT.
    expect(nextPacificMidnight(utc("2026-03-08T12:00:00Z"))).toBe(utc("2026-03-09T07:00:00Z"));
    // DST ends Nov 1 2026: the next midnight (Nov 2) is in PST.
    expect(nextPacificMidnight(utc("2026-11-01T12:00:00Z"))).toBe(utc("2026-11-02T08:00:00Z"));
  });
});

describe("withGeminiRetry quota state", () => {
  // The top-level import above already loaded gemini.ts with the real db.
  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    vi.resetModules();
    vi.doUnmock("@/lib/db");
    vi.unstubAllEnvs();
  });

  function mockDb(rows: { id: string; lastSyncedAt: Date }[], inserted: unknown[]) {
    vi.doMock("@/lib/db", () => ({
      db: {
        select: () => ({ from: () => ({ where: async () => rows }) }),
        insert: () => ({
          values: (value: unknown) => {
            inserted.push(value);
            return { onConflictDoUpdate: async () => undefined };
          },
        }),
      },
    }));
  }

  it("skips a model another instance marked exhausted in the database", async () => {
    vi.stubEnv("GEMINI_MODELS", "model-a,model-b");
    mockDb([{ id: "gemini-quota:model-a", lastSyncedAt: new Date(Date.now() + 3_600_000) }], []);
    const { withGeminiRetry } = await import("../gemini");

    const used: string[] = [];
    await withGeminiRetry(async (model) => {
      used.push(model);
      return "ok";
    });
    expect(used).toEqual(["model-b"]);
  });

  it("persists exhaustion on a daily-quota error and falls back to the next model", async () => {
    vi.stubEnv("GEMINI_MODELS", "model-a,model-b");
    const inserted: unknown[] = [];
    mockDb([], inserted);
    const { withGeminiRetry } = await import("../gemini");

    const used: string[] = [];
    const result = await withGeminiRetry(async (model) => {
      used.push(model);
      if (model === "model-a") throw new Error("429 GenerateRequestsPerDayPerProjectPerModel-FreeTier");
      return "ok";
    });

    expect(result).toBe("ok");
    expect(used).toEqual(["model-a", "model-b"]);
    expect(inserted).toEqual([{ id: "gemini-quota:model-a", lastSyncedAt: expect.any(Date) }]);
  }, 15_000);
});
