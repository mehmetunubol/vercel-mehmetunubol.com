import { sql } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";
import { applications, jobs } from "@/lib/db/schema";
import { qualified } from "@/lib/db/sql";

describe("qualified", () => {
  it("renders table-qualified column names", () => {
    const query = new PgDialect().sqlToQuery(
      sql`${qualified(applications.jobId)} = ${qualified(jobs.id)}`,
    );
    expect(query.sql).toBe('"applications"."job_id" = "jobs"."id"');
  });
});
