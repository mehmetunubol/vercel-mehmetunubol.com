import type { ChecklistKey, MonthState } from "@/lib/checklist";

export type ChecklistFile = MonthState["files"][number];

// Report entries that point at a given Drive file (reused, not copied).
export function linksTo(month: MonthState | undefined, driveFileId: string): ChecklistFile[] {
  return (month?.files ?? []).filter((f) => f.linkedFrom && f.driveFileId === driveFileId);
}

// Adds a reference to an existing upload under `targetIndex` — the same
// Drive file, so nothing is uploaded twice. No-op if it's already there.
export function linkFile(
  month: MonthState,
  file: ChecklistFile,
  targetIndex: number,
  source: { checklist: ChecklistKey; itemIndex: number },
): MonthState {
  if (month.files.some((f) => f.itemIndex === targetIndex && f.driveFileId === file.driveFileId)) return month;
  return {
    ...month,
    files: [
      ...month.files,
      {
        itemIndex: targetIndex,
        driveFileId: file.driveFileId,
        name: file.name,
        webViewLink: file.webViewLink,
        linkedFrom: source,
      },
    ],
  };
}

export function removeFileEntry(month: MonthState, itemIndex: number, driveFileId: string): MonthState {
  return {
    ...month,
    files: month.files.filter((f) => !(f.itemIndex === itemIndex && f.driveFileId === driveFileId)),
  };
}

export function removeLinksTo(month: MonthState, driveFileId: string): MonthState {
  return { ...month, files: month.files.filter((f) => !(f.linkedFrom && f.driveFileId === driveFileId)) };
}

// What removing an entry should do to the Drive file itself:
// - a link: nothing (the original still lives in its own checklist)
// - an original still linked elsewhere: ask; keep the file unless the
//   links are removed too
// - an original used nowhere else: move it to Drive's trash (restorable
//   for 30 days)
export type RemovalPlan = { kind: "unlink_only" } | { kind: "trash" } | { kind: "ask"; linkCount: number };

export function planRemoval(entry: ChecklistFile, linksElsewhere: number): RemovalPlan {
  if (entry.linkedFrom) return { kind: "unlink_only" };
  if (linksElsewhere > 0) return { kind: "ask", linkCount: linksElsewhere };
  return { kind: "trash" };
}
