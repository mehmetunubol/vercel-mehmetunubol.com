import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DrizzleQueryError } from "drizzle-orm/errors";
import { formatDate } from "../format";
import { clientIp } from "../login-limit";
import { parseDbTimestamp } from "../status-history";

describe("parseDbTimestamp", () => {
  it("reads zone-less database timestamps as UTC", () => {
    expect(parseDbTimestamp("2026-12-03 10:00:00.123").toISOString()).toBe(
      "2026-12-03T10:00:00.123Z",
    );
    expect(parseDbTimestamp("2026-12-03T10:00:00").toISOString()).toBe("2026-12-03T10:00:00.000Z");
  });

  it("keeps explicit zones and Date values", () => {
    expect(parseDbTimestamp("2026-12-03T10:00:00+02:00").toISOString()).toBe(
      "2026-12-03T08:00:00.000Z",
    );
    const date = new Date();
    expect(parseDbTimestamp(date)).toBe(date);
  });
});

describe("formatDate", () => {
  it("renders a fixed, UTC-based day", () => {
    expect(formatDate(new Date("2026-12-03T23:30:00Z"))).toBe("3 Dec 2026");
  });
});

describe("clientIp", () => {
  it("takes the first x-forwarded-for address", () => {
    expect(clientIp(new Headers({ "x-forwarded-for": "203.0.113.7, 10.0.0.1" }))).toBe(
      "203.0.113.7",
    );
  });

  it("falls back to x-real-ip, then null", () => {
    expect(clientIp(new Headers({ "x-real-ip": "198.51.100.2" }))).toBe("198.51.100.2");
    expect(clientIp(new Headers())).toBeNull();
  });
});

describe("before migration 0006 is applied", () => {
  // The top-level imports above already loaded these modules with the real db.
  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    vi.resetModules();
    vi.doUnmock("@/lib/db");
  });

  it("login limiting and status history fall back instead of throwing", async () => {
    // A query-builder stand-in: every method returns the chain, and awaiting
    // it rejects the way a query on a missing table does.
    const missingTable = new DrizzleQueryError(
      "q",
      [],
      Object.assign(new Error("relation does not exist"), { code: "42P01" }),
    );
    const chain: object = new Proxy(
      {},
      {
        get: (_target, prop) =>
          prop === "then"
            ? (_resolve: unknown, reject: (error: unknown) => void) => reject(missingTable)
            : () => chain,
      },
    );
    vi.doMock("@/lib/db", () => ({ db: chain }));

    const login = await import("../login-limit");
    const history = await import("../status-history");
    await expect(login.isLoginBlocked("me", "1.2.3.4")).resolves.toBe(false);
    await expect(login.recordFailedLogin("me", null)).resolves.toBeUndefined();
    await expect(history.recordStatusEvents(["a"], "applied")).resolves.toBeUndefined();
    await expect(history.getStatusHistory("a")).resolves.toEqual([]);
    await expect(history.listFollowUps("u")).resolves.toEqual([]);
  });
});
