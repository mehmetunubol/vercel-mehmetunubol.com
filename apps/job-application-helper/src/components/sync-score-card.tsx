import { Card, CardContent, CardHeader, CardTitle } from "@repo/ui";
import Link from "next/link";
import { scoreNewJobsAction, syncAllAggregators } from "@/app/jobs/actions";
import { ActionForm } from "@/components/action-form";
import { AggregatorSyncList } from "@/components/aggregator-sync-list";
import type { ScoringStatus } from "@/lib/auto-match";

/** Sync every source and score new jobs — shown at the top of /jobs and on the dashboard. */
export function SyncScoreCard({
  lastSynced,
  autoSync,
  scoring,
}: {
  lastSynced: Map<string, Date>;
  autoSync: Map<string, boolean>;
  scoring: ScoringStatus | null;
}) {
  return (
    <Card>
      <CardHeader className="space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle className="text-base">Sync & score</CardTitle>
            <p className="mt-1 text-xs text-muted">
              Every source syncs daily at 07:00 UTC; new jobs matching your preferences are scored
              at 08:00 UTC.
            </p>
          </div>
          <ActionForm
            action={syncAllAggregators}
            submitLabel="Sync all"
            pendingText="Syncing every source…"
            size="sm"
          />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border p-2.5 text-sm">
          {scoring?.state === "no-preferences" ? (
            <span className="text-muted">
              Scoring needs your search preferences —{" "}
              <Link href="/preferences" className="text-accent hover:underline">
                set them
              </Link>
              .
            </span>
          ) : scoring?.state === "no-profile" ? (
            <span className="text-muted">
              Scoring needs your CV —{" "}
              <Link href="/profile" className="text-accent hover:underline">
                add a profile
              </Link>
              .
            </span>
          ) : scoring?.state === "ready" && scoring.unscored === 0 ? (
            <span className="text-muted">Every job matching your preferences is scored.</span>
          ) : scoring?.state === "ready" ? (
            <>
              <span>
                <span className="font-medium tabular-nums">{scoring.unscored}</span>{" "}
                <span className="text-muted">
                  job{scoring.unscored === 1 ? "" : "s"} waiting to be scored
                </span>
              </span>
              <ActionForm
                action={scoreNewJobsAction}
                submitLabel="Score new jobs"
                pendingText="Scoring… (about a minute)"
                size="sm"
                variant="outline"
                className="flex flex-col items-end gap-1.5"
              />
            </>
          ) : null}
        </div>
      </CardHeader>
      <CardContent>
        <AggregatorSyncList lastSynced={lastSynced} autoSync={autoSync} />
      </CardContent>
    </Card>
  );
}
