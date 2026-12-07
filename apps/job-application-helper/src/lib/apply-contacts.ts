// Finds how to apply from a posting's text — the e-mail addresses and links
// it names. Used for sources without an apply button (Hacker News posts).

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;
// "jobs [at] acme [dot] com", "jobs(at)acme.com", "jobs at acme dot com".
// A bare " at " only counts with a spelled-out " dot ", so ordinary prose
// ("join us at acme.com") isn't read as an address.
const OBFUSCATED_BRACKETED =
  /([A-Za-z0-9._%+-]+)\s*[[(]\s*at\s*[\])]\s*([A-Za-z0-9-]+(?:\s*(?:\.|[[(]\s*dot\s*[\])]|\s+dot\s+)\s*[A-Za-z0-9-]+)+)/gi;
const OBFUSCATED_WORDS = /([A-Za-z0-9._%+-]+)\s+at\s+([A-Za-z0-9-]+(?:\s+dot\s+[A-Za-z0-9-]+)+)/gi;
const URL = /https?:\/\/[^\s<>"')\]]+/g;
const APPLY_HINT =
  /apply|job|career|hiring|greenhouse|lever\.co|ashbyhq|workable|recruit|position/i;

function normalizeDomain(raw: string): string {
  return raw.replace(/\s*(?:[[(]\s*dot\s*[\])]|\s+dot\s+|\.)\s*/gi, ".").toLowerCase();
}

export interface ApplyContacts {
  emails: string[];
  links: string[];
}

export function extractApplyContacts(text: string): ApplyContacts {
  const emails = new Set<string>();
  for (const match of text.matchAll(EMAIL)) emails.add(match[0].toLowerCase().replace(/\.$/, ""));
  for (const pattern of [OBFUSCATED_BRACKETED, OBFUSCATED_WORDS]) {
    for (const match of text.matchAll(pattern)) {
      const domain = normalizeDomain(match[2]!);
      if (/\.[a-z]{2,}$/.test(domain)) emails.add(`${match[1]!.toLowerCase()}@${domain}`);
    }
  }

  const links = new Set<string>();
  for (const match of text.matchAll(URL)) {
    const url = match[0].replace(/[.,;:!?]+$/, "");
    if (/news\.ycombinator\.com/i.test(url) || url.endsWith("...")) continue;
    links.add(url);
  }
  // Links that look like an application or careers page first.
  const sortedLinks = [...links].sort(
    (a, b) => Number(APPLY_HINT.test(b)) - Number(APPLY_HINT.test(a)),
  );
  return { emails: [...emails].slice(0, 5), links: sortedLinks.slice(0, 6) };
}

// Mail clients and browsers cut long mailto: URLs, so a long letter is left
// out of the link (and copied by hand) instead of arriving truncated.
const MAX_MAILTO_BODY = 1800;

export function mailtoHref(email: string, subject: string, body?: string | null): string {
  const params = [`subject=${encodeURIComponent(subject)}`];
  if (body && body.length <= MAX_MAILTO_BODY) params.push(`body=${encodeURIComponent(body)}`);
  return `mailto:${email}?${params.join("&")}`;
}

export function mailtoIncludesBody(body?: string | null): boolean {
  return !!body && body.length <= MAX_MAILTO_BODY;
}
