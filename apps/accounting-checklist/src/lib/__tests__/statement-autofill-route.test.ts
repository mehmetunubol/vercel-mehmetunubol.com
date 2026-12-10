import { beforeEach, describe, expect, it, vi } from "vitest";
import { emptyMonthState, checklistStateSchema } from "@/lib/checklist";
import { buildAnalysis, type Extraction } from "@/lib/statements/analysis";
import { applyStatementAnalysis } from "@/lib/statements/autofill";

const VB = "VakıfBank World – Asıl Kart (4799)";
const extraction: Extraction = {
  statements: [
    { bank: "vakifbank", dueDate: "2026-12-05", statementBalance: "1.200,50", cards: [{ label: VB, netSpending: "100.00" }] },
    { bank: "enpara", dueDate: "2026-12-10", statementBalance: "75.00", cards: [] },
  ],
  transactions: [
    { tarih: "2026-11-17", kart: VB, kategori: "E-Ticaret & Giyim", aciklama: "TRENDYOL", tutar_tl: "100.00", taksit: "", uncertain: false },
  ],
};
const saved = { csv: { id: "csv-id", webViewLink: "https://drive/csv" }, dataFileId: "data-file-id", analyzedAt: "2026-12-09T10:00:00Z" };

describe("applyStatementAnalysis", () => {
  it("fills each bank's card with the statement balance and due date, marked Auto", () => {
    const { month, keptManual } = applyStatementAnalysis(emptyMonthState(), buildAnalysis(extraction, "2026-11"), saved);
    expect(keptManual).toEqual([]);
    expect(month.creditCards.find((c) => c.id === "card-vakifbank")).toMatchObject({ amount: "1200.50", dueDate: "2026-12-05", label: "Vakıfbank" });
    expect(month.creditCards.find((c) => c.id === "card-enpara")).toMatchObject({ amount: "75.00", dueDate: "2026-12-10" });
    expect(month.autoFilled).toEqual(expect.arrayContaining(["creditCards:card-vakifbank", "creditCards:card-enpara"]));
    expect(month.statement).toMatchObject({ netKurus: 10000, dataFileId: "data-file-id", csv: saved.csv });
    // round-trips through the persisted schema
    expect(checklistStateSchema.parse({ months: { "2026-11": month } }).months["2026-11"]?.statement?.netKurus).toBe(10000);
  });

  it("never overwrites an amount typed by hand", () => {
    const prev = { ...emptyMonthState(), creditCards: [{ id: "card-vakifbank", label: "Vakıfbank", amount: "999", dueDate: "", done: true }] };
    const { month, keptManual } = applyStatementAnalysis(prev, buildAnalysis(extraction, "2026-11"), saved);
    expect(keptManual).toEqual(["VakıfBank World"]);
    expect(month.creditCards.find((c) => c.id === "card-vakifbank")?.amount).toBe("999");
  });

  it("refreshes a value it filled before, keeping done and exclusion flags", () => {
    const prev = {
      ...emptyMonthState(),
      creditCards: [{ id: "card-vakifbank", label: "Vakıfbank", amount: "1", dueDate: "", done: true, excludeFromTotal: true }],
      autoFilled: ["creditCards:card-vakifbank"],
    };
    const { month } = applyStatementAnalysis(prev, buildAnalysis(extraction, "2026-11"), saved);
    expect(month.creditCards.find((c) => c.id === "card-vakifbank")).toMatchObject({ amount: "1200.50", done: true, excludeFromTotal: true });
  });
});

// --- route ---
const downloadFile = vi.fn();
const extractStatements = vi.fn();
const upsertTextFile = vi.fn();
let files = [{ itemIndex: 1, driveFileId: "pdf-1", name: "Kredi kartı ekstresi.pdf", webViewLink: "https://drive/p1" }];

vi.mock("@/lib/auth", () => ({ getDriveAccessToken: vi.fn().mockResolvedValue("token") }));
vi.mock("@/lib/drive", () => ({
  getOrCreateChecklistFolder: vi.fn().mockResolvedValue("payments-folder"),
  getOrCreateMonthFolder: vi.fn().mockResolvedValue("month-folder"),
  readState: vi.fn(async () => ({ months: { "2026-11": { ...emptyMonthState(), files } } })),
  readJsonFileById: vi.fn(),
  downloadFile: (...a: unknown[]) => downloadFile(...a),
  upsertTextFile: (...a: unknown[]) => upsertTextFile(...a),
}));
vi.mock("@/lib/statements/gemini", async (orig) => ({
  ...(await orig<typeof import("@/lib/statements/gemini")>()),
  extractStatements: (...a: unknown[]) => extractStatements(...a),
}));

const { POST } = await import("@/app/api/statements/route");
const { StatementAnalysisError } = await import("@/lib/statements/gemini");
const call = () => POST(new Request("http://x/api/statements", { method: "POST", body: JSON.stringify({ month: "2026-11" }) }) as never);

describe("POST /api/statements", () => {
  beforeEach(() => {
    files = [{ itemIndex: 1, driveFileId: "pdf-1", name: "Kredi kartı ekstresi.pdf", webViewLink: "https://drive/p1" }];
    downloadFile.mockReset().mockResolvedValue({ kind: "downloaded", mimeType: "application/pdf", size: 4, data: Buffer.from("%PDF") });
    extractStatements.mockReset().mockResolvedValue(extraction);
    upsertTextFile.mockReset().mockImplementation(async (_t: string, _f: string, name: string) => ({ id: `${name}-id`, webViewLink: `https://drive/${name}` }));
  });

  it("analyses, saves the CSV and breakdown to the month folder, and returns them", async () => {
    const res = await call();
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.analysis.netKurus).toBe(10000);
    expect(upsertTextFile.mock.calls.map((c) => c[2])).toEqual(["2026-11_kategori_kirilimi.csv", "2026-11_ekstre_analizi.json"]);
    expect(String(upsertTextFile.mock.calls[0]![4]).split("\n")[0]).toBe("tarih,donem,kart,kategori,aciklama,tutar_tl,taksit");
    expect(body.dataFileId).toBe("2026-11_ekstre_analizi.json-id");
  });

  it("explains when nothing is uploaded", async () => {
    files = [];
    const res = await call();
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "no_statements" });
  });

  it("reports a missing Gemini key distinctly", async () => {
    extractStatements.mockRejectedValue(new StatementAnalysisError("not_configured", "no key"));
    const res = await call();
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "gemini_not_configured" });
    expect(upsertTextFile).not.toHaveBeenCalled();
  });

  it("skips non-PDF uploads with a warning", async () => {
    files = [...files, { itemIndex: 1, driveFileId: "img-1", name: "photo.heic", webViewLink: "https://drive/i" }];
    downloadFile.mockImplementation(async (_t: string, id: string) => ({
      kind: "downloaded",
      mimeType: id === "img-1" ? "image/heic" : "application/pdf",
      size: 4,
      data: Buffer.from("x"),
    }));
    const body = await (await call()).json();
    expect(extractStatements.mock.calls[0]![0]).toHaveLength(1);
    expect(body.analysis.warnings[0]).toMatch(/Not a PDF, skipped: photo\.heic/);
  });
});
