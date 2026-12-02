CREATE TYPE "public"."dismiss_reason" AS ENUM('discarded', 'expired');--> statement-breakpoint
CREATE TABLE "dismissed_jobs" (
	"source" "job_source" NOT NULL,
	"external_id" varchar(256) NOT NULL,
	"title" varchar(256),
	"company" varchar(256),
	"reason" "dismiss_reason" NOT NULL,
	"dismissed_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "dismissed_jobs_source_external_id_pk" PRIMARY KEY("source","external_id")
);
