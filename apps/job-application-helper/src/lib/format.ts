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
