import { describe, expect, it } from "vitest";
import { remoteLocation } from "../ats/aggregators";
import { formatTimeAgo } from "../format";
import { safeJsonParse } from "../gemini";
import { prepareJobsForUpsert, type NormalizedJob } from "../jobs";

function job(overrides: Partial<NormalizedJob> = {}): NormalizedJob {
  return {
    source: "arbeitnow",
    externalId: "a",
    url: "https://example.com",
    title: "Engineer",
    company: "Acme",
    rawDescription: "",
    ...overrides,
  };
}

describe("prepareJobsForUpsert", () => {
  it("keeps one row per (source, externalId) — the last one wins", () => {
    const result = prepareJobsForUpsert([
      job({ externalId: "1", title: "Old" }),
      job({ externalId: "2" }),
      job({ externalId: "1", title: "New" }),
    ]);
    expect(result.map((row) => [row.externalId, row.title])).toEqual([
      ["1", "New"],
      ["2", "Engineer"],
    ]);
  });

  it("treats the same id from different sources as different jobs", () => {
    expect(prepareJobsForUpsert([job({ source: "remoteok" }), job({ source: "arbeitnow" })])).toHaveLength(2);
  });

  it("truncates fields to their column lengths instead of failing the batch", () => {
    const [row] = prepareJobsForUpsert([job({ title: "x".repeat(400), location: "y".repeat(300) })]);
    expect(row!.title).toHaveLength(256);
    expect(row!.location).toHaveLength(256);
  });

  it("drops rows with a missing or over-long externalId", () => {
    expect(prepareJobsForUpsert([job({ externalId: "" }), job({ externalId: "z".repeat(300) })])).toEqual([]);
  });
});

describe("remoteLocation", () => {
  it("labels an empty location as Remote", () => {
    expect(remoteLocation(undefined)).toBe("Remote");
    expect(remoteLocation("  ")).toBe("Remote");
  });

  it("prefixes a region and leaves locations that already say remote", () => {
    expect(remoteLocation("Worldwide")).toBe("Remote (Worldwide)");
    expect(remoteLocation("Remote, EU")).toBe("Remote, EU");
  });
});

describe("safeJsonParse", () => {
  it("parses plain and fenced JSON", () => {
    expect(safeJsonParse('{"a":1}')).toEqual({ a: 1 });
    expect(safeJsonParse('```json\n{"a":1}\n```')).toEqual({ a: 1 });
  });

  it("returns undefined for malformed output instead of throwing", () => {
    expect(safeJsonParse("not json")).toBeUndefined();
  });
});

describe("formatTimeAgo", () => {
  const now = Date.UTC(2026, 11, 2, 12, 0, 0);
  it("formats minutes, hours and days", () => {
    expect(formatTimeAgo(null, now)).toBe("never");
    expect(formatTimeAgo(new Date(now - 20_000), now)).toBe("just now");
    expect(formatTimeAgo(new Date(now - 5 * 60_000), now)).toBe("5m ago");
    expect(formatTimeAgo(new Date(now - 3 * 3_600_000), now)).toBe("3h ago");
    expect(formatTimeAgo(new Date(now - 2 * 86_400_000), now)).toBe("2d ago");
  });
});
