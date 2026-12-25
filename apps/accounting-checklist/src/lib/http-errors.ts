// Turns a failed request into a sentence the user can act on, so no
// failure is ever silent or shown as a raw status code.

// Vercel rejects request bodies over 4.5 MB with 413 before our code runs.
// Leave headroom for multipart overhead.
export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;

export function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function uploadTooLargeMessage(fileName: string, size: number): string {
  return `"${fileName}" is ${formatBytes(size)} — the limit is ${formatBytes(MAX_UPLOAD_BYTES)}. Compress it or export a smaller PDF/screenshot, then upload again.`;
}

// `status` is undefined when the request never got a response (offline,
// DNS, connection dropped).
export function describeHttpError(action: string, status: number | undefined): string {
  if (status === undefined) return `Couldn't ${action} — no connection. Check your internet and try again.`;
  if (status === 401) return `Couldn't ${action} — your session expired. Sign out and sign back in.`;
  if (status === 403) return `Couldn't ${action} — Google Drive refused access. Sign out and sign back in.`;
  if (status === 413) return `Couldn't ${action} — the server rejected it as too large. Try a smaller or compressed file.`;
  if (status === 429) return `Couldn't ${action} — Google is rate-limiting requests. Wait a minute and try again.`;
  if (status === 504) return `Couldn't ${action} — it took too long and was cut off. Try again.`;
  if (status >= 500) return `Couldn't ${action} — Google Drive or the server had a problem (${status}). Try again.`;
  return `Couldn't ${action} (error ${status}). Try again.`;
}
