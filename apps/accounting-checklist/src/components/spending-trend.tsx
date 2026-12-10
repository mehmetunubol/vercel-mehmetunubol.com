"use client";

import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@repo/ui";
import type { HistoryMonth } from "@/lib/statements/history";
import { formatKurusTr } from "@/lib/statements/money";
import { CATEGORIES } from "@/lib/statements/rules";
import { turkishMonthLabel } from "@/lib/report-email";

export type TrendState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; skillFolderFound: boolean; months: HistoryMonth[] };

const tl = (kurus: number) => `₺${formatKurusTr(kurus)}`;

export function SpendingTrend({
  trend,
  selectedMonth,
  onSelectMonth,
}: {
  trend: TrendState;
  selectedMonth: string;
  onSelectMonth: (month: string) => void;
}) {
  const [category, setCategory] = useState("");

  return (
    <Card>
      <CardHeader className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <CardTitle className="text-base">Spending trend</CardTitle>
          {trend.status === "ready" && trend.months.length > 0 ? (
            <select
              aria-label="Trend category"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="min-w-0 max-w-full rounded-md border border-border bg-transparent px-2 py-1.5 text-xs focus:border-accent focus:outline-none"
            >
              <option value="">All spending</option>
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          ) : null}
        </div>
        <p className="text-sm text-muted">
          Net card spending per month — from your monthly reports and the statements analysed here. Tap a month to open it.
        </p>
      </CardHeader>
      <CardContent>
        {trend.status === "loading" ? <p className="text-sm text-muted">Loading history…</p> : null}
        {trend.status === "error" ? (
          <p role="alert" className="text-sm text-amber-700 dark:text-amber-300">
            {trend.message}
          </p>
        ) : null}
        {trend.status === "ready" ? <TrendBars trend={trend} category={category} selectedMonth={selectedMonth} onSelectMonth={onSelectMonth} /> : null}
      </CardContent>
    </Card>
  );
}

function TrendBars({
  trend,
  category,
  selectedMonth,
  onSelectMonth,
}: {
  trend: Extract<TrendState, { status: "ready" }>;
  category: string;
  selectedMonth: string;
  onSelectMonth: (month: string) => void;
}) {
  if (trend.months.length === 0) {
    return (
      <p className="text-sm text-muted">
        {trend.skillFolderFound
          ? "No monthly reports with a kategori_kirilimi.csv yet."
          : "No history yet — the montly-credit-card-report folder wasn't found in your Drive, and no month has been analysed here."}
      </p>
    );
  }

  const recent = trend.months.slice(-12);
  const value = (m: HistoryMonth) => (category ? (m.categories.find((c) => c.kategori === category)?.kurus ?? 0) : m.netKurus);
  const max = Math.max(1, ...recent.map(value));

  return (
    <ol className="space-y-2.5">
      {recent.map((m, i) => {
        const v = value(m);
        const prev = i > 0 ? value(recent[i - 1]!) : undefined;
        const change = prev !== undefined && prev !== 0 ? Math.round(((v - prev) / Math.abs(prev)) * 1000) / 10 : undefined;
        const selected = m.month === selectedMonth;
        return (
          <li key={m.month}>
            <button
              type="button"
              onClick={() => onSelectMonth(m.month)}
              aria-current={selected ? "true" : undefined}
              className={`w-full cursor-pointer space-y-1 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-neutral-500/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 ${
                selected ? "bg-accent/5 ring-1 ring-accent/30" : ""
              }`}
            >
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <span className="min-w-0 font-medium">
                  {turkishMonthLabel(m.month)}
                  {m.source === "skill" ? <span className="ml-1.5 text-[0.65rem] font-normal text-muted">report</span> : null}
                </span>
                <span className="shrink-0 tabular-nums">
                  {tl(v)}
                  {change !== undefined ? (
                    <span className={`ml-1.5 text-xs ${change > 0 ? "text-red-600 dark:text-red-400" : "text-accent"}`}>
                      {change > 0 ? "▲" : change < 0 ? "▼" : "•"} {Math.abs(change).toLocaleString("tr-TR")}%
                    </span>
                  ) : null}
                </span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-neutral-500/10">
                <div
                  className={`h-full rounded-full ${selected ? "bg-accent" : "bg-accent/60"}`}
                  style={{ width: `${Math.max(0, (v / max) * 100)}%` }}
                />
              </div>
            </button>
          </li>
        );
      })}
    </ol>
  );
}
