/**
 * Sites of Mehmet's own products. Links to them from this site carry UTM
 * parameters so their analytics can tell the visit came from here.
 * `site.ts` keeps the plain URLs: `/api/profile` and the CV generator use them.
 */
const TRACKED_HOSTS = ["commoboard.com"];

/** Where on this site the link sits; becomes `utm_medium`. */
export type UtmMedium = "projects" | "recently_shipped";

export function withUtm(href: string, medium: UtmMedium): string {
  if (!href.startsWith("http")) return href;
  const url = new URL(href);
  const host = url.hostname.replace(/^www\./, "");
  if (!TRACKED_HOSTS.includes(host)) return href;
  url.searchParams.set("utm_source", "mehmetunubol.com");
  url.searchParams.set("utm_medium", medium);
  url.searchParams.set("utm_campaign", "web");
  return url.toString();
}
