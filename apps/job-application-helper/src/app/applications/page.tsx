import { and, eq, ne } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { requireUserId } from "@/lib/auth";
import { db } from "@/lib/db";
import { applicationStatusEnum, applications } from "@/lib/db/schema";
import {
  FOLLOW_UP_AFTER_DAYS,
  getCurrentStatusSince,
  recordStatusEvents,
} from "@/lib/status-history";
import { AppShell } from "@/components/app-shell";
import { KanbanBoard, type KanbanApplication, type KanbanColumn } from "@/components/kanban-board";

const STATUSES = applicationStatusEnum.enumValues;

const STATUS_DOT: Record<(typeof STATUSES)[number], string> = {
  discovered: "bg-neutral-400 dark:bg-neutral-500",
  matched: "bg-sky-500",
  drafted: "bg-amber-500",
  ready: "bg-accent",
  applied: "bg-blue-500",
  interviewing: "bg-violet-500",
  rejected: "bg-red-500",
  offer: "bg-emerald-500",
};

const COLUMNS: KanbanColumn[] = STATUSES.map((status) => ({
  status,
  label: status,
  dotClassName: STATUS_DOT[status],
}));

// Callable directly from the client kanban board (drag-and-drop, or the
// per-card status dropdown) — not FormData-based like a plain form action.
async function updateApplicationStatus(
  applicationId: string,
  status: string,
): Promise<{ ok: boolean }> {
  "use server";
  const userId = await requireUserId();
  if (!userId) return { ok: false };
  if (!STATUSES.includes(status as (typeof STATUSES)[number])) return { ok: false };

  const nextStatus = status as (typeof STATUSES)[number];
  const updated = await db
    .update(applications)
    .set({ status: nextStatus, updatedAt: new Date() })
    .where(
      and(
        eq(applications.id, applicationId),
        eq(applications.userId, userId),
        ne(applications.status, nextStatus),
      ),
    )
    .returning({ id: applications.id });
  await recordStatusEvents(
    updated.map((row) => row.id),
    nextStatus,
  );

  revalidatePath("/applications");
  return { ok: true };
}

export default async function ApplicationsPage() {
  const userId = await requireUserId();
  const rows = userId
    ? await db.query.applications.findMany({
        where: eq(applications.userId, userId),
        with: { job: true },
        orderBy: (applications, { desc }) => [desc(applications.updatedAt)],
      })
    : [];

  const statusSince = await getCurrentStatusSince(rows);

  const kanbanApplications: KanbanApplication[] = rows.map((row) => ({
    id: row.id,
    status: row.status,
    jobId: row.jobId,
    jobTitle: row.job?.title ?? "Untitled job",
    jobCompany: row.job?.company ?? "",
    hasCoverLetter: Boolean(row.coverLetter),
    hasNotes: Boolean(row.notes),
    statusSince: statusSince.get(row.id)?.toISOString() ?? null,
  }));

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">Applications</h1>
          <p className="text-sm text-muted">
            {rows.length} tracked, across every stage. Drag a card between columns, or use the
            dropdown on a card.
          </p>
        </div>

        <KanbanBoard
          columns={COLUMNS}
          applications={kanbanApplications}
          moveAction={updateApplicationStatus}
          followUpAfterDays={FOLLOW_UP_AFTER_DAYS}
        />
      </div>
    </AppShell>
  );
}
