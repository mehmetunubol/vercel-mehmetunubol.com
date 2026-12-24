import { createSdkMcpServer, tool } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import { CHECKLISTS, fieldValue } from "@/lib/checklist";
import { ledgerEntrySchema, splitDuplicates } from "@/lib/ledger";
import { attachmentContent } from "./attachment";
import type { AccountingBackend } from "./backend";

const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).describe("Month as YYYY-MM");

const json = (value: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(value) }] });

const failure = (message: string) => ({ content: [{ type: "text" as const, text: message }], isError: true });

const READ_ONLY = { annotations: { readOnlyHint: true } };

// Claude Code moves results over 50,000 characters or 25,000 tokens to a
// file, which this agent has no tool to open. Page well below that.
const PAGE_CHARS = 25_000;
const offset = z.number().int().min(0).optional().describe("Continue a long text from a previous result's nextOffset");

function page(text: string, start = 0) {
  const end = start + PAGE_CHARS;
  return { text: text.slice(start, end), ...(end < text.length ? { nextOffset: end } : {}) };
}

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

  // Emails opened in this run, so ledger rows can't cite one that wasn't read.
  const openedEmails = new Set<string>();

  const searchEmails = tool(
    "search_emails",
    'Search the mailbox with Gmail search syntax, e.g. "fatura after:2026/11/01 before:2026/12/01". Newest first. inLedger marks emails that already have a ledger row. Pass nextPageToken back as pageToken for more results.',
    {
      query: z.string().min(1),
      maxResults: z.number().int().min(1).max(50).optional().describe("Default 25"),
      pageToken: z.string().optional(),
    },
    async (args) => {
      const [{ emails, nextPageToken }, ledger] = await Promise.all([
        backend.searchEmails(args.query, args.maxResults ?? 25, args.pageToken),
        backend.readLedger(),
      ]);
      const recorded = new Set(ledger.map((row) => row.messageId));
      return json({ emails: emails.map((e) => ({ ...e, inLedger: recorded.has(e.id) })), nextPageToken });
    },
    READ_ONLY,
  );

  const readEmail = tool(
    "read_email",
    "Read one email's text and list its attachments.",
    { messageId: z.string().min(1), offset },
    async (args) => {
      const { text, ...email } = await backend.readEmail(args.messageId);
      openedEmails.add(args.messageId);
      return json({ ...email, ...page(text, args.offset) });
    },
    READ_ONLY,
  );

  const readAttachment = tool(
    "read_attachment",
    "Read an email attachment: PDF, image, XML (e-Fatura), CSV, HTML or text.",
    { messageId: z.string().min(1), partId: z.string().min(1).describe("From read_email"), offset },
    async (args) => {
      const content = await attachmentContent(await backend.readAttachment(args.messageId, args.partId));
      if (content.kind === "unreadable") return failure(content.reason);
      if (content.kind === "image") {
        return { content: [{ type: "image", mimeType: content.mimeType, data: content.data }] };
      }
      return json(page(content.text, args.offset));
    },
    READ_ONLY,
  );

  const readLedger = tool(
    "read_ledger",
    "Read the ledger spreadsheet's rows for one month.",
    { month },
    async (args) => json((await backend.readLedger()).filter((row) => row.date.startsWith(args.month))),
    READ_ONLY,
  );

  const addLedgerRows = tool(
    "add_ledger_rows",
    "Append documents found in emails to the ledger spreadsheet, one entry per document. Documents already in the ledger are skipped and returned as duplicates. The user is asked to approve it first.",
    { entries: z.array(ledgerEntrySchema).min(1).max(50) },
    async ({ entries }) => {
      const unread = entries.filter((e) => !openedEmails.has(e.messageId)).map((e) => e.messageId);
      if (unread.length > 0) {
        return failure(`Nothing was added. Read these emails with read_email first: ${[...new Set(unread)].join(", ")}`);
      }
      const { fresh, duplicates } = splitDuplicates(await backend.readLedger(), entries);
      const saved = fresh.length > 0 ? await backend.appendToLedger(fresh) : {};
      return json({ added: fresh.length, duplicates, ...saved });
    },
    { annotations: { destructiveHint: true } },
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

  return createSdkMcpServer({
    name: "accounting",
    tools: [readChecklist, searchEmails, readEmail, readAttachment, readLedger, addLedgerRows, createDraft],
    alwaysLoad: true,
  });
}
