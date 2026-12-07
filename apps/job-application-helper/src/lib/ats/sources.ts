// Single list of the job sources the app can sync — used by the Sync
// buttons, the daily cron, the sources panel and the dashboard.

export const AGGREGATOR_IDS = [
  "remoteok",
  "arbeitnow",
  "remotive",
  "himalayas",
  "jobicy",
  "hackernews",
] as const;
export type AggregatorId = (typeof AGGREGATOR_IDS)[number];

export const AGGREGATOR_LABELS: Record<AggregatorId, string> = {
  remoteok: "RemoteOK",
  arbeitnow: "Arbeitnow",
  remotive: "Remotive",
  himalayas: "Himalayas",
  jobicy: "Jobicy",
  hackernews: "HN Who is hiring",
};

export function isAggregatorId(value: unknown): value is AggregatorId {
  return typeof value === "string" && (AGGREGATOR_IDS as readonly string[]).includes(value);
}

/** Sources whose every posting is remote. */
export const REMOTE_ONLY_SOURCES = ["remoteok", "remotive", "himalayas", "jobicy"] as const;

export const BOARD_SOURCES = ["greenhouse", "lever", "ashby"] as const;
export type BoardSource = (typeof BOARD_SOURCES)[number];

export const BOARD_LABELS: Record<BoardSource, string> = {
  greenhouse: "Greenhouse",
  lever: "Lever",
  ashby: "Ashby",
};

export function isBoardSource(value: unknown): value is BoardSource {
  return typeof value === "string" && (BOARD_SOURCES as readonly string[]).includes(value);
}
