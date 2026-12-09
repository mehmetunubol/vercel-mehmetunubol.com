import { DEFAULT_CREDIT_CARDS, type MonthState } from "@/lib/checklist";
import type { StatementAnalysis } from "@/lib/statements/analysis";
import { formatKurus } from "@/lib/statements/money";
import { BANKS } from "@/lib/statements/rules";

// Fills each bank's Payments card entry from its statement: amount = the
// statement balance (dönem borcu — what's actually paid), plus the due date.
// A value typed by hand is never overwritten; a previously auto-filled one
// is refreshed on re-analysis.
export function applyStatementAnalysis(
  prev: MonthState,
  analysis: StatementAnalysis,
  saved: { csv: { id: string; webViewLink: string }; dataFileId: string; analyzedAt: string },
): { month: MonthState; keptManual: string[] } {
  const keptManual: string[] = [];
  let creditCards = [...prev.creditCards];
  const autoFilled = new Set(prev.autoFilled);

  for (const bank of analysis.banks) {
    if (bank.balanceKurus === undefined) continue;
    const key = `creditCards:${bank.appCardId}`;
    const existing = creditCards.find((e) => e.id === bank.appCardId);
    const typedByHand = existing && existing.amount !== undefined && existing.amount !== "" && !autoFilled.has(key);
    if (typedByHand) {
      keptManual.push(BANKS.find((b) => b.key === bank.bank)?.name ?? bank.bank);
      continue;
    }
    const entry = {
      id: bank.appCardId,
      label: existing?.label || DEFAULT_CREDIT_CARDS.find((c) => c.id === bank.appCardId)?.label || bank.bank,
      amount: formatKurus(bank.balanceKurus),
      dueDate: bank.dueDate ?? existing?.dueDate ?? "",
      done: existing?.done ?? false,
      ...(existing?.excludeFromTotal !== undefined ? { excludeFromTotal: existing.excludeFromTotal } : {}),
    };
    creditCards = existing ? creditCards.map((e) => (e.id === entry.id ? entry : e)) : [...creditCards, entry];
    autoFilled.add(key);
  }

  return {
    month: {
      ...prev,
      creditCards,
      autoFilled: [...autoFilled],
      statement: {
        analyzedAt: saved.analyzedAt,
        netKurus: analysis.netKurus,
        warningCount: analysis.warnings.length,
        csv: saved.csv,
        dataFileId: saved.dataFileId,
      },
    },
    keptManual,
  };
}
