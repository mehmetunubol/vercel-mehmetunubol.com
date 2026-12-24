import { google, type drive_v3, type sheets_v4 } from "googleapis";
import { fromRow, LEDGER_HEADER, toRow, type LedgerEntry, type StoredEntry } from "@/lib/ledger";

// The ledger spreadsheet. drive.file scope: only a spreadsheet this app
// created can be found, read or written, never the user's other sheets.

const SPREADSHEET_NAME = "Accounting Ledger";
const TAB = "Ledger";
const SPREADSHEET_MIME = "application/vnd.google-apps.spreadsheet";

function clients(accessToken: string): { drive: drive_v3.Drive; sheets: sheets_v4.Sheets } {
  const auth = new google.auth.OAuth2();
  auth.setCredentials({ access_token: accessToken });
  return { drive: google.drive({ version: "v3", auth }), sheets: google.sheets({ version: "v4", auth }) };
}

async function findLedger(drive: drive_v3.Drive): Promise<string | null> {
  const res = await drive.files.list({
    q: `name='${SPREADSHEET_NAME}' and mimeType='${SPREADSHEET_MIME}' and trashed=false`,
    fields: "files(id)",
    spaces: "drive",
  });
  const files = res.data.files ?? [];
  // Never guess or clean up here: either one may hold real records.
  if (files.length > 1) throw new Error(`Drive has ${files.length} spreadsheets named "${SPREADSHEET_NAME}"; keep one`);
  return files[0]?.id ?? null;
}

async function createLedger(sheets: sheets_v4.Sheets): Promise<string> {
  const res = await sheets.spreadsheets.create({
    fields: "spreadsheetId",
    requestBody: {
      properties: { title: SPREADSHEET_NAME },
      sheets: [
        {
          properties: { title: TAB, gridProperties: { frozenRowCount: 1 } },
          data: [{ rowData: [{ values: LEDGER_HEADER.map((stringValue) => ({ userEnteredValue: { stringValue } })) }] }],
        },
      ],
    },
  });
  if (!res.data.spreadsheetId) throw new Error("Failed to create the ledger spreadsheet");
  return res.data.spreadsheetId;
}

async function readRows(sheets: sheets_v4.Sheets, spreadsheetId: string): Promise<StoredEntry[]> {
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range: `${TAB}!A:${String.fromCharCode(64 + LEDGER_HEADER.length)}`,
    valueRenderOption: "UNFORMATTED_VALUE",
    dateTimeRenderOption: "FORMATTED_STRING",
  });
  const [header = [], ...rows] = res.data.values ?? [];
  // Columns are positional, so moved ones would mix up the data.
  if (LEDGER_HEADER.some((title, i) => header[i] !== title)) {
    throw new Error(`The "${TAB}" tab's first columns must be: ${LEDGER_HEADER.join(", ")}`);
  }
  return rows.filter((row) => row.some((cell) => cell !== "")).map(fromRow);
}

// Empty when there is no ledger yet; reading never creates one.
export async function readLedger(accessToken: string): Promise<StoredEntry[]> {
  const { drive, sheets } = clients(accessToken);
  const id = await findLedger(drive);
  return id ? readRows(sheets, id) : [];
}

export async function appendToLedger(accessToken: string, entries: LedgerEntry[]): Promise<{ url: string }> {
  const { drive, sheets } = clients(accessToken);
  const spreadsheetId = (await findLedger(drive)) ?? (await createLedger(sheets));
  await sheets.spreadsheets.values.append({
    spreadsheetId,
    range: `${TAB}!A1`,
    // RAW: text from an email that starts with "=" must not run as a formula.
    valueInputOption: "RAW",
    insertDataOption: "INSERT_ROWS",
    requestBody: { values: entries.map(toRow) },
  });
  return { url: `https://docs.google.com/spreadsheets/d/${spreadsheetId}` };
}
