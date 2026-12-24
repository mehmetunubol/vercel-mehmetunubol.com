import type { ChecklistDefaults, ChecklistKey, MonthState } from "@/lib/checklist";
import { emptyMonthState } from "@/lib/checklist";
import { getOrCreateChecklistFolder, readDefaults, readState } from "@/lib/drive";
import { buildMimeMessage, createGmailDraft } from "@/lib/gmail";
import * as inbox from "@/lib/gmail-inbox";
import type { LedgerEntry, StoredEntry } from "@/lib/ledger";
import { appendToLedger, readLedger } from "@/lib/sheets";
import { MAX_ATTACHMENT_BYTES } from "./attachment";

export type Draft = { to?: string; subject: string; body: string };

// What the tools need from the outside world. Evals pass a fake one.
export type AccountingBackend = {
  readMonth(checklist: ChecklistKey, month: string): Promise<{ state: MonthState; defaults: ChecklistDefaults }>;
  createDraft(draft: Draft): Promise<{ draftId: string }>;
  searchEmails(
    query: string,
    maxResults: number,
    pageToken?: string,
  ): Promise<{ emails: inbox.EmailSummary[]; nextPageToken?: string }>;
  readEmail(id: string): Promise<inbox.Email>;
  readAttachment(messageId: string, partId: string): Promise<inbox.AttachmentData>;
  readLedger(): Promise<StoredEntry[]>;
  appendToLedger(entries: LedgerEntry[]): Promise<{ url: string }>;
};

// The real one: delegates to the clients in src/lib. Takes a
// getter rather than a token because Google access tokens expire hourly.
export function googleBackend(getAccessToken: () => Promise<string>): AccountingBackend {
  return {
    async readMonth(checklist, month) {
      const token = await getAccessToken();
      const folderId = await getOrCreateChecklistFolder(token, checklist);
      const [state, defaults] = await Promise.all([readState(token, folderId), readDefaults(token, folderId)]);
      return { state: state.months[month] ?? emptyMonthState(), defaults };
    },
    async createDraft(draft) {
      const { draftId } = await createGmailDraft(
        await getAccessToken(),
        buildMimeMessage({ ...draft, attachments: [] }),
      );
      return { draftId };
    },
    searchEmails: async (...args) => inbox.searchEmails(await getAccessToken(), ...args),
    readEmail: async (id) => inbox.readEmail(await getAccessToken(), id),
    readAttachment: async (messageId, partId) =>
      inbox.readAttachment(await getAccessToken(), messageId, partId, MAX_ATTACHMENT_BYTES),
    readLedger: async () => readLedger(await getAccessToken()),
    appendToLedger: async (entries) => appendToLedger(await getAccessToken(), entries),
  };
}
