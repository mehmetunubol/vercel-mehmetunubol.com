import { google, type drive_v3 } from "googleapis";
import { Readable } from "node:stream";
import {
  CHECKLISTS,
  EMPTY_DEFAULTS,
  EMPTY_STATE,
  parseChecklistDefaults,
  parseChecklistState,
  type ChecklistDefaults,
  type ChecklistKey,
  type ChecklistState,
} from "@/lib/checklist";

const PARENT_FOLDER_NAME = "Accounting Checklist";
const STATE_FILE_NAME = "state.json";
const DEFAULTS_FILE_NAME = "defaults.json";
const FOLDER_MIME = "application/vnd.google-apps.folder";

function driveClient(accessToken: string): drive_v3.Drive {
  const auth = new google.auth.OAuth2();
  auth.setCredentials({ access_token: accessToken });
  return google.drive({ version: "v3", auth });
}

async function findOrCreateFolder(
  drive: drive_v3.Drive,
  name: string,
  parentId?: string,
): Promise<string> {
  const parentClause = parentId ? ` and '${parentId}' in parents` : "";
  const query = `name='${name}' and mimeType='${FOLDER_MIME}' and trashed=false${parentClause}`;

  const existing = await drive.files.list({
    q: query,
    fields: "files(id, name, isAppAuthorized)",
    spaces: "drive",
  });

  // Only this app's own folders: with drive.readonly a same-named folder
  // made elsewhere is visible too, and the app couldn't write into it.
  const found = existing.data.files?.find((f) => f.isAppAuthorized);
  if (found?.id) return found.id;

  const created = await drive.files.create({
    requestBody: {
      name,
      mimeType: FOLDER_MIME,
      parents: parentId ? [parentId] : undefined,
    },
    fields: "id",
  });

  if (!created.data.id) throw new Error(`Failed to create Drive folder "${name}"`);
  return created.data.id;
}

// Drive allows multiple files with the same name in one folder, so a race
// between overlapping requests (e.g. rapid edits before debouncing) can
// each independently see "no file yet" and create their own. This is a
// self-healing safety net: if duplicates are ever found, keep the most
// recently modified one and delete the rest, rather than letting them pile
// up. Only used for our own generated JSON/doc files, never for folders
// (which may hold irreplaceable user-uploaded receipts).
//
// Only files this app created count (isAppAuthorized). With drive.readonly
// the app also *sees* same-named files other tools wrote (e.g. a state.json
// an automation once created) — it can't write or delete those, and they
// were never its data. Treating them as duplicates made the cleanup's
// delete fail and took the whole load down with it.
async function findFile(
  drive: drive_v3.Drive,
  name: string,
  parentId: string,
): Promise<string | null> {
  const existing = await drive.files.list({
    q: `name='${name}' and '${parentId}' in parents and trashed=false`,
    fields: "files(id, name, modifiedTime, isAppAuthorized)",
    orderBy: "modifiedTime desc",
    spaces: "drive",
  });

  const files = (existing.data.files ?? []).filter((f) => f.isAppAuthorized);
  const [keep, ...duplicates] = files;
  if (!keep?.id) return null;

  if (duplicates.length > 0) {
    // Best effort: a failed cleanup must never break reading the file.
    await Promise.all(
      duplicates.map((f) =>
        f.id
          ? drive.files.delete({ fileId: f.id }).catch((error: unknown) => {
              console.error(`Couldn't remove duplicate "${name}" (${f.id}):`, error);
            })
          : Promise.resolve(),
      ),
    );
  }

  return keep.id;
}

// Resolves to the nested "Accounting Checklist/<checklist folder>" folder —
// this becomes the effective "root" for that checklist's state.json and
// month subfolders, keeping each checklist's data physically separate.
export async function getOrCreateChecklistFolder(
  accessToken: string,
  checklistKey: ChecklistKey,
): Promise<string> {
  const drive = driveClient(accessToken);
  const parentId = await findOrCreateFolder(drive, PARENT_FOLDER_NAME);
  return findOrCreateFolder(drive, CHECKLISTS[checklistKey].driveFolder, parentId);
}

export async function getOrCreateMonthFolder(
  accessToken: string,
  rootFolderId: string,
  monthKey: string,
): Promise<string> {
  return findOrCreateFolder(driveClient(accessToken), monthKey, rootFolderId);
}

async function readJsonFile<T>(
  drive: drive_v3.Drive,
  fileName: string,
  folderId: string,
  parse: (raw: unknown) => T,
  fallback: T,
): Promise<T> {
  const fileId = await findFile(drive, fileName, folderId);
  if (!fileId) return fallback;

  const response = await drive.files.get({ fileId, alt: "media" }, { responseType: "json" });
  return parse(response.data);
}

async function writeJsonFile(
  drive: drive_v3.Drive,
  fileName: string,
  folderId: string,
  data: unknown,
): Promise<void> {
  const fileId = await findFile(drive, fileName, folderId);
  const body = Readable.from([JSON.stringify(data, null, 2)]);
  const media = { mimeType: "application/json", body };

  if (fileId) {
    await drive.files.update({ fileId, media });
    return;
  }

  await drive.files.create({
    requestBody: { name: fileName, parents: [folderId] },
    media,
    fields: "id",
  });
}

export async function readState(accessToken: string, rootFolderId: string): Promise<ChecklistState> {
  return readJsonFile(driveClient(accessToken), STATE_FILE_NAME, rootFolderId, parseChecklistState, EMPTY_STATE);
}

export async function writeState(
  accessToken: string,
  rootFolderId: string,
  state: ChecklistState,
): Promise<void> {
  return writeJsonFile(driveClient(accessToken), STATE_FILE_NAME, rootFolderId, state);
}

export async function readDefaults(
  accessToken: string,
  rootFolderId: string,
): Promise<ChecklistDefaults> {
  return readJsonFile(
    driveClient(accessToken),
    DEFAULTS_FILE_NAME,
    rootFolderId,
    parseChecklistDefaults,
    EMPTY_DEFAULTS,
  );
}

export async function writeDefaults(
  accessToken: string,
  rootFolderId: string,
  defaults: ChecklistDefaults,
): Promise<void> {
  return writeJsonFile(driveClient(accessToken), DEFAULTS_FILE_NAME, rootFolderId, defaults);
}

const SUMMARY_FILE_NAME = "Summary";
const GOOGLE_DOC_MIME = "application/vnd.google-apps.document";

// Re-created (not updated in place) each time — Drive's HTML-to-Doc import
// conversion is simplest and most reliable on create, and a printable
// summary has no history worth preserving between regenerations.
export async function upsertSummaryDoc(
  accessToken: string,
  monthFolderId: string,
  html: string,
): Promise<{ id: string; webViewLink: string }> {
  const drive = driveClient(accessToken);
  const existingId = await findFile(drive, SUMMARY_FILE_NAME, monthFolderId);
  if (existingId) {
    await drive.files.delete({ fileId: existingId });
  }

  const created = await drive.files.create({
    requestBody: { name: SUMMARY_FILE_NAME, mimeType: GOOGLE_DOC_MIME, parents: [monthFolderId] },
    media: { mimeType: "text/html", body: Readable.from([html]) },
    fields: "id, webViewLink",
  });

  if (!created.data.id || !created.data.webViewLink) {
    throw new Error("Failed to create summary doc");
  }

  return { id: created.data.id, webViewLink: created.data.webViewLink };
}

export type DownloadResult =
  | { kind: "downloaded"; mimeType: string; size: number; data: Buffer }
  | { kind: "too_large"; size: number };

// Only works for files this app created (drive.file scope) — which is
// every attachment uploaded through the checklist UI. Checks the size from
// metadata first, so a file that won't fit in `maxBytes` is never pulled
// into memory just to be discarded.
export async function downloadFile(
  accessToken: string,
  fileId: string,
  maxBytes: number,
): Promise<DownloadResult> {
  const drive = driveClient(accessToken);
  const meta = await drive.files.get({ fileId, fields: "mimeType, size" });
  const declaredSize = meta.data.size ? Number(meta.data.size) : undefined;
  if (declaredSize !== undefined && declaredSize > maxBytes) {
    return { kind: "too_large", size: declaredSize };
  }

  const content = await drive.files.get({ fileId, alt: "media" }, { responseType: "arraybuffer" });
  const data = Buffer.from(content.data as ArrayBuffer);
  // Size can be absent from metadata — re-check against the real bytes.
  if (data.length > maxBytes) return { kind: "too_large", size: data.length };
  return {
    kind: "downloaded",
    mimeType: meta.data.mimeType ?? "application/octet-stream",
    size: data.length,
    data,
  };
}

// Moves an upload to Drive's trash (restorable for 30 days) rather than
// deleting it outright. drive.file scope: only files this app created.
export async function trashFile(accessToken: string, fileId: string): Promise<void> {
  await driveClient(accessToken).files.update({ fileId, requestBody: { trashed: true } });
}

// Creates or replaces a text file (CSV, JSON) by name in a folder — same
// name each time, so re-running a month's analysis updates it in place.
export async function upsertTextFile(
  accessToken: string,
  folderId: string,
  name: string,
  mimeType: string,
  content: string,
): Promise<{ id: string; webViewLink: string }> {
  const drive = driveClient(accessToken);
  const fileId = await findFile(drive, name, folderId);
  const media = { mimeType, body: Readable.from([content]) };
  const res = fileId
    ? await drive.files.update({ fileId, media, fields: "id, webViewLink" })
    : await drive.files.create({ requestBody: { name, parents: [folderId] }, media, fields: "id, webViewLink" });
  if (!res.data.id || !res.data.webViewLink) throw new Error(`Failed to save "${name}" to Drive`);
  return { id: res.data.id, webViewLink: res.data.webViewLink };
}

export async function readJsonFileById(accessToken: string, fileId: string): Promise<unknown> {
  const res = await driveClient(accessToken).files.get({ fileId, alt: "media" }, { responseType: "json" });
  return res.data;
}

export type DriveEntry = { id: string; name: string; mimeType: string; modifiedTime: string; webViewLink: string };

// Read-only listing (works across the whole Drive with drive.readonly).
export async function listFolderChildren(accessToken: string, folderId: string): Promise<DriveEntry[]> {
  const drive = driveClient(accessToken);
  const out: DriveEntry[] = [];
  let pageToken: string | undefined;
  do {
    const res = await drive.files.list({
      q: `'${folderId}' in parents and trashed=false`,
      fields: "nextPageToken, files(id, name, mimeType, modifiedTime, webViewLink)",
      pageSize: 1000,
      pageToken,
      spaces: "drive",
    });
    for (const f of res.data.files ?? []) {
      if (f.id && f.name) {
        out.push({
          id: f.id,
          name: f.name,
          mimeType: f.mimeType ?? "",
          modifiedTime: f.modifiedTime ?? "",
          webViewLink: f.webViewLink ?? "",
        });
      }
    }
    pageToken = res.data.nextPageToken ?? undefined;
  } while (pageToken);
  return out;
}

export async function findFoldersByName(accessToken: string, name: string): Promise<string[]> {
  const res = await driveClient(accessToken).files.list({
    q: `name='${name.replace(/'/g, "\\'")}' and mimeType='${FOLDER_MIME}' and trashed=false`,
    fields: "files(id)",
    spaces: "drive",
  });
  return (res.data.files ?? []).flatMap((f) => (f.id ? [f.id] : []));
}

export async function downloadText(accessToken: string, fileId: string): Promise<string> {
  const res = await driveClient(accessToken).files.get({ fileId, alt: "media" }, { responseType: "text" });
  return String(res.data);
}

export async function uploadFile(
  accessToken: string,
  monthFolderId: string,
  filename: string,
  mimeType: string,
  buffer: Buffer,
): Promise<{ id: string; webViewLink: string }> {
  const drive = driveClient(accessToken);
  const created = await drive.files.create({
    requestBody: { name: filename, parents: [monthFolderId] },
    media: { mimeType, body: Readable.from([buffer]) },
    fields: "id, webViewLink",
  });

  if (!created.data.id || !created.data.webViewLink) {
    throw new Error(`Failed to upload "${filename}" to Drive`);
  }

  return { id: created.data.id, webViewLink: created.data.webViewLink };
}
