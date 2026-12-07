import { z } from "zod";
import { gemini, safeJsonParse, withGeminiRetry } from "@/lib/gemini";
import type { ProfileData } from "@/lib/profile-schema";

export const matchRationaleSchema = z.object({
  aligned: z.array(z.string()),
  gaps: z.array(z.string()),
  summary: z.string(),
});

export type MatchRationale = z.infer<typeof matchRationaleSchema>;

const matchResultSchema = z.object({
  score: z.number().min(0).max(100),
  aligned: z.array(z.string()),
  gaps: z.array(z.string()),
  summary: z.string(),
});

const responseSchema = z.toJSONSchema(matchResultSchema);

// ProfileData has no candidate-location field (only per-experience-entry
// locations, which describe past jobs, not where the candidate lives today)
// — hardcoded per the user's own statement of where they're based and unable
// to self-fund relocation from.
const CANDIDATE_LOCATION = "Turkey";

function locationRules(candidateLocation: string): string {
  return `LOCATION IS A HARD FILTER, not just a nice-to-have: the candidate is based in ${candidateLocation} and cannot relocate on their own. Before scoring skills/experience fit, work out whether the candidate could actually take this job:
- If the posting is remote (fully remote, or remote within a region/timezone that includes ${candidateLocation}), location is not a blocker — score on merit as usual.
- If the posting is onsite/hybrid in a location other than ${candidateLocation}, check whether it explicitly offers visa sponsorship or relocation support. If it does NOT (which is the common case when relocation isn't mentioned), this job is not realistically applyable regardless of skill match — cap the score at 15 and say so plainly in "gaps" and the summary, even if the candidate's skills are a perfect match.
- If the posting is onsite/hybrid in or near ${candidateLocation}, location is not a blocker — score on merit as usual.
- If the posting's location/remote policy is genuinely unclear from the text, treat it as a moderate risk (not a hard cap) and say so in "gaps" rather than guessing.`;
}

export async function matchJobToProfile(
  jobTitle: string,
  jobCompany: string,
  jobDescription: string,
  profile: ProfileData,
  jobLocation?: string | null,
): Promise<{ score: number; rationale: MatchRationale } | null> {
  const candidateLocation = CANDIDATE_LOCATION;

  const response = await withGeminiRetry((model) =>
    gemini.models.generateContent({
      model,
      contents: [
        {
          role: "user",
          parts: [
            {
              text: `Score how well this candidate profile matches the job posting below, from 0-100. List aligned strengths, gaps/missing requirements, and a one-paragraph summary.

${locationRules(candidateLocation)}

CANDIDATE PROFILE:
${JSON.stringify(profile, null, 2)}

JOB POSTING:
Title: ${jobTitle}
Company: ${jobCompany}
Location: ${jobLocation?.trim() || "not specified"}
Description:
${jobDescription}`,
            },
          ],
        },
      ],
      config: {
        responseMimeType: "application/json",
        responseSchema,
      },
    }),
  );

  if (!response?.text) return null;
  const parsed = matchResultSchema.safeParse(safeJsonParse(response.text));
  if (!parsed.success) {
    console.error(
      "Gemini match response didn't match the expected shape:",
      response.text.slice(0, 500),
    );
    return null;
  }

  const { score, ...rationale } = parsed.data;
  return { score: Math.round(score), rationale };
}

export interface BatchJob {
  title: string;
  company: string;
  location?: string | null;
  description: string;
}

const batchResultSchema = z.object({
  results: z.array(matchResultSchema.extend({ index: z.number().int() })),
});
const batchResponseSchema = z.toJSONSchema(batchResultSchema);

/** Long descriptions are cut so a batch stays a reasonable prompt size. */
export const BATCH_DESCRIPTION_CHARS = 3500;

/**
 * Scores several postings in one Gemini request — the free tier is capped
 * per request, not per token, so batching multiplies how many jobs a day's
 * quota covers. Returns one entry per input job, in order; null where the
 * call failed or the model skipped that job.
 */
export async function matchJobsBatch(
  batch: BatchJob[],
  profile: ProfileData,
): Promise<({ score: number; rationale: MatchRationale } | null)[]> {
  if (batch.length === 0) return [];
  const postings = batch
    .map(
      (job, index) => `### JOB ${index}
Title: ${job.title}
Company: ${job.company}
Location: ${job.location?.trim() || "not specified"}
Description:
${job.description.slice(0, BATCH_DESCRIPTION_CHARS)}`,
    )
    .join("\n\n");

  const response = await withGeminiRetry((model) =>
    gemini.models.generateContent({
      model,
      contents: [
        {
          role: "user",
          parts: [
            {
              text: `Score how well this candidate profile matches EACH of the ${batch.length} job postings below, from 0-100, independently of each other. For each job return its index (the number after "JOB"), the score, up to 4 aligned strengths, up to 4 gaps/missing requirements, and a 1-2 sentence summary. Return exactly one result per job.

${locationRules(CANDIDATE_LOCATION)}

CANDIDATE PROFILE:
${JSON.stringify(profile)}

JOB POSTINGS:
${postings}`,
            },
          ],
        },
      ],
      config: {
        responseMimeType: "application/json",
        responseSchema: batchResponseSchema,
      },
    }),
  );

  const results: ({ score: number; rationale: MatchRationale } | null)[] = batch.map(() => null);
  if (!response?.text) return results;
  const parsed = batchResultSchema.safeParse(safeJsonParse(response.text));
  if (!parsed.success) {
    console.error(
      "Gemini batch match response didn't match the expected shape:",
      response.text.slice(0, 500),
    );
    return results;
  }
  for (const { index, score, ...rationale } of parsed.data.results) {
    if (index >= 0 && index < batch.length && results[index] === null) {
      results[index] = { score: Math.round(score), rationale };
    }
  }
  return results;
}
