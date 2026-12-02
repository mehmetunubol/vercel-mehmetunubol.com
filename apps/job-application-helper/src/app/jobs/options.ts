import type { ExperienceLevel, JobType, PostedWithin, Workplace } from "@/lib/linkedin/filters";

export const JOB_TYPE_OPTIONS: JobType[] = [
  "full-time",
  "part-time",
  "contract",
  "temporary",
  "volunteer",
  "internship",
  "other",
];
export const WORKPLACE_OPTIONS: Workplace[] = ["onsite", "remote", "hybrid"];
export const EXPERIENCE_OPTIONS: ExperienceLevel[] = [
  "intern",
  "entry",
  "associate",
  "senior",
  "director",
  "executive",
];
export const POSTED_WITHIN_OPTIONS: PostedWithin[] = ["1h", "24h", "week", "month"];

/** Shared input styling for the forms on /jobs. */
export const inputClass =
  "w-full rounded-md border border-border bg-transparent px-2.5 py-1.5 text-sm transition-colors focus:border-accent focus:outline-none";
