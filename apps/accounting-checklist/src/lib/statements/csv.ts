import { summarize, type StatementAnalysis, type Transaction } from "@/lib/statements/analysis";
import { parseKurus } from "@/lib/statements/money";
import { CATEGORIES, OTHER, type Category } from "@/lib/statements/rules";

// RFC 4180: quoted fields with "" escapes, commas/newlines inside quotes,
// CRLF or LF line ends, optional UTF-8 BOM.
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const s = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    if (quoted) {
      if (c === '"' && s[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && s[i + 1] === "\n") i++;
      row.push(field);
      if (row.some((f) => f !== "")) rows.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  row.push(field);
  if (row.some((f) => f !== "")) rows.push(row);
  return rows;
}

// Reads a kategori_kirilimi.csv by its header, so older files without
// tarih/taksit columns still load. Only rows for `month` (by donem, never
// by tarih — installments carry old dates) are returned.
export function transactionsFromCsv(text: string, month: string): { transactions: Transaction[]; warnings: string[] } {
  const [header, ...rows] = parseCsv(text);
  const warnings: string[] = [];
  if (!header) return { transactions: [], warnings: ["The CSV is empty."] };
  const col = (name: string) => header.findIndex((h) => h.trim().toLowerCase() === name);
  const at = { tarih: col("tarih"), donem: col("donem"), kart: col("kart"), kategori: col("kategori"), aciklama: col("aciklama"), tutar: col("tutar_tl"), taksit: col("taksit") };
  if (at.tutar < 0 || at.kart < 0 || at.kategori < 0) {
    return { transactions: [], warnings: ["The CSV is missing required columns (kart, kategori, tutar_tl)."] };
  }

  const transactions: Transaction[] = [];
  let otherPeriods = 0;
  let unreadable = 0;
  for (const r of rows) {
    const get = (i: number) => (i >= 0 ? (r[i] ?? "").trim() : "");
    const donem = get(at.donem) || month;
    if (donem !== month) {
      otherPeriods++;
      continue;
    }
    const tutarKurus = parseKurus(get(at.tutar));
    if (tutarKurus === null) {
      unreadable++;
      continue;
    }
    const rawCategory = get(at.kategori);
    const known = (CATEGORIES as readonly string[]).includes(rawCategory);
    transactions.push({
      tarih: get(at.tarih),
      donem,
      kart: get(at.kart),
      kategori: known ? (rawCategory as Category) : OTHER,
      aciklama: get(at.aciklama),
      tutarKurus,
      taksit: get(at.taksit),
      ...(known ? {} : { review: `unknown category "${rawCategory}"` }),
    });
  }
  if (otherPeriods > 0) warnings.push(`${otherPeriods} row(s) belong to another period and were left out.`);
  if (unreadable > 0) warnings.push(`${unreadable} row(s) had an unreadable amount and were left out.`);
  return { transactions, warnings };
}

// A month's breakdown from an imported CSV, in the same shape as a Gemini
// analysis — minus auto-fill data (banks), which a CSV doesn't carry.
export function analysisFromCsv(text: string, month: string): StatementAnalysis {
  const { transactions, warnings } = transactionsFromCsv(text, month);
  const { netKurus, byCard, categories } = summarize(transactions);
  return {
    donem: month,
    banks: [],
    cards: byCard.map((c) => ({ label: c.label, netKurus: c.netKurus, transactionsKurus: c.netKurus })),
    categories,
    transactions,
    netKurus,
    warnings,
  };
}
