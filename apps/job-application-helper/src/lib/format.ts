/** Compact "how long ago" label: "just now", "5m ago", "3h ago", "2d ago"; "never" for null. */
export function formatTimeAgo(date: Date | null, now = Date.now()): string {
  if (!date) return "never";

  const diffMinutes = Math.round((now - date.getTime()) / 60_000);
  if (diffMinutes < 1) return "just now";
  if (diffMinutes < 60) return `${diffMinutes}m ago`;
  const diffHours = Math.round(diffMinutes / 60);
  if (diffHours < 24) return `${diffHours}h ago`;
  const diffDays = Math.round(diffHours / 24);
  return `${diffDays}d ago`;
}

/** "3 Dec 2026" — fixed locale and UTC so server and browser render the same text. */
export function formatDate(date: Date): string {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}
