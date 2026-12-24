import { createSdkMcpServer, tool } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import { CHECKLISTS, fieldValue } from "@/lib/checklist";
import type { AccountingBackend } from "./backend";

const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).describe("Month as YYYY-MM");

const json = (value: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(value) }] });

export function createAccountingServer(backend: AccountingBackend) {
  const readChecklist = tool(
    "read_checklist",
    "Read one checklist for one month: each item with its done flag, field values and uploaded file names, plus custom expenses and credit cards. creditCardDefaults (keyed by card id) applies only to cards that have no entry in creditCards. An item with expectsFile true and no files is missing its document.",
    { checklist: z.enum(["invoices", "payments", "report"]), month },
    async (args) => {
      const { state, defaults } = await backend.readMonth(args.checklist, args.month);
      return json({
        items: CHECKLISTS[args.checklist].items.map((item) => ({
          title: item.title,
          section: item.section,
          done: state.items[item.index] ?? false,
          fields: Object.fromEntries(
            item.fields.map((f) => [f.label, fieldValue(f, state, args.month, defaults) ?? null]),
          ),
          expectsFile: item.hasFile,
          files: state.files.filter((f) => f.itemIndex === item.index).map((f) => f.name),
        })),
        customExpenses: state.customExpenses,
        creditCards: state.creditCards,
        creditCardDefaults: defaults.creditCards,
      });
    },
    // Not readOnlyHint: the Drive client creates missing folders and removes
    // duplicate state files as it reads.
    { annotations: { destructiveHint: false, idempotentHint: true } },
  );

  const createDraft = tool(
    "create_gmail_draft",
    "Create a plain-text Gmail draft without attachments. It is not sent. The user is asked to approve it first.",
    {
      to: z.email().optional().describe("Recipient; leave out to let the user fill it in"),
      subject: z.string().min(1),
      body: z.string().min(1),
    },
    async (args) => json(await backend.createDraft(args)),
    { annotations: { destructiveHint: true } },
  );

  return createSdkMcpServer({ name: "accounting", tools: [readChecklist, createDraft], alwaysLoad: true });
}
