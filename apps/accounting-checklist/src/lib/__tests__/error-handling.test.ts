import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createWriteQueue, enqueueWrite, flushWrites, retryUnsaved, type WriteResult } from "@/lib/write-queue";
import { MAX_UPLOAD_BYTES, describeHttpError, uploadTooLargeMessage } from "@/lib/http-errors";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const respond = (...statuses: number[]) => {
  const calls: { url: string; body: unknown }[] = [];
  const fetchImpl = vi.fn(async (url: string, init: RequestInit) => {
    calls.push({ url, body: JSON.parse(String(init.body)) });
    const status = statuses.shift() ?? 200;
    return { ok: status < 400, status };
  });
  return { calls, fetchImpl };
};

describe("failed background saves", () => {
  it("are reported, not silent", async () => {
    const results: WriteResult[] = [];
    const q = createWriteQueue<string>((r) => results.push(r));
    const { fetchImpl } = respond(503);
    enqueueWrite(q, "/state", "edit", 700, fetchImpl);
    await vi.advanceTimersByTimeAsync(700);
    expect(results.at(-1)).toEqual({ ok: false, status: 503, unsavedCount: 1 });
  });

  it("are kept and re-sent by Retry, then cleared", async () => {
    const results: WriteResult[] = [];
    const q = createWriteQueue<string>((r) => results.push(r));
    const { calls, fetchImpl } = respond(500, 200);
    enqueueWrite(q, "/state", "edit", 700, fetchImpl);
    await vi.advanceTimersByTimeAsync(700);
    expect(await retryUnsaved(q, fetchImpl)).toBe(true);
    expect(calls.map((c) => c.body)).toEqual(["edit", "edit"]);
    expect(results.at(-1)).toMatchObject({ ok: true, unsavedCount: 0 });
  });

  it("are superseded by a newer edit of the same document (it carries the full state)", async () => {
    const q = createWriteQueue<string>();
    const { calls, fetchImpl } = respond(500, 200);
    enqueueWrite(q, "/state", "old", 700, fetchImpl);
    await vi.advanceTimersByTimeAsync(700);
    enqueueWrite(q, "/state", "new", 700, fetchImpl);
    await vi.advanceTimersByTimeAsync(700);
    expect(q.unsaved.size).toBe(0);
    await retryUnsaved(q, fetchImpl);
    expect(calls.map((c) => c.body)).toEqual(["old", "new"]); // "old" is never re-sent over "new"
  });

  it("make flush report failure, so dependent actions (draft, summary) stop", async () => {
    const q = createWriteQueue<string>();
    const { fetchImpl } = respond(401);
    enqueueWrite(q, "/state", "edit", 700, fetchImpl);
    expect(await flushWrites(q, fetchImpl)).toBe(false);
  });

  it("treat a dropped connection as a failure", async () => {
    const results: WriteResult[] = [];
    const q = createWriteQueue<string>((r) => results.push(r));
    const fetchImpl = vi.fn(async () => {
      throw new TypeError("Failed to fetch");
    });
    enqueueWrite(q, "/state", "edit", 700, fetchImpl);
    expect(await flushWrites(q, fetchImpl)).toBe(false);
    expect(results.at(-1)).toEqual({ ok: false, status: undefined, unsavedCount: 1 });
  });
});

describe("error messages", () => {
  it("explain the common failures in plain words", () => {
    expect(describeHttpError("upload", 413)).toMatch(/rejected it as too large/);
    expect(describeHttpError("save", 401)).toMatch(/session expired/);
    expect(describeHttpError("save", undefined)).toMatch(/no connection/);
    expect(describeHttpError("save", 502)).toMatch(/\(502\)/);
    expect(describeHttpError("save", 429)).toMatch(/rate-limiting/);
  });

  it("tells the user the file size and the limit", () => {
    const msg = uploadTooLargeMessage("statement.pdf", 6 * 1024 * 1024);
    expect(msg).toContain("6.0 MB");
    expect(msg).toContain("4.0 MB");
    expect(MAX_UPLOAD_BYTES).toBeLessThan(4.5 * 1024 * 1024);
  });
});
