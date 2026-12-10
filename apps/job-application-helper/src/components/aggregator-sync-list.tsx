import { Badge } from "@repo/ui";
import { syncAggregator } from "@/app/jobs/actions";
import { ActionForm } from "@/components/action-form";
import { AGGREGATOR_IDS, AGGREGATOR_LABELS } from "@/lib/ats/sources";
import { formatTimeAgo } from "@/lib/format";

/** Not synced, or not for two days — the daily cron should have run. */
function isStale(syncedAt: Date | null): boolean {
  return !syncedAt || Date.now() - syncedAt.getTime() > 48 * 3_600_000;
}

/** One row per aggregator: name, last sync, and a Sync button. */
export function AggregatorSyncList({
  lastSynced,
  autoSync,
}: {
  /** `aggregator:<id>` → last successful sync. */
  lastSynced: Map<string, Date>;
  /** Aggregator id → auto-sync enabled; missing = enabled. */
  autoSync: Map<string, boolean>;
}) {
  return (
    <ul className="divide-y divide-border">
      {AGGREGATOR_IDS.map((id) => {
        const syncedAt = lastSynced.get(`aggregator:${id}`) ?? null;
        const stale = isStale(syncedAt);
        return (
          <li key={id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
            <span className="flex min-w-0 items-center gap-2">
              <span className="font-medium">{AGGREGATOR_LABELS[id]}</span>
              <span
                className={`text-xs tabular-nums ${stale ? "text-amber-500" : "text-muted"}`}
                suppressHydrationWarning
              >
                {syncedAt ? `synced ${formatTimeAgo(syncedAt)}` : "never synced"}
              </span>
              {(autoSync.get(id) ?? true) ? null : (
                <Badge variant="default" className="text-muted">
                  auto-sync off
                </Badge>
              )}
            </span>
            <ActionForm
              action={syncAggregator}
              hiddenFields={{ source: id }}
              submitLabel="Sync"
              pendingText="Syncing…"
              variant="outline"
              size="sm"
              className="flex flex-wrap items-center justify-end gap-2"
            />
          </li>
        );
      })}
    </ul>
  );
}
