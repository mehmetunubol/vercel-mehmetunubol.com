"use client";

import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@repo/ui";
import type { MonthState } from "@/lib/checklist";
import type { StatementAnalysis } from "@/lib/statements/analysis";
import { formatKurusTr } from "@/lib/statements/money";
import { CATEGORIES } from "@/lib/statements/rules";
import type { FileLink } from "@/lib/statements/history";

// A month the aylik-ekstre-analizi skill reported on, shown when it hasn't
// been analysed in the app.
export type ImportedMonth = {
  analysis: StatementAnalysis;
  csv: FileLink;
  summaryPdf?: FileLink;
  rawStatements: FileLink[];
};

const linkClass = "text-accent underline decoration-accent/30 underline-offset-2 hover:decoration-accent";

const tl = (kurus: number) => `₺${formatKurusTr(kurus)}`;

const select =
  "min-w-0 rounded-md border border-border bg-transparent px-2 py-1.5 text-xs focus:border-accent focus:outline-none";

export function StatementPanel({
  statement,
  statementCount,
  details: analysedDetails,
  imported,
  analyzing,
  error,
  onAnalyze,
}: {
  statement: MonthState["statement"];
  statementCount: number;
  details: StatementAnalysis | null;
  imported?: ImportedMonth | null;
  analyzing: boolean;
  error: string | null;
  onAnalyze: () => void;
}) {
  const [card, setCard] = useState("");
  const [category, setCategory] = useState("");
  const [onlyInstallments, setOnlyInstallments] = useState(false);
  const [onlyReview, setOnlyReview] = useState(false);
  // This app's own analysis wins; otherwise show the imported report.
  const view = statement
    ? { netKurus: statement.netKurus, csvLink: statement.csv.webViewLink, details: analysedDetails, imported: null }
    : imported
      ? { netKurus: imported.analysis.netKurus, csvLink: imported.csv.webViewLink, details: imported.analysis, imported }
      : null;
  const details = view?.details ?? null;

  // React Compiler memoizes this; no manual useMemo needed.
  const transactions = (details?.transactions ?? []).filter(
    (t) =>
      (!card || t.kart === card) &&
      (!category || t.kategori === category) &&
      (!onlyInstallments || t.taksit) &&
      (!onlyReview || t.review),
  );
  const filteredTotal = transactions.reduce((sum, t) => sum + t.tutarKurus, 0);
  const cardLabels = [...new Set((details?.transactions ?? []).map((t) => t.kart))];

  return (
    <Card>
      <CardHeader className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <CardTitle className="text-base">Credit card statements</CardTitle>
          <button
            type="button"
            onClick={onAnalyze}
            disabled={analyzing || statementCount === 0}
            className="inline-flex cursor-pointer items-center gap-2 rounded-md bg-accent px-3 py-1.5 text-sm font-medium text-accent-foreground transition-opacity hover:opacity-90 disabled:pointer-events-none disabled:opacity-50"
          >
            {analyzing ? "Analysing…" : statement ? "Analyse again" : "Analyse statements"}
          </button>
        </div>
        <p className="text-sm text-muted">
          {statementCount === 0
            ? "Upload each bank's statement PDF under Credit cards above, then analyse them to fill the cards and get this month's breakdown."
            : `${statementCount} statement file(s) uploaded. Analysis fills each bank's card with its statement balance and due date (values you typed are kept).`}
        </p>
        {error ? (
          <p role="alert" className="text-sm text-red-600 dark:text-red-400">
            {error}
          </p>
        ) : null}
      </CardHeader>

      {view ? (
        <CardContent className="space-y-5">
          {view.imported ? (
            <p className="rounded-md bg-neutral-500/10 px-3 py-2 text-xs text-muted">
              Imported from your monthly report (montly-credit-card-report). Analyse statements here to auto-fill the cards.
            </p>
          ) : null}
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <div className="text-xs font-medium text-muted">Net spending this period</div>
              <div className="text-xl font-semibold tabular-nums">{tl(view.netKurus)}</div>
            </div>
            <div className="flex flex-wrap gap-x-3 gap-y-1 text-sm">
              {view.imported?.summaryPdf ? (
                <a href={view.imported.summaryPdf.webViewLink} target="_blank" rel="noreferrer" className={linkClass}>
                  Summary PDF
                </a>
              ) : null}
              <a href={view.csvLink} target="_blank" rel="noreferrer" className={linkClass}>
                CSV (kategori kırılımı)
              </a>
            </div>
          </div>
          {view.imported && view.imported.rawStatements.length > 0 ? (
            <div className="space-y-1">
              <div className="text-xs font-medium text-muted">Statements (ham ekstreler)</div>
              <ul className="flex flex-wrap gap-x-3 gap-y-1 text-sm">
                {view.imported.rawStatements.map((f) => (
                  <li key={f.webViewLink}>
                    <a href={f.webViewLink} target="_blank" rel="noreferrer" className={linkClass}>
                      {f.name}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {!details ? (
            <p className="text-sm text-muted">Loading breakdown…</p>
          ) : (
            <>
              {details.warnings.length > 0 ? (
                <ul role="alert" className="space-y-1 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-amber-700 dark:text-amber-300">
                  {details.warnings.map((w) => (
                    <li key={w}>{w}</li>
                  ))}
                </ul>
              ) : null}

              <section className="space-y-2">
                <h3 className="text-sm font-semibold">By card</h3>
                <ul className="divide-y divide-border rounded-md border border-border text-sm">
                  {details.cards.map((c) => (
                    <li key={c.label} className="flex items-center justify-between gap-3 px-3 py-2">
                      <span className="min-w-0">{c.label}</span>
                      <span className="shrink-0 tabular-nums">{tl(c.netKurus)}</span>
                    </li>
                  ))}
                </ul>
              </section>

              <section className="space-y-2">
                <h3 className="text-sm font-semibold">By category</h3>
                <ul className="space-y-2 text-sm">
                  {details.categories.map((c) => (
                    <li key={c.kategori} className="space-y-1">
                      <div className="flex items-baseline justify-between gap-3">
                        <span className="min-w-0">{c.kategori}</span>
                        <span className="shrink-0 tabular-nums">
                          {tl(c.kurus)} <span className="text-muted">· {c.pct.toLocaleString("tr-TR")}%</span>
                        </span>
                      </div>
                      <div className="h-1.5 overflow-hidden rounded-full bg-neutral-500/10">
                        <div className="h-full rounded-full bg-accent/70" style={{ width: `${Math.max(0, Math.min(100, c.pct))}%` }} />
                      </div>
                    </li>
                  ))}
                </ul>
              </section>

              <section className="space-y-2">
                <h3 className="text-sm font-semibold">Transactions</h3>
                <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
                  <select aria-label="Card" value={card} onChange={(e) => setCard(e.target.value)} className={select}>
                    <option value="">All cards</option>
                    {cardLabels.map((l) => (
                      <option key={l} value={l}>
                        {l}
                      </option>
                    ))}
                  </select>
                  <select aria-label="Category" value={category} onChange={(e) => setCategory(e.target.value)} className={select}>
                    <option value="">All categories</option>
                    {CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                  <label className="flex items-center gap-1.5 text-xs">
                    <input type="checkbox" checked={onlyInstallments} onChange={(e) => setOnlyInstallments(e.target.checked)} />
                    Installments only
                  </label>
                  <label className="flex items-center gap-1.5 text-xs">
                    <input type="checkbox" checked={onlyReview} onChange={(e) => setOnlyReview(e.target.checked)} />
                    Needs a check
                  </label>
                </div>
                <div className="text-xs text-muted tabular-nums">
                  {transactions.length} transaction(s) · {tl(filteredTotal)}
                </div>
                <ul className="divide-y divide-border rounded-md border border-border text-sm">
                  {transactions.map((t, i) => (
                    <li key={`${t.kart}-${t.tarih}-${t.aciklama}-${i}`} className="space-y-0.5 px-3 py-2">
                      <div className="flex items-baseline justify-between gap-3">
                        <span className="min-w-0 font-medium">{t.aciklama}</span>
                        <span className={`shrink-0 tabular-nums ${t.tutarKurus < 0 ? "text-accent" : ""}`}>{tl(t.tutarKurus)}</span>
                      </div>
                      <div className="text-xs text-muted">
                        {/* Older report CSVs have no date column — skip empty parts. */}
                        {[t.tarih, t.kart, t.kategori, t.taksit ? `taksit ${t.taksit}` : ""].filter(Boolean).join(" · ")}
                      </div>
                      {t.review ? <div className="text-xs text-amber-700 dark:text-amber-300">Check: {t.review}</div> : null}
                    </li>
                  ))}
                </ul>
              </section>
            </>
          )}
        </CardContent>
      ) : null}
    </Card>
  );
}
