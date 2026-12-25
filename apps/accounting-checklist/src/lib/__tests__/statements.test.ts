import { describe, expect, it, vi } from "vitest";
import { ApiError } from "@google/genai";
import { formatKurus, formatKurusTr, parseKurus } from "@/lib/statements/money";
import { CSV_HEADER, buildAnalysis, toCsv, type Extraction } from "@/lib/statements/analysis";
import { extractStatements, StatementAnalysisError } from "@/lib/statements/gemini";
import { CAFE, RESTAURANT } from "@/lib/statements/rules";

describe("money in kuruş", () => {
  it("parses every format statements and models produce", () => {
    expect(parseKurus("1350.45")).toBe(135045);
    expect(parseKurus("1350,45")).toBe(135045);
    expect(parseKurus("1.350,45")).toBe(135045);
    expect(parseKurus("1,350.45")).toBe(135045);
    expect(parseKurus("152.604,64 TL")).toBe(15260464);
    expect(parseKurus("+243,00 TL")).toBe(24300);
    expect(parseKurus("-243")).toBe(-24300);
    expect(parseKurus("1.350")).toBe(135000); // Turkish thousands, no decimals
    expect(parseKurus("12.5")).toBe(1250);
    expect(parseKurus("abc")).toBeNull();
    expect(parseKurus("")).toBeNull();
  });

  it("adds up without float drift", () => {
    const total = ["0.10", "0.20", "0.30"].map((v) => parseKurus(v)!).reduce((a, b) => a + b, 0);
    expect(formatKurus(total)).toBe("0.60");
  });

  it("formats for CSV and for display", () => {
    expect(formatKurus(-24300)).toBe("-243.00");
    expect(formatKurus(5)).toBe("0.05");
    expect(formatKurusTr(31644959)).toBe("316.449,59");
  });
});

const VB = "VakıfBank World – Asıl Kart (4799)";
const ENPARA_SANAL = "Enpara.com – Sanal Kart (3054)";
const tx = (over: Partial<Extraction["transactions"][number]>): Extraction["transactions"][number] => ({
  tarih: "2026-11-17",
  kart: VB,
  kategori: "E-Ticaret & Giyim",
  aciklama: "TRENDYOL",
  tutar_tl: "100.00",
  taksit: "",
  uncertain: false,
  ...over,
});

const extraction = (over: Partial<Extraction> = {}): Extraction => ({
  statements: [
    { bank: "vakifbank", dueDate: "2026-12-05", statementBalance: "1.200,00", cards: [{ label: VB, netSpending: "350.00" }] },
    { bank: "enpara", dueDate: "2026-12-10", statementBalance: "50.00", cards: [{ label: ENPARA_SANAL, netSpending: "50.00" }] },
  ],
  transactions: [
    tx({ tutar_tl: "300.00" }),
    tx({ aciklama: "TRENDYOL iade", tutar_tl: "-50.00" }),
    tx({ aciklama: "KONTRBUS", kategori: CAFE, tutar_tl: "100.00" }),
    tx({ kart: ENPARA_SANAL, aciklama: "ANTHROPIC/CLAUDE", kategori: "Yazılım, Dijital Abonelik & Vergi/Resmi", tutar_tl: "50.00" }),
  ],
  ...over,
});

describe("buildAnalysis", () => {
  it("totals per card, bank and category in kuruş, with refunds netted", () => {
    const a = buildAnalysis(extraction(), "2026-11");
    expect(a.netKurus).toBe(40000);
    expect(a.cards).toEqual([
      { label: VB, netKurus: 35000, transactionsKurus: 35000 },
      { label: ENPARA_SANAL, netKurus: 5000, transactionsKurus: 5000 },
    ]);
    expect(a.banks[0]).toEqual({ bank: "vakifbank", appCardId: "card-vakifbank", dueDate: "2026-12-05", balanceKurus: 120000, netKurus: 35000 });
    expect(a.categories[0]).toEqual({ kategori: "E-Ticaret & Giyim", kurus: 25000, pct: 62.5 });
    expect(a.warnings).toEqual([]);
  });

  it("warns when a card's transactions don't reconcile with the statement", () => {
    const e = extraction();
    e.statements[0]!.cards[0]!.netSpending = "999.99";
    const a = buildAnalysis(e, "2026-11");
    expect(a.warnings.join(" ")).toMatch(/VakıfBank World – Asıl Kart \(4799\).*350\.00.*999\.99/);
  });

  it("enforces the 1.000 TL restaurant/café split", () => {
    const a = buildAnalysis(
      extraction({
        statements: [],
        transactions: [
          tx({ aciklama: "SMALL", kategori: RESTAURANT, tutar_tl: "999.99" }),
          tx({ aciklama: "BIG", kategori: CAFE, tutar_tl: "1000.00" }),
        ],
      }),
      "2026-11",
    );
    expect(a.transactions.map((t) => t.kategori)).toEqual([CAFE, RESTAURANT]);
  });

  it("flags lines to check instead of guessing silently", () => {
    const a = buildAnalysis(
      extraction({
        statements: [],
        transactions: [
          tx({ aciklama: "RECEP X", kategori: "Ticari / Özel & Diğer", uncertain: true }),
          tx({ kategori: "Made Up Category" }),
          tx({ kart: "Unknown Card" }),
          tx({ tutar_tl: "n/a" }),
        ],
      }),
      "2026-11",
    );
    expect(a.transactions).toHaveLength(3);
    expect(a.transactions[0]!.review).toMatch(/not covered/);
    expect(a.transactions[1]).toMatchObject({ kategori: "Ticari / Özel & Diğer", review: expect.stringMatching(/unknown category/) });
    expect(a.transactions[2]!.review).toMatch(/unknown card/);
    expect(a.warnings.join(" ")).toMatch(/unreadable amount/);
    expect(a.warnings.join(" ")).toMatch(/3 transaction\(s\) need a quick check/);
  });

  it("skips auto-fill for an unrecognised bank, with a warning", () => {
    const a = buildAnalysis(
      extraction({ statements: [{ bank: "other", dueDate: "2026-12-01", statementBalance: "10", cards: [] }], transactions: [] }),
      "2026-11",
    );
    expect(a.banks).toEqual([]);
    expect(a.warnings.join(" ")).toMatch(/unrecognised bank/);
  });
});

describe("toCsv", () => {
  it("matches the skill's CSV contract and escapes fields", () => {
    const a = buildAnalysis(
      extraction({ statements: [], transactions: [tx({ aciklama: 'A, "B"', taksit: "2/10", tutar_tl: "-1.350,45" })] }),
      "2026-11",
    );
    const [header, row] = toCsv(a.transactions).trim().split("\n");
    expect(header).toBe(CSV_HEADER);
    expect(row).toBe(`2026-11-17,2026-11,${VB},E-Ticaret & Giyim,"A, ""B""",-1350.45,2/10`);
  });
});

describe("extractStatements", () => {
  const pdf = [{ name: "a.pdf", data: Buffer.from("%PDF") }];
  const ok = { text: JSON.stringify(extraction()) };

  it("sends the PDFs inline and validates the answer", async () => {
    const generateContent = vi.fn().mockResolvedValue(ok);
    const result = await extractStatements(pdf, "2026-11", { models: { generateContent } } as never);
    expect(result.transactions).toHaveLength(4);
    const parts = generateContent.mock.calls[0]![0].contents[0].parts;
    expect(parts.some((p: { inlineData?: { mimeType: string } }) => p.inlineData?.mimeType === "application/pdf")).toBe(true);
  });

  it("analyses each statement in its own parallel call and merges the results", async () => {
    const one = (bank: "vakifbank" | "enpara", label: string) => ({
      text: JSON.stringify({
        statements: [{ bank, dueDate: "2026-12-05", statementBalance: "10", cards: [{ label, netSpending: "10" }] }],
        transactions: [tx({ kart: label, tutar_tl: "10" })],
      }),
    });
    let inFlight = 0;
    let maxInFlight = 0;
    type Req = { contents: { parts: { text?: string; inlineData?: unknown }[] }[] };
    const generateContent = vi.fn(async (req: Req) => {
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((r) => setTimeout(r, 5));
      inFlight--;
      return req.contents[0]!.parts[0]!.text!.includes("enpara") ? one("enpara", ENPARA_SANAL) : one("vakifbank", VB);
    });
    const result = await extractStatements(
      [
        { name: "vakif.pdf", data: Buffer.from("%PDF") },
        { name: "enpara.pdf", data: Buffer.from("%PDF") },
      ],
      "2026-11",
      { models: { generateContent } } as never,
    );
    expect(generateContent).toHaveBeenCalledTimes(2);
    expect(maxInFlight).toBe(2); // in parallel, not one after the other
    expect(generateContent.mock.calls.every(([req]) => req.contents[0]!.parts.filter((p) => p.inlineData).length === 1)).toBe(true);
    expect(result.statements.map((s) => s.bank)).toEqual(["vakifbank", "enpara"]);
    expect(result.transactions.map((t) => t.kart)).toEqual([VB, ENPARA_SANAL]);
  });

  it("falls back to the next model when one is unavailable", async () => {
    const generateContent = vi
      .fn()
      .mockRejectedValueOnce(new ApiError({ message: "overloaded", status: 503 }))
      .mockResolvedValueOnce(ok);
    await extractStatements(pdf, "2026-11", { models: { generateContent } } as never);
    expect(generateContent.mock.calls.map((c) => c[0].model)).toEqual(["gemini-3.5-flash", "gemini-3.1-flash-lite"]);
  });

  it("reports a missing or rejected key as not configured", async () => {
    await expect(extractStatements(pdf, "2026-11", null)).rejects.toMatchObject({ reason: "not_configured" });
    const generateContent = vi.fn().mockRejectedValue(new ApiError({ message: "API key not valid", status: 400 }));
    await expect(extractStatements(pdf, "2026-11", { models: { generateContent } } as never)).rejects.toMatchObject({
      reason: "not_configured",
    });
  });

  it("rejects an answer that doesn't match the structure", async () => {
    const generateContent = vi.fn().mockResolvedValue({ text: "{\"nope\":1}" });
    await expect(extractStatements(pdf, "2026-11", { models: { generateContent } } as never)).rejects.toBeInstanceOf(
      StatementAnalysisError,
    );
  });
});
