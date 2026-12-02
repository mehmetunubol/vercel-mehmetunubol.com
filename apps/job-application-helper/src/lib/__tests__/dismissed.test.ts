import { afterEach, describe, expect, it, vi } from "vitest";
import { DrizzleQueryError } from "drizzle-orm/errors";
import { isMissingTableError } from "../dismissed";

describe("isMissingTableError", () => {
  it("detects Postgres 42P01 wrapped in drizzle's query error", () => {
    const cause = Object.assign(new Error('relation "dismissed_jobs" does not exist'), { code: "42P01" });
    expect(isMissingTableError(new DrizzleQueryError("select 1", [], cause))).toBe(true);
  });

  it("ignores other database errors", () => {
    const cause = Object.assign(new Error("duplicate key"), { code: "23505" });
    expect(isMissingTableError(new DrizzleQueryError("insert", [], cause))).toBe(false);
    expect(isMissingTableError(new Error("network"))).toBe(false);
  });
});

describe("upsertJobs skips dismissed jobs", () => {
  afterEach(() => {
    vi.resetModules();
    vi.doUnmock("@/lib/db");
    vi.doUnmock("@/lib/dismissed");
  });

  it("inserts only jobs that aren't dismissed", async () => {
    const inserted: unknown[][] = [];
    const chain = {
      values(rows: unknown[]) {
        inserted.push(rows);
        return chain;
      },
      onConflictDoUpdate: async () => undefined,
    };
    vi.doMock("@/lib/db", () => ({ db: { insert: () => chain } }));
    vi.doMock("@/lib/dismissed", async (importOriginal) => ({
      ...(await importOriginal<typeof import("../dismissed")>()),
      findDismissedKeys: async () => new Set(["remoteok::gone"]),
    }));

    const { upsertJobs } = await import("../jobs");
    const base = { source: "remoteok" as const, url: "u", title: "t", company: "c", rawDescription: "" };
    const result = await upsertJobs([
      { ...base, externalId: "gone" },
      { ...base, externalId: "kept" },
    ]);

    expect(result.processed).toBe(1);
    expect(inserted.flat().map((row) => (row as { externalId: string }).externalId)).toEqual(["kept"]);
  });
});
