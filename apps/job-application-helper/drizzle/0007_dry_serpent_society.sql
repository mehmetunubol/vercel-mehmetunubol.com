ALTER TYPE "public"."job_source" ADD VALUE 'remotive';--> statement-breakpoint
ALTER TYPE "public"."job_source" ADD VALUE 'himalayas';--> statement-breakpoint
ALTER TYPE "public"."job_source" ADD VALUE 'jobicy';--> statement-breakpoint
ALTER TYPE "public"."job_source" ADD VALUE 'ashby';--> statement-breakpoint
ALTER TABLE "search_preferences" ADD COLUMN "remote_regions" jsonb DEFAULT '[]'::jsonb NOT NULL;