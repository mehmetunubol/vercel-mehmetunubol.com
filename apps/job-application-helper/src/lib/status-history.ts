import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  applicationStatusEnum,
  applicationStatusEvents,
  applications,
  jobs,
} from "@/lib/db/schema";
import { tolerateMissingTable } from "@/lib/db/tolerant";

export type ApplicationStatus = (typeof applicationStatusEnum.enumValues)[number];

const TABLE = "application_status_events";

/**
 * Raw `sql` columns skip drizzle's column mapping, so a `timestamp` (stored
 * as UTC, no zone) can arrive as "2026-12-03 10:00:00.123" — parse it as UTC
 * rather than server-local time.
 */
export function parseDbTimestamp(value: Date | string): Date {
  if (value instanceof Date) return value;
  const iso = value.includes("T") ? value : value.replace(" ", "T");
  return new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(iso) ? iso : `${iso}Z`);
}

/** Days in "applied" without any later status change before a follow-up is suggested. */
export const FOLLOW_UP_AFTER_DAYS = 14;

/** Logs that applications entered `status`. Call after every status change; skipped if the table is missing. */
export async function recordStatusEvents(
  applicationIds: string[],
  status: ApplicationStatus,
): Promise<void> {
  if (applicationIds.length === 0) return;
  await tolerateMissingTable(
    TABLE,
    async () => {
      await db
        .insert(applicationStatusEvents)
        .values(applicationIds.map((applicationId) => ({ applicationId, status })));
    },
    undefined,
  );
}

/** Status timeline for one application, oldest first. */
export async function getStatusHistory(applicationId: string) {
  return tolerateMissingTable(
    TABLE,
    () =>
      db
        .select({ status: applicationStatusEvents.status, at: applicationStatusEvents.createdAt })
        .from(applicationStatusEvents)
        .where(eq(applicationStatusEvents.applicationId, applicationId))
        .orderBy(asc(applicationStatusEvents.createdAt)),
    [],
  );
}

/** When each application most recently entered its *current* status. */
export async function getCurrentStatusSince(
  rows: { id: string; status: ApplicationStatus }[],
): Promise<Map<string, Date>> {
  if (rows.length === 0) return new Map();
  const events = await tolerateMissingTable(
    TABLE,
    () =>
      db
        .select({
          applicationId: applicationStatusEvents.applicationId,
          status: applicationStatusEvents.status,
          at: applicationStatusEvents.createdAt,
        })
        .from(applicationStatusEvents)
        .where(
          inArray(
            applicationStatusEvents.applicationId,
            rows.map((row) => row.id),
          ),
        )
        .orderBy(desc(applicationStatusEvents.createdAt)),
    [],
  );
  const currentStatus = new Map(rows.map((row) => [row.id, row.status]));
  const since = new Map<string, Date>();
  for (const event of events) {
    if (
      !since.has(event.applicationId) &&
      currentStatus.get(event.applicationId) === event.status
    ) {
      since.set(event.applicationId, event.at);
    }
  }
  return since;
}

/**
 * The user's applications sitting in "applied" for at least
 * FOLLOW_UP_AFTER_DAYS since they got there — oldest first.
 */
export async function listFollowUps(userId: string, now = Date.now()) {
  const cutoff = new Date(now - FOLLOW_UP_AFTER_DAYS * 86_400_000);
  const appliedAt = sql<Date>`(
    SELECT max(${applicationStatusEvents.createdAt}) FROM ${applicationStatusEvents}
    WHERE ${applicationStatusEvents.applicationId} = ${applications.id}
      AND ${applicationStatusEvents.status} = 'applied'
  )`;
  return tolerateMissingTable(TABLE, async () => {
    const rows = await db
      .select({
        applicationId: applications.id,
        jobId: jobs.id,
        title: jobs.title,
        company: jobs.company,
        appliedAt: sql<Date | string>`${appliedAt}`,
      })
      .from(applications)
      .innerJoin(jobs, eq(applications.jobId, jobs.id))
      .where(
        and(
          eq(applications.userId, userId),
          eq(applications.status, "applied"),
          sql`${appliedAt} < ${cutoff.toISOString()}::timestamp`,
        ),
      )
      .orderBy(sql`${appliedAt} ASC`);
    return rows.map((row) => ({ ...row, appliedAt: parseDbTimestamp(row.appliedAt) }));
  }, []);
}
