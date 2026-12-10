import { z } from "zod";
import { formatKurus, parseKurus } from "@/lib/statements/money";
import {
  BANKS,
  CAFE,
  CARD_LABELS,
  CATEGORIES,
  OTHER,
  RESTAURANT,
  RESTAURANT_THRESHOLD_KURUS,
  bankOfCard,
  type BankKey,
  type Category,
} from "@/lib/statements/rules";

// What Gemini is asked to return. Amounts are strings so nothing passes
// through a float; they're parsed to kuruş here.
export const extractionSchema = z.object({
  statements: z.array(
    z.object({
      bank: z.enum(["vakifbank", "enpara", "yapikredi", "denizbank", "other"]),
      // Son ödeme tarihi, YYYY-MM-DD.
      dueDate: z.string(),
      // Dönem borcu — the amount to pay for this statement.
      statementBalance: z.string(),
      cards: z.array(z.object({ label: z.string(), netSpending: z.string() })),
    }),
  ),
  transactions: z.array(
    z.object({
      tarih: z.string(),
      kart: z.string(),
      kategori: z.string(),
      aciklama: z.string(),
      tutar_tl: z.string(),
      taksit: z.string(),
      // Merchant/person the rules don't clearly cover — the skill would ask.
      uncertain: z.boolean(),
    }),
  ),
});

export type Extraction = z.infer<typeof extractionSchema>;

export type Transaction = {
  tarih: string;
  donem: string;
  kart: string;
  kategori: Category;
  aciklama: string;
  tutarKurus: number;
  taksit: string;
  review?: string;
};

export type StatementAnalysis = {
  donem: string;
  banks: { bank: BankKey; appCardId: string; dueDate?: string; balanceKurus?: number; netKurus: number }[];
  cards: { label: string; netKurus: number; transactionsKurus: number }[];
  categories: { kategori: Category; kurus: number; pct: number }[];
  transactions: Transaction[];
  netKurus: number;
  warnings: string[];
};

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export function buildAnalysis(raw: Extraction, donem: string): StatementAnalysis {
  const warnings: string[] = [];
  const transactions: Transaction[] = [];

  for (const t of raw.transactions) {
    const tutarKurus = parseKurus(t.tutar_tl);
    if (tutarKurus === null) {
      warnings.push(`Skipped a line with an unreadable amount: ${t.aciklama} "${t.tutar_tl}".`);
      continue;
    }
    const reviews: string[] = [];
    let kategori = (CATEGORIES as readonly string[]).includes(t.kategori) ? (t.kategori as Category) : OTHER;
    if (kategori !== t.kategori) reviews.push(`unknown category "${t.kategori}"`);
    // Restaurant vs café is decided by the single-transaction amount, not
    // the merchant — enforce it rather than trust the model.
    if (kategori === RESTAURANT && Math.abs(tutarKurus) < RESTAURANT_THRESHOLD_KURUS && tutarKurus > 0) kategori = CAFE;
    else if (kategori === CAFE && tutarKurus >= RESTAURANT_THRESHOLD_KURUS) kategori = RESTAURANT;
    if (t.uncertain) reviews.push("merchant not covered by the rules");
    if (!CARD_LABELS.includes(t.kart)) reviews.push(`unknown card "${t.kart}"`);
    if (!DATE.test(t.tarih)) reviews.push(`date "${t.tarih}" isn't YYYY-MM-DD`);

    transactions.push({
      tarih: t.tarih,
      donem,
      kart: t.kart,
      kategori,
      aciklama: t.aciklama.trim(),
      tutarKurus,
      taksit: t.taksit.trim(),
      ...(reviews.length > 0 ? { review: reviews.join("; ") } : {}),
    });
  }

  // Reconcile every card: its transactions must add up to the net spending
  // the statement shows, to the kuruş (skill rule 1, "Sağlama").
  const cards: StatementAnalysis["cards"] = [];
  for (const s of raw.statements) {
    for (const c of s.cards) {
      const netKurus = parseKurus(c.netSpending);
      const transactionsKurus = transactions.filter((t) => t.kart === c.label).reduce((sum, t) => sum + t.tutarKurus, 0);
      if (netKurus === null) {
        warnings.push(`${c.label}: unreadable net spending "${c.netSpending}".`);
        continue;
      }
      if (netKurus !== transactionsKurus) {
        warnings.push(
          `${c.label}: transactions add up to ${formatKurus(transactionsKurus)} TL but the statement says ${formatKurus(netKurus)} TL — check before relying on the breakdown.`,
        );
      }
      cards.push({ label: c.label, netKurus, transactionsKurus });
    }
  }

  const banks: StatementAnalysis["banks"] = [];
  for (const s of raw.statements) {
    const bank = BANKS.find((b) => b.key === s.bank);
    if (!bank) {
      warnings.push(`A statement from an unrecognised bank was skipped for auto-fill (${s.cards.map((c) => c.label).join(", ") || "no cards"}).`);
      continue;
    }
    const balanceKurus = parseKurus(s.statementBalance) ?? undefined;
    if (balanceKurus === undefined) warnings.push(`${bank.name}: couldn't read the statement balance (dönem borcu).`);
    const dueDate = DATE.test(s.dueDate) ? s.dueDate : undefined;
    if (!dueDate) warnings.push(`${bank.name}: couldn't read the due date.`);
    const netKurus = transactions.filter((t) => bankOfCard(t.kart) === bank.key).reduce((sum, t) => sum + t.tutarKurus, 0);
    banks.push({ bank: bank.key, appCardId: bank.appCardId, dueDate, balanceKurus, netKurus });
  }

  const { netKurus, categories } = summarize(transactions);

  const reviewCount = transactions.filter((t) => t.review).length;
  if (reviewCount > 0) warnings.push(`${reviewCount} transaction(s) need a quick check (marked in the list).`);

  return { donem, banks, cards, categories, transactions, netKurus, warnings };
}

// Totals shared by both sources (Gemini analysis and imported CSVs), so
// they always add up the same way.
export function summarize(transactions: Transaction[]): {
  netKurus: number;
  byCard: { label: string; netKurus: number }[];
  categories: StatementAnalysis["categories"];
} {
  const netKurus = transactions.reduce((sum, t) => sum + t.tutarKurus, 0);
  const byCategory = new Map<Category, number>();
  const byCard = new Map<string, number>();
  for (const t of transactions) {
    byCategory.set(t.kategori, (byCategory.get(t.kategori) ?? 0) + t.tutarKurus);
    byCard.set(t.kart, (byCard.get(t.kart) ?? 0) + t.tutarKurus);
  }
  return {
    netKurus,
    byCard: [...byCard.entries()].map(([label, kurus]) => ({ label, netKurus: kurus })).sort((a, b) => b.netKurus - a.netKurus),
    categories: [...byCategory.entries()]
      .map(([kategori, kurus]) => ({ kategori, kurus, pct: netKurus === 0 ? 0 : Math.round((kurus / netKurus) * 1000) / 10 }))
      .sort((a, b) => b.kurus - a.kurus),
  };
}

// Same contract as the skill's YYYY-MM_kategori_kirilimi.csv.
export const CSV_HEADER = "tarih,donem,kart,kategori,aciklama,tutar_tl,taksit";

function csvField(value: string): string {
  return /[",\n\r]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

export function toCsv(transactions: Transaction[]): string {
  const rows = transactions.map((t) =>
    [t.tarih, t.donem, t.kart, t.kategori, t.aciklama, formatKurus(t.tutarKurus), t.taksit].map(csvField).join(","),
  );
  return `${[CSV_HEADER, ...rows].join("\n")}\n`;
}
