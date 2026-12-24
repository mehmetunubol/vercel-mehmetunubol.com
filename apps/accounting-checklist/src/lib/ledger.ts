import { z } from "zod";
import { formatKurus, parseKurus } from "@/lib/statements/money";

// One row per financial document found in the mailbox.

export const LEDGER_CATEGORIES = [
  "client income",
  "electricity",
  "water",
  "internet",
  "mobile phone",
  "rent",
  "accountant",
  "social security",
  "tax",
  "software",
  "other",
] as const;

// Strict on purpose: "1.350" would be ambiguous between 1.35 and 1350.
const amount = z.string().regex(/^\d+(\.\d{1,2})?$/, 'Use a plain amount such as "1350.45"');

export const ledgerEntrySchema = z.object({
  date: z.iso.date().describe("Document date, YYYY-MM-DD"),
  type: z.enum(["invoice", "receipt", "payment", "refund"]),
  direction: z.enum(["income", "expense"]).describe("Whether money comes in or goes out; amounts are always positive"),
  category: z.enum(LEDGER_CATEGORIES),
  issuer: z.string().min(1).describe("Who issued the document"),
  documentNo: z.string().describe('Invoice or receipt number exactly as printed, "" if there is none'),
  description: z.string(),
  amount: amount.describe('Total including tax, dot decimal, no thousands separator, e.g. "1350.45"'),
  currency: z.string().regex(/^[A-Z]{3}$/).describe("ISO code, e.g. TRY, EUR"),
  tax: amount.or(z.literal("")).describe('VAT (KDV) included in the total, "" if not stated'),
  messageId: z.string().min(1).describe("Id of the email it came from"),
});

export type LedgerEntry = z.infer<typeof ledgerEntrySchema>;

const COLUMNS: { key: keyof LedgerEntry; title: string }[] = [
  { key: "date", title: "Date" },
  { key: "type", title: "Type" },
  { key: "direction", title: "Direction" },
  { key: "category", title: "Category" },
  { key: "issuer", title: "Issuer" },
  { key: "documentNo", title: "Document no" },
  { key: "description", title: "Description" },
  { key: "amount", title: "Amount" },
  { key: "currency", title: "Currency" },
  { key: "tax", title: "Tax" },
  { key: "messageId", title: "Gmail message id" },
];

export const LEDGER_HEADER = COLUMNS.map((c) => c.title);

const isMoney = (key: keyof LedgerEntry) => key === "amount" || key === "tax";

// Amounts become numbers so the sheet can sum them.
export function toRow(entry: LedgerEntry): (string | number)[] {
  return COLUMNS.map(({ key }) => (isMoney(key) && entry[key] !== "" ? Number(entry[key]) : entry[key]));
}

// Rows can have been edited by hand, so this doesn't validate; an amount
// that can't be read is kept as typed.
export type StoredEntry = Record<keyof LedgerEntry, string>;

export function fromRow(row: unknown[]): StoredEntry {
  return Object.fromEntries(
    COLUMNS.map(({ key }, i) => {
      const cell = row[i] ?? "";
      const kurus = isMoney(key) ? parseKurus(cell) : null;
      return [key, kurus === null ? String(cell) : formatKurus(kurus)];
    }),
  ) as StoredEntry;
}

function duplicateKey(e: StoredEntry): string {
  const documentNo = e.documentNo.replace(/\s/g, "").toUpperCase();
  const total = `${parseKurus(e.amount) ?? e.amount}|${e.currency}`;
  // The same document can arrive in two emails (a reminder, a forward).
  // Without a number, only the same email counts as the same document.
  return `${documentNo || e.messageId}|${total}`;
}

export function splitDuplicates(
  existing: StoredEntry[],
  incoming: LedgerEntry[],
): { fresh: LedgerEntry[]; duplicates: LedgerEntry[] } {
  const seen = new Set(existing.map(duplicateKey));
  const fresh: LedgerEntry[] = [];
  const duplicates: LedgerEntry[] = [];
  for (const entry of incoming) {
    const key = duplicateKey(entry);
    (seen.has(key) ? duplicates : fresh).push(entry);
    seen.add(key);
  }
  return { fresh, duplicates };
}
