import { REMOTE_ONLY_SOURCES } from "@/lib/ats/sources";
import type { NormalizedJob } from "@/lib/jobs";

// Recognises remote postings that are only open to people in the US or
// Canada ("Remote (US only)", "must be based in the US", "authorized to work
// in the United States", …). Aggregator syncs skip them. A posting that also
// names a region outside North America (Europe, EMEA, worldwide, …) in its
// header or next to the restriction is kept.

// Uppercase "US" / "U.S." / "USA" only — lowercase "us" is the pronoun.
const US_ABBREVIATION = /\bU\.?S\.?A?\.?(?![A-Za-z])/g;

const NA = String.raw`(?:united states|canada|canadian|north america|americas)(?:\s*(?:\/|&|and|or|,)\s*(?:united states|canada))?`;

const NA_ONLY_PATTERNS: RegExp[] = [
  // "US only", "US-based", "Canada only", "North America residents"
  new RegExp(String.raw`\b${NA}\s*[- ]?\s*(?:only|based|residents?)\b`, "i"),
  // "Remote (US)", "Remote - USA", "Remote, Canada", "Remote in the US", "Remote within North America"
  new RegExp(
    String.raw`\bremote\b\s*(?:[-–—(:,/|]\s*|\s(?:in|within|from)\s+)(?:the\s+)?${NA}\b`,
    "i",
  ),
  // "must be based/located/residing in the US"
  new RegExp(
    String.raw`\b(?:must|need to|required to|should)\s+(?:be\s+)?(?:based|located|living|residing|reside|live)\s+in\s+(?:the\s+)?${NA}\b`,
    "i",
  ),
  // "authorized/eligible to work in the US", "US work authorization"
  new RegExp(
    String.raw`\b(?:authori[sz]ed|authori[sz]ation|eligible|legally able|permitted)\s+to\s+work\s+in\s+(?:the\s+)?${NA}\b`,
    "i",
  ),
  new RegExp(String.raw`\b${NA}\s+work\s+authori[sz]ation\b`, "i"),
  /\bunited states (?:citizens?|citizenship|persons?)\b|\bgreen card\b|\bsecurity clearance\b/i,
];

const ELSEWHERE =
  /\b(?:worldwide|anywhere|global(?:ly)?|international(?:ly)?|europe|european|eu|emea|uk|united kingdom|germany|netherlands|spain|portugal|poland|turkey|t[uü]rkiye|latam|latin america|apac|asia|africa|any time ?zone|all time ?zones)\b/i;

const CONTEXT_CHARS = 150;

function isRemote(job: Pick<NormalizedJob, "source" | "location" | "title">): boolean {
  return (
    (REMOTE_ONLY_SOURCES as readonly string[]).includes(job.source) ||
    /remote/i.test(job.location ?? "") ||
    /remote/i.test(job.title)
  );
}

export function isNorthAmericaOnlyRemote(
  job: Pick<NormalizedJob, "source" | "location" | "title" | "rawDescription">,
): boolean {
  if (!isRemote(job)) return false;
  // The location is the board's own region; the opening of the description
  // is where restrictions are usually stated.
  const firstLine = job.rawDescription.split("\n")[0] ?? "";
  const normalize = (value: string) => value.replace(US_ABBREVIATION, "united states");
  const header = normalize(`${job.location ?? ""}\n${job.title}\n${firstLine}`);
  const text = normalize(
    `${job.location ?? ""}\n${job.title}\n${job.rawDescription.slice(0, 4000)}`,
  );

  for (const pattern of NA_ONLY_PATTERNS) {
    const match = pattern.exec(text);
    if (!match) continue;
    const around = text.slice(
      Math.max(0, match.index - CONTEXT_CHARS),
      match.index + match[0].length + CONTEXT_CHARS,
    );
    if (ELSEWHERE.test(header) || ELSEWHERE.test(around)) return false;
    return true;
  }
  return false;
}
