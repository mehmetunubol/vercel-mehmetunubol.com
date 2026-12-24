import type { ChecklistDefaults, ChecklistKey, MonthState } from "@/lib/checklist";
import { emptyMonthState } from "@/lib/checklist";
import { getOrCreateChecklistFolder, readDefaults, readState } from "@/lib/drive";
import { buildMimeMessage, createGmailDraft } from "@/lib/gmail";

export type Draft = { to?: string; subject: string; body: string };

// What the tools need from the outside world. Evals pass a fake one.
export type AccountingBackend = {
  readMonth(checklist: ChecklistKey, month: string): Promise<{ state: MonthState; defaults: ChecklistDefaults }>;
  createDraft(draft: Draft): Promise<{ draftId: string }>;
};

// The real one: delegates to the web app's Drive and Gmail clients. Takes a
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
  };
}
