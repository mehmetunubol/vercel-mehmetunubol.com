import { beforeEach, describe, expect, it, vi } from "vitest";
import { analysisFromCsv, parseCsv, transactionsFromCsv } from "@/lib/statements/csv";
import { mergeSources, type MonthSource } from "@/lib/statements/history";

const VB = "VakıfBank World – Asıl Kart (4799)";
const EN = "Enpara.com – Sanal Kart (3054)";

describe("parseCsv", () => {
  it("handles quotes, escaped quotes, commas, CRLF and a BOM", () => {
    expect(parseCsv('﻿a,b\r\n"x, y","say ""hi"""\r\n\r\nz,\n')).toEqual([
      ["a", "b"],
      ["x, y", 'say "hi"'],
      ["z", ""],
    ]);
  });
});

describe("reading a kategori_kirilimi.csv", () => {
  const oldSchema = [
    "donem,kart,kategori,aciklama,tutar_tl",
    `2026-11,${VB},"Motosiklet, Akaryakıt & Ulaşım",FATURAMATİK ELEKTRON,40000.00`,
    `2026-11,${VB},E-Ticaret & Giyim,TRENDYOL,1350.45`,
    `2026-11,${VB},E-Ticaret & Giyim,TRENDYOL iade,-243.00`,
    `2026-11,${EN},Günlük Kahve & Kafe (< 1.000 TL),KONTRBUS,185.50`,
  ].join("\n");

  it("reads the older schema without tarih/taksit by header", () => {
    const a = analysisFromCsv(oldSchema, "2026-11");
    expect(a.netKurus).toBe(4129295);
    expect(a.transactions[0]).toMatchObject({ tarih: "", taksit: "", kategori: "Motosiklet, Akaryakıt & Ulaşım" });
    expect(a.cards).toEqual([
      { label: VB, netKurus: 4110745, transactionsKurus: 4110745 },
      { label: EN, netKurus: 18550, transactionsKurus: 18550 },
    ]);
    expect(a.categories.map((c) => c.kategori)).toEqual([
      "Motosiklet, Akaryakıt & Ulaşım",
      "E-Ticaret & Giyim",
      "Günlük Kahve & Kafe (< 1.000 TL)",
    ]);
    expect(a.banks).toEqual([]); // a CSV never auto-fills Payments
  });

  it("reads the new schema, in any column order", () => {
    const csv = ["taksit,tutar_tl,aciklama,kategori,kart,donem,tarih", `2/10,4500.00,FATURAMATİK ELEKTRON,"Motosiklet, Akaryakıt & Ulaşım",${VB},2026-11,2026-09-14`].join("\n");
    expect(transactionsFromCsv(csv, "2026-11").transactions[0]).toMatchObject({ tarih: "2026-09-14", taksit: "2/10", tutarKurus: 450000 });
  });

  it("groups by donem, not by tarih (installments carry old dates)", () => {
    const csv = [
      "tarih,donem,kart,kategori,aciklama,tutar_tl,taksit",
      `2026-08-01,2026-11,${VB},E-Ticaret & Giyim,OLD DATE TAKSIT,100.00,3/6`,
      `2026-10-30,2026-10,${VB},E-Ticaret & Giyim,OTHER PERIOD,999.00,`,
    ].join("\n");
    const { transactions, warnings } = transactionsFromCsv(csv, "2026-11");
    expect(transactions.map((t) => t.aciklama)).toEqual(["OLD DATE TAKSIT"]);
    expect(warnings[0]).toMatch(/1 row\(s\) belong to another period/);
  });

  it("keeps unknown categories visible for a check, and reports bad amounts", () => {
    const csv = ["donem,kart,kategori,aciklama,tutar_tl", `2026-11,${VB},Yeni Kategori,X,10.00`, `2026-11,${VB},E-Ticaret & Giyim,Y,abc`].join("\n");
    const { transactions, warnings } = transactionsFromCsv(csv, "2026-11");
    expect(transactions[0]).toMatchObject({ kategori: "Ticari / Özel & Diğer", review: 'unknown category "Yeni Kategori"' });
    expect(warnings.join(" ")).toMatch(/1 row\(s\) had an unreadable amount/);
  });

  it("refuses a CSV without the required columns", () => {
    expect(transactionsFromCsv("a,b\n1,2", "2026-11").warnings[0]).toMatch(/missing required columns/);
  });
});

describe("mergeSources", () => {
  const entry = (name: string) => ({ id: name, name, mimeType: "text/csv", modifiedTime: "t", webViewLink: `https://drive/${name}` });
  const skill = (month: string): MonthSource => ({
    month,
    source: "skill",
    csv: entry(`${month}-skill.csv`),
    summaryPdf: { name: "ozet.pdf", webViewLink: "https://drive/ozet" },
    rawStatements: [{ name: "raw.pdf", webViewLink: "https://drive/raw" }],
  });
  const app = (month: string): MonthSource => ({ month, source: "app", csv: entry(`${month}-app.csv`), rawStatements: [] });

  it("orders months and prefers the app's analysis, keeping the report's PDFs", () => {
    const merged = mergeSources([skill("2026-11"), skill("2026-09")], [app("2026-11"), app("2026-12")]);
    expect(merged.map((m) => [m.month, m.source])).toEqual([
      ["2026-09", "skill"],
      ["2026-11", "app"],
      ["2026-12", "app"],
    ]);
    expect(merged[1]).toMatchObject({ csv: { name: "2026-11-app.csv" }, summaryPdf: { name: "ozet.pdf" }, rawStatements: [{ name: "raw.pdf" }] });
  });
});

// --- route ---
const hasScope = vi.fn();
const files: Record<string, { id: string; name: string; mimeType: string; modifiedTime: string; webViewLink: string }[]> = {
  "skill-root": [{ id: "m-2026-11", name: "2026-11", mimeType: "application/vnd.google-apps.folder", modifiedTime: "t", webViewLink: "" }],
  "m-2026-11": [
    { id: "csv-1", name: "2026-11_kategori_kirilimi.csv", mimeType: "text/csv", modifiedTime: "t1", webViewLink: "https://drive/csv" },
    { id: "pdf-1", name: "2026-11_ekstre_ozeti.pdf", mimeType: "application/pdf", modifiedTime: "t", webViewLink: "https://drive/ozet" },
    { id: "raw-dir", name: "Ham Ekstreler", mimeType: "application/vnd.google-apps.folder", modifiedTime: "t", webViewLink: "" },
  ],
  "raw-dir": [{ id: "raw-1", name: "2026-11_Enpara_ekstre.pdf", mimeType: "application/pdf", modifiedTime: "t", webViewLink: "https://drive/raw" }],
  payments: [],
};
const downloadText = vi.fn();

vi.mock("@/lib/auth", () => ({
  DRIVE_READONLY_SCOPE: "readonly",
  getDriveAccessToken: vi.fn().mockResolvedValue("token"),
  sessionHasScope: (...a: unknown[]) => hasScope(...a),
}));
vi.mock("@/lib/drive", () => ({
  getOrCreateChecklistFolder: vi.fn().mockResolvedValue("payments"),
  findFoldersByName: vi.fn().mockResolvedValue(["skill-root"]),
  listFolderChildren: vi.fn(async (_t: string, id: string) => files[id] ?? []),
  downloadText: (...a: unknown[]) => downloadText(...a),
}));

const { GET } = await import("@/app/api/statements/history/route");
const { NextRequest } = await import("next/server");
const get = (q = "") => GET(new NextRequest(`http://x/api/statements/history${q}`));

describe("GET /api/statements/history", () => {
  beforeEach(() => {
    hasScope.mockReset().mockResolvedValue(true);
    downloadText.mockReset().mockResolvedValue(`donem,kart,kategori,aciklama,tutar_tl\n2026-11,${VB},E-Ticaret & Giyim,TRENDYOL,100.00\n`);
  });

  it("asks for a fresh sign-in when the session lacks read access", async () => {
    hasScope.mockResolvedValue(false);
    const res = await get();
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "needs_reauth" });
  });

  it("returns each month's totals with its report links", async () => {
    const body = await (await get()).json();
    expect(body.skillFolderFound).toBe(true);
    expect(body.months).toEqual([
      expect.objectContaining({
        month: "2026-11",
        source: "skill",
        netKurus: 10000,
        summaryPdf: { name: "2026-11_ekstre_ozeti.pdf", webViewLink: "https://drive/ozet" },
        rawStatements: [{ name: "2026-11_Enpara_ekstre.pdf", webViewLink: "https://drive/raw" }],
      }),
    ]);
  });

  it("returns one month's full breakdown, and 404 for a month without a report", async () => {
    const body = await (await get("?month=2026-11")).json();
    expect(body.analysis.transactions).toHaveLength(1);
    expect((await get("?month=2026-10")).status).toBe(404);
  });

  it("re-reads a CSV only when its modifiedTime changes", async () => {
    await get();
    await get();
    const calls = downloadText.mock.calls.length;
    files["m-2026-11"]![0]!.modifiedTime = "t2";
    await get();
    expect(downloadText.mock.calls.length).toBe(calls + 1);
  });
});
