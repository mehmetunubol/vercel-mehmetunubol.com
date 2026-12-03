// A debounced, ordered PATCH queue for one kind of document (state.json or
// defaults.json).
//
// - Debounced so rapid edits (fast typing) collapse into one PATCH instead
//   of a request per keystroke: overlapping requests could race Drive's
//   find-or-create-by-name check and each create a duplicate file.
// - Each pending write carries the URL it was made for, so switching
//   checklists can never send one checklist's data to another's file.
// - Writes are chained, and `flushWrites` waits for any write already in
//   flight, so "flush, then ask the server to read" really reads the latest.
// - A failed write is never dropped: it's kept as unsaved (unless a newer
//   write for the same document supersedes it) so it can be retried, and
//   `onResult` tells the UI, so a failed save is never silent.

export type WriteResult = { ok: boolean; status?: number; unsavedCount: number };

export type WriteQueue<T> = {
  timer: ReturnType<typeof setTimeout> | null;
  pending: { url: string; body: T } | null;
  inFlight: Promise<boolean> | null;
  // Latest body that failed to save, per document URL.
  unsaved: Map<string, T>;
  onResult?: (result: WriteResult) => void;
};

type FetchLike = (url: string, init: RequestInit) => Promise<{ ok: boolean; status?: number }>;

export function createWriteQueue<T>(onResult?: (result: WriteResult) => void): WriteQueue<T> {
  return { timer: null, pending: null, inFlight: null, unsaved: new Map(), onResult };
}

function send<T>(queue: WriteQueue<T>, url: string, body: T, fetchImpl: FetchLike): Promise<boolean> {
  const previous = queue.inFlight;
  const write = (async () => {
    const previousOk = previous ? await previous : true;
    const response = await fetchImpl(url, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }).catch(() => null);
    const ok = Boolean(response?.ok);

    if (ok) {
      // Writes are chained, so this one is at least as new as any earlier
      // failure for the same document.
      queue.unsaved.delete(url);
    } else if (queue.pending?.url !== url) {
      // Keep it for retry, unless a newer edit for the same document is
      // already queued (that one carries the full, newer state).
      queue.unsaved.set(url, body);
    }
    queue.onResult?.({ ok, status: response?.status, unsavedCount: queue.unsaved.size });
    return previousOk && ok;
  })();

  queue.inFlight = write;
  void write.finally(() => {
    if (queue.inFlight === write) queue.inFlight = null;
  });
  return write;
}

// Sends the queued write now (if any) and resolves once it and every
// earlier write have landed — false if any of them failed.
export function flushWrites<T>(queue: WriteQueue<T>, fetchImpl: FetchLike = fetch): Promise<boolean> {
  if (queue.timer) {
    clearTimeout(queue.timer);
    queue.timer = null;
  }

  const toSend = queue.pending;
  queue.pending = null;
  if (!toSend) return queue.inFlight ?? Promise.resolve(true);
  return send(queue, toSend.url, toSend.body, fetchImpl);
}

// Re-sends every write that failed (and wasn't superseded since).
export async function retryUnsaved<T>(queue: WriteQueue<T>, fetchImpl: FetchLike = fetch): Promise<boolean> {
  const pendingOk = await flushWrites(queue, fetchImpl);
  const writes = [...queue.unsaved.entries()].map(([url, body]) => send(queue, url, body, fetchImpl));
  const results = await Promise.all(writes);
  return pendingOk && results.every(Boolean);
}

export function enqueueWrite<T>(
  queue: WriteQueue<T>,
  url: string,
  body: T,
  delayMs = 700,
  fetchImpl: FetchLike = fetch,
): void {
  // A write still queued for a *different* document goes out first rather
  // than being replaced.
  if (queue.pending && queue.pending.url !== url) void flushWrites(queue, fetchImpl);
  // This edit carries the document's full latest state, so it supersedes
  // any earlier failed save of it.
  queue.unsaved.delete(url);
  queue.pending = { url, body };
  if (queue.timer) clearTimeout(queue.timer);
  queue.timer = setTimeout(() => {
    void flushWrites(queue, fetchImpl);
  }, delayMs);
}
