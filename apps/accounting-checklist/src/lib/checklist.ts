import { z } from "zod";
import type { ItemIconName } from "@/components/checklist-icons";

export type RepeatableKey = "customExpenses" | "creditCards";

export type ChecklistFieldDef = {
  key: string;
  label: string;
  type: "text" | "number" | "date";
  // Fallback used when the user hasn't configured a default for this key.
  // Only applies to months >= `since` (YYYY-MM), so introducing one never
  // rewrites past months' values or totals. Dates are a day of month.
  builtinDefault?: { value: string | number; since: string };
  // Values that must be entered per month (e.g. "date sent") — no default
  // can be configured, since a pre-filled value would be misleading.
  noDefault?: boolean;
  // Read-only, derived from the month's other fields (e.g. EUR × rate).
  computed?: (fields: Record<string, string | number>) => number | undefined;
};

export type ChecklistItemDef = {
  index: number;
  title: string;
  icon: ItemIconName;
  fields: ChecklistFieldDef[];
  hasFile: boolean;
  fileLabel?: string;
  repeatableKey?: RepeatableKey;
  addEntryLabel?: string;
  // Turkish name used in the accountant email (Report checklist).
  emailLabel?: string;
  // Groups consecutive items under a heading (e.g. one per customer).
  section?: string;
  // Invoices: the Report item this item's uploads are usually sent to —
  // only pre-selects "Add to Report"; any Report document item can be picked.
  reportTarget?: number;
  // Payments: amounts that may already be counted inside a credit card
  // statement can be left out of the outgoing total, per month.
  excludableFromTotal?: boolean;
  excludeFromTotalByDefault?: boolean;
};

export type ChecklistKey = "invoices" | "payments" | "report";

export type ChecklistDef = {
  key: ChecklistKey;
  title: string;
  // Drive folder name, nested under the shared "Accounting Checklist" parent.
  driveFolder: string;
  items: ChecklistItemDef[];
};

// Grouped by customer: each section is one customer's monthly invoicing flow.
const INVOICE_ITEMS: ChecklistItemDef[] = [
  {
    section: "Brainrocket",
    index: 1,
    title: "Binance TR declaration (beyan)",
    icon: "flag",
    fields: [],
    hasFile: false,
  },
  {
    section: "Brainrocket",
    index: 2,
    title: "Deposit screenshot",
    icon: "camera",
    fields: [
      { key: "txid", label: "txid", type: "text" },
      { key: "txDate", label: "Date", type: "date" },
    ],
    hasFile: true,
    fileLabel: "Deposit screenshot",
  },
  {
    section: "Brainrocket",
    index: 3,
    title: "Conversion USDT → TRY",
    icon: "refresh",
    fields: [
      { key: "conversionRate", label: "Rate (kur)", type: "number" },
      { key: "commission", label: "Commission", type: "number" },
      { key: "tryAmount", label: "Final TRY amount", type: "number" },
    ],
    hasFile: true,
    fileLabel: "Conversion screenshot",
  },
  {
    section: "Brainrocket",
    index: 4,
    reportTarget: 1,
    title: "SMM (Serbest Meslek Makbuzu)",
    icon: "receipt",
    fields: [
      { key: "euro", label: "EURO", type: "number" },
      { key: "alisKur", label: "Purchase rate (alış kur)", type: "number" },
      { key: "alisKurDate", label: "Purchase rate date (alış kur tarihi)", type: "date" },
      { key: "tlKarsiligi", label: "TL equivalent (TL karşılığı)", type: "number" },
      { key: "smmNo", label: "SMM receipt no (SMM makbuz no)", type: "text" },
    ],
    hasFile: true,
    fileLabel: "SMM receipt (SMM makbuz)",
  },
  {
    section: "Brainrocket",
    index: 5,
    title: "Send to bank",
    icon: "bank",
    fields: [
      { key: "bankAmount", label: "Amount sent", type: "number" },
      { key: "bankSentDate", label: "Date sent", type: "date" },
    ],
    hasFile: true,
    fileLabel: "Bank receipt (dekont)",
  },
  // Deparsoft is paid in TL directly — no crypto/conversion steps. New,
  // unused indexes (6–8) keep Brainrocket's saved months untouched.
  {
    section: "Deparsoft",
    index: 6,
    reportTarget: 2,
    title: "Internal invoice (iç fatura)",
    icon: "receipt",
    fields: [],
    hasFile: true,
    fileLabel: "Deparsoft internal invoice",
  },
  {
    section: "Deparsoft",
    index: 7,
    reportTarget: 2,
    title: "SMM (Serbest Meslek Makbuzu)",
    icon: "receipt",
    fields: [],
    hasFile: true,
    fileLabel: "Deparsoft SMM receipt (SMM makbuz)",
  },
  {
    section: "Deparsoft",
    index: 8,
    title: "Payment received (dekont)",
    icon: "bank",
    // Deparsoft pays in EUR; the TL equivalent is EUR × rate, calculated.
    fields: [
      { key: "deparsoftEuro", label: "Amount received (EUR)", type: "number" },
      { key: "deparsoftRate", label: "Rate (kur)", type: "number" },
      { key: "deparsoftTl", label: "TL equivalent (calculated)", type: "number", noDefault: true, computed: (f) => deparsoftTl(f) },
    ],
    hasFile: true,
    fileLabel: "Deparsoft bank receipt (dekont)",
  },
];

// Default credit cards seeded into the grouped "Credit cards" item each
// month — stable ids so edits upsert into the same entry instead of
// duplicating. Users can still add further cards beyond these three.
export const DEFAULT_CREDIT_CARDS: { id: string; label: string }[] = [
  { id: "card-denizbank", label: "Denizbank" },
  { id: "card-yapikredi", label: "Yapı Kredi" },
  { id: "card-enpara", label: "Enpara" },
  { id: "card-vakifbank", label: "Vakıfbank" },
];

// First month the home/office rent split (and its built-in amounts) applies.
const RENT_SPLIT_MONTH = "2026-11";

// Temporary/placeholder steps — to be refined later.
const PAYMENT_ITEMS: ChecklistItemDef[] = [
  {
    index: 1,
    title: "Credit cards (kredi kartları)",
    icon: "card",
    fields: [],
    // Statement PDFs — analysed to fill the cards below automatically.
    hasFile: true,
    fileLabel: "Kredi kartı ekstresi",
    repeatableKey: "creditCards",
    addEntryLabel: "Add card",
  },
  {
    index: 2,
    title: "Bağkur",
    excludableFromTotal: true,
    // Paid by credit card — already counted in that card's statement.
    excludeFromTotalByDefault: true,
    icon: "shield",
    fields: [
      { key: "bagkurAmount", label: "Amount", type: "number" },
      { key: "bagkurDueDate", label: "Due date", type: "date" },
    ],
    hasFile: true,
    fileLabel: "Receipt",
  },
  {
    index: 3,
    title: "Financial advisor (mali müşavir)",
    excludableFromTotal: true,
    icon: "briefcase",
    fields: [
      { key: "maliMusavirAmount", label: "Amount", type: "number" },
      { key: "maliMusavirDueDate", label: "Due date", type: "date" },
    ],
    hasFile: true,
    fileLabel: "Receipt",
  },
  // Home rent keeps the original "kira*" keys and index 4 so months saved
  // before the home/office split stay attached to it. Office rent got a new,
  // unused index (8) rather than renumbering — `index` is a persisted id
  // (done flags, file attachments), not a display position.
  {
    index: 4,
    title: "Rent — home (ev kirası)",
    excludableFromTotal: true,
    icon: "home",
    fields: [
      { key: "kiraAmount", label: "Amount", type: "number", builtinDefault: { value: 38000, since: RENT_SPLIT_MONTH } },
      { key: "kiraDueDate", label: "Due date", type: "date", builtinDefault: { value: 15, since: RENT_SPLIT_MONTH } },
    ],
    hasFile: true,
    fileLabel: "Receipt",
  },
  {
    index: 8,
    title: "Rent — office (ofis kirası)",
    excludableFromTotal: true,
    icon: "office",
    fields: [
      { key: "ofisKiraAmount", label: "Amount", type: "number", builtinDefault: { value: 12000, since: RENT_SPLIT_MONTH } },
      { key: "ofisKiraDueDate", label: "Due date", type: "date", builtinDefault: { value: 25, since: RENT_SPLIT_MONTH } },
    ],
    hasFile: true,
    fileLabel: "Receipt",
  },
  {
    index: 5,
    title: "Money sent to wife",
    excludableFromTotal: true,
    icon: "heart",
    fields: [
      { key: "wifeAmount", label: "Amount", type: "number" },
      { key: "wifeTransferDate", label: "Transfer date", type: "date" },
    ],
    hasFile: true,
    fileLabel: "Receipt",
  },
  // index 6 (Seferihisar dues) was removed — don't reuse it, old months'
  // state.json may still carry a done flag / files under that index.
  {
    index: 7,
    title: "Custom expenses",
    icon: "plus-circle",
    fields: [],
    hasFile: false,
    repeatableKey: "customExpenses",
    addEntryLabel: "Add expense",
  },
];

// Monthly document pack for the accountant: collect every document for the
// month, then send it all together on the 1st of the following month.
const REPORT_ITEMS: ChecklistItemDef[] = [
  {
    index: 1,
    title: "Invoice — Bro",
    emailLabel: "Fatura — Bro",
    icon: "receipt",
    fields: [],
    hasFile: true,
    fileLabel: "Bro faturası",
  },
  {
    index: 2,
    title: "Invoice — Deparsoft",
    emailLabel: "Fatura — Deparsoft",
    icon: "receipt",
    fields: [],
    hasFile: true,
    fileLabel: "Deparsoft faturası",
  },
  {
    index: 3,
    title: "Bank account transactions — Fiba (şahıs)",
    emailLabel: "Banka hesap hareketleri — Fiba (şahıs)",
    icon: "bank",
    fields: [],
    hasFile: true,
    fileLabel: "Fiba şahıs hesap hareketleri",
  },
  {
    index: 4,
    title: "Office rent payment proof",
    emailLabel: "Ofis kirası ödeme dekontu",
    icon: "office",
    fields: [],
    hasFile: true,
    fileLabel: "Ofis kirası dekontu",
  },
  {
    index: 5,
    title: "Paid invoice — Electricity (elektrik)",
    emailLabel: "Ödenen fatura — Elektrik",
    icon: "bolt",
    fields: [],
    hasFile: true,
    fileLabel: "Elektrik faturası",
  },
  {
    index: 6,
    title: "Paid invoice — Water (su)",
    emailLabel: "Ödenen fatura — Su",
    icon: "droplet",
    fields: [],
    hasFile: true,
    fileLabel: "Su faturası",
  },
  {
    index: 7,
    title: "Paid invoice — Internet",
    emailLabel: "Ödenen fatura — İnternet",
    icon: "wifi",
    fields: [],
    hasFile: true,
    fileLabel: "İnternet faturası",
  },
  {
    index: 8,
    title: "Paid invoice — Mobile phone (cep telefonu)",
    emailLabel: "Ödenen fatura — Cep telefonu",
    icon: "phone",
    fields: [],
    hasFile: true,
    fileLabel: "Cep telefonu faturası",
  },
  {
    index: 9,
    title: "Send all to accountant (1st of next month)",
    icon: "send",
    // accountantEmail is the "To" of the Gmail draft — set it once in the
    // Defaults panel and every month picks it up.
    fields: [
      { key: "accountantEmail", label: "Accountant email", type: "text" },
      { key: "reportSentDate", label: "Date sent", type: "date", noDefault: true },
    ],
    hasFile: false,
  },
];

export const CHECKLISTS: Record<ChecklistKey, ChecklistDef> = {
  invoices: {
    key: "invoices",
    title: "Invoices",
    driveFolder: "Invoices",
    items: INVOICE_ITEMS,
  },
  payments: {
    key: "payments",
    title: "Payments",
    driveFolder: "Payments",
    items: PAYMENT_ITEMS,
  },
  report: {
    key: "report",
    title: "Report",
    driveFolder: "Report",
    items: REPORT_ITEMS,
  },
};

export const CHECKLIST_KEYS: ChecklistKey[] = ["invoices", "payments", "report"];

export function isChecklistKey(value: unknown): value is ChecklistKey {
  return typeof value === "string" && (CHECKLIST_KEYS as string[]).includes(value);
}

// Backward-compatible export — invoices was the only checklist before.
export const CHECKLIST_ITEMS = INVOICE_ITEMS;

const customExpenseSchema = z.object({
  id: z.string(),
  label: z.string(),
  amount: z.union([z.string(), z.number()]).optional(),
  dueDate: z.string().optional(),
  done: z.boolean().default(false),
  // Paid by credit card — already inside that card's amount.
  excludeFromTotal: z.boolean().optional(),
});

const monthStateSchema = z.object({
  items: z.record(z.string(), z.boolean()).default({}),
  fields: z.record(z.string(), z.union([z.string(), z.number()])).default({}),
  files: z
    .array(
      z.object({
        itemIndex: z.number(),
        driveFileId: z.string(),
        name: z.string(),
        webViewLink: z.string(),
        // Set when this entry reuses another checklist's upload (e.g. an
        // Invoices SMM linked into Report) instead of a separate copy.
        linkedFrom: z.object({ checklist: z.string(), itemIndex: z.number() }).optional(),
      }),
    )
    .default([]),
  // Per-month override of "leave this item out of the outgoing total",
  // keyed by item index; falls back to the item's built-in default.
  excludeFromTotal: z.record(z.string(), z.boolean()).default({}),
  customExpenses: z.array(customExpenseSchema).default([]),
  creditCards: z.array(customExpenseSchema).default([]),
  summary: z.object({ fileId: z.string(), webViewLink: z.string() }).optional(),
  // Payments: result of the last credit-card statement analysis. The full
  // breakdown lives in Drive (data file); only the summary is kept here.
  statement: z
    .object({
      analyzedAt: z.string(),
      netKurus: z.number(),
      warningCount: z.number(),
      csv: z.object({ id: z.string(), webViewLink: z.string() }),
      dataFileId: z.string(),
    })
    .optional(),
  // Keys set by the automated Gmail-attachment trigger, not typed by hand —
  // field keys as-is (e.g. "maliMusavirAmount"), repeatable entries as
  // "<repeatableKey>:<id>" (e.g. "creditCards:card-denizbank"). Cleared for a
  // key the moment the user edits it manually, so the badge never lies.
  autoFilled: z.array(z.string()).default([]),
});

export const checklistStateSchema = z.object({
  months: z.record(z.string(), monthStateSchema).default({}),
});

export type MonthState = z.infer<typeof monthStateSchema>;
export type ChecklistState = z.infer<typeof checklistStateSchema>;
export type CustomExpense = z.infer<typeof customExpenseSchema>;

export const EMPTY_STATE: ChecklistState = { months: {} };

export function emptyMonthState(): MonthState {
  return { items: {}, fields: {}, files: [], excludeFromTotal: {}, customExpenses: [], creditCards: [], autoFilled: [] };
}

export function currentMonthKey(now = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  return `${year}-${month}`;
}

export function parseChecklistState(raw: unknown): ChecklistState {
  const result = checklistStateSchema.safeParse(raw);
  return result.success ? result.data : EMPTY_STATE;
}

// Configured per-checklist default values, applied to blank fields in any
// month that doesn't have its own value yet — for recurring amounts/due
// dates (rent, bağkur, card due dates, ...) that rarely change month to
// month. Editing a field for a specific month always overrides the default.
const checklistDefaultsSchema = z.object({
  fields: z.record(z.string(), z.union([z.string(), z.number()])).default({}),
  creditCards: z
    .record(
      z.string(),
      z.object({
        amount: z.union([z.string(), z.number()]).optional(),
        dueDate: z.string().optional(),
      }),
    )
    .default({}),
});

export type ChecklistDefaults = z.infer<typeof checklistDefaultsSchema>;

export const EMPTY_DEFAULTS: ChecklistDefaults = { fields: {}, creditCards: {} };

export function parseChecklistDefaults(raw: unknown): ChecklistDefaults {
  const result = checklistDefaultsSchema.safeParse(raw);
  return result.success ? result.data : EMPTY_DEFAULTS;
}

// Date-type defaults store only the day of month (e.g. "15") — the month
// and year always come from whichever month is currently being viewed, so
// the same configured due date applies going forward without baking in a
// specific month/year.
export function resolveDateDefault(
  monthKey: string,
  raw: string | number | undefined,
): string | undefined {
  if (raw === undefined || raw === "") return undefined;
  return `${monthKey}-${String(raw).padStart(2, "0")}`;
}

export function resolveFieldDefault(
  type: "text" | "number" | "date",
  monthKey: string,
  raw: string | number | undefined,
): string | number | undefined {
  if (type === "date") return resolveDateDefault(monthKey, raw);
  return raw === "" ? undefined : raw;
}

export const checklistDefaultsInputSchema = checklistDefaultsSchema;

// The single place a field's default is resolved, for the UI, totals,
// printed summary and email alike: the user's configured default wins;
// otherwise the field's built-in default, but only from the month it was
// introduced. A blank configured value counts as "not configured" — so
// clearing a field in the Defaults panel brings the built-in back, exactly
// as its placeholder says (enter 0 to really have no amount). Built-ins
// are never written to defaults.json, so changing one in code takes effect.
export function fieldDefault(
  field: ChecklistFieldDef,
  monthKey: string,
  defaults: ChecklistDefaults,
): string | number | undefined {
  if (field.noDefault) return undefined;
  const configured = Object.hasOwn(defaults.fields, field.key) ? defaults.fields[field.key] : undefined;
  if (configured !== undefined && configured !== "") return resolveFieldDefault(field.type, monthKey, configured);
  const builtin = field.builtinDefault;
  if (builtin && monthKey >= builtin.since) return resolveFieldDefault(field.type, monthKey, builtin.value);
  return undefined;
}

function toNumber(v: string | number | undefined): number | undefined {
  if (v === undefined || v === "") return undefined;
  const n = Number(v);
  return Number.isNaN(n) ? undefined : n;
}

// Deparsoft's received EUR × rate, rounded to kuruş. Falls back to a TL
// amount typed directly before EUR + rate were tracked.
export function deparsoftTl(fields: Record<string, string | number>): number | undefined {
  const euro = toNumber(fields.deparsoftEuro);
  const rate = toNumber(fields.deparsoftRate);
  if (euro !== undefined && rate !== undefined) return Math.round(euro * rate * 100) / 100;
  return toNumber(fields.deparsoftDekontAmount);
}

// What a field shows for a month: computed fields are always derived;
// others use the month's value, else their default.
export function fieldValue(
  field: ChecklistFieldDef,
  monthState: MonthState,
  monthKey: string,
  defaults: ChecklistDefaults,
): string | number | undefined {
  if (field.computed) return field.computed(monthState.fields);
  return monthState.fields[field.key] ?? fieldDefault(field, monthKey, defaults);
}

// Incoming money for a month, from the Invoices checklist — shown for
// reference beside Payments' outgoing total. Brainrocket: EUR via SMM, TL
// as sent to the bank. Deparsoft: EUR received × rate.
export function incomingFromInvoices(invoicesMonth: MonthState | undefined) {
  const fields = invoicesMonth?.fields ?? {};
  const brainrocketTry = toNumber(fields.bankAmount);
  const deparsoftTry = deparsoftTl(fields);
  return {
    euro: fields.euro,
    rate: fields.alisKur,
    brainrocketTry,
    deparsoftEuro: fields.deparsoftEuro,
    deparsoftRate: fields.deparsoftRate,
    deparsoftTry,
    totalTry: (brainrocketTry ?? 0) + (deparsoftTry ?? 0),
  };
}

export function isExcludedFromTotal(item: ChecklistItemDef, monthState: MonthState): boolean {
  if (!item.excludableFromTotal) return false;
  return monthState.excludeFromTotal[item.index] ?? item.excludeFromTotalByDefault ?? false;
}

// Sums every numeric field/entry across a checklist's items for one month —
// used to total up "outgoing" payments, including default-filled blanks
// (fieldDefault) so the total matches what the UI shows.
export function computeItemsTotal(
  items: ChecklistItemDef[],
  monthState: MonthState,
  defaults: ChecklistDefaults,
  monthKey: string,
): number {
  let total = 0;

  for (const item of items) {
    const excluded = isExcludedFromTotal(item, monthState);
    for (const field of item.fields) {
      if (excluded || field.type !== "number") continue;
      const raw = fieldValue(field, monthState, monthKey, defaults);
      const num = Number(raw);
      if (raw !== undefined && raw !== "" && !Number.isNaN(num)) total += num;
    }

    if (item.repeatableKey === "customExpenses") {
      for (const entry of monthState.customExpenses) {
        if (entry.excludeFromTotal) continue;
        const num = Number(entry.amount);
        if (entry.amount !== undefined && entry.amount !== "" && !Number.isNaN(num)) total += num;
      }
    } else if (item.repeatableKey === "creditCards") {
      const real = monthState.creditCards;
      for (const entry of real) {
        const num = Number(entry.amount);
        if (entry.amount !== undefined && entry.amount !== "" && !Number.isNaN(num)) total += num;
      }
      for (const card of DEFAULT_CREDIT_CARDS) {
        if (real.some((e) => e.id === card.id)) continue;
        const amountDefault = defaults.creditCards[card.id]?.amount;
        const num = Number(amountDefault);
        if (amountDefault !== undefined && amountDefault !== "" && !Number.isNaN(num)) total += num;
      }
    }
  }

  return total;
}
