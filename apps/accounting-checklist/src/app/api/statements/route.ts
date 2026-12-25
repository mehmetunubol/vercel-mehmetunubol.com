import { NextResponse, type NextRequest } from "next/server";
import { getDriveAccessToken } from "@/lib/auth";
import {
  downloadFile,
  getOrCreateChecklistFolder,
  getOrCreateMonthFolder,
  readJsonFileById,
  readState,
  upsertTextFile,
} from "@/lib/drive";
import { CHECKLISTS, emptyMonthState } from "@/lib/checklist";
import { buildAnalysis, toCsv } from "@/lib/statements/analysis";
import { extractStatements, StatementAnalysisError } from "@/lib/statements/gemini";

// Each statement is a separate Gemini call (in parallel); writing out every
// transaction can still take a while, so allow up to Vercel's 300 s limit.
export const maxDuration = 300;

// Gemini accepts up to ~20 MB of inline data per request.
const MAX_TOTAL_PDF_BYTES = 18 * 1024 * 1024;

const creditCardsIndex = CHECKLISTS.payments.items.find((i) => i.repeatableKey === "creditCards")!.index;

// Analyses the month's uploaded statement PDFs with Gemini, saves the CSV
// (same schema as the aylik-ekstre-analizi skill) and the full breakdown to
// Drive, and returns the analysis. The client applies the auto-fill, since
// it owns state.json writes.
export async function POST(req: NextRequest) {
  const accessToken = await getDriveAccessToken(req);
  if (!accessToken) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const { month } = ((await req.json().catch(() => ({}))) ?? {}) as { month?: unknown };
  if (typeof month !== "string" || !/^\d{4}-\d{2}$/.test(month)) {
    return NextResponse.json({ error: "invalid_month" }, { status: 400 });
  }

  const folderId = await getOrCreateChecklistFolder(accessToken, "payments");
  const state = await readState(accessToken, folderId);
  const statementFiles = (state.months[month] ?? emptyMonthState()).files.filter((f) => f.itemIndex === creditCardsIndex);
  if (statementFiles.length === 0) return NextResponse.json({ error: "no_statements" }, { status: 400 });

  const pdfs: { name: string; data: Buffer }[] = [];
  const skipped: string[] = [];
  let total = 0;
  for (const file of statementFiles) {
    const downloaded = await downloadFile(accessToken, file.driveFileId, MAX_TOTAL_PDF_BYTES - total).catch(() => null);
    if (!downloaded || downloaded.kind === "too_large") {
      return NextResponse.json({ error: "statements_unreadable", file: file.name }, { status: 422 });
    }
    if (downloaded.mimeType !== "application/pdf") {
      skipped.push(file.name);
      continue;
    }
    total += downloaded.size;
    pdfs.push({ name: file.name, data: downloaded.data });
  }
  if (pdfs.length === 0) return NextResponse.json({ error: "no_pdf_statements", skipped }, { status: 400 });

  let analysis;
  try {
    analysis = buildAnalysis(await extractStatements(pdfs, month), month);
  } catch (error) {
    if (error instanceof StatementAnalysisError) {
      const status = error.reason === "not_configured" ? 503 : 502;
      console.error("Statement analysis failed:", error.reason, error.message);
      return NextResponse.json({ error: `gemini_${error.reason}` }, { status });
    }
    throw error;
  }
  if (skipped.length > 0) analysis.warnings.unshift(`Not a PDF, skipped: ${skipped.join(", ")}.`);

  const monthFolderId = await getOrCreateMonthFolder(accessToken, folderId, month);
  const csv = await upsertTextFile(accessToken, monthFolderId, `${month}_kategori_kirilimi.csv`, "text/csv", toCsv(analysis.transactions));
  const data = await upsertTextFile(
    accessToken,
    monthFolderId,
    `${month}_ekstre_analizi.json`,
    "application/json",
    JSON.stringify(analysis, null, 2),
  );

  return NextResponse.json({ analysis, csv, dataFileId: data.id });
}

// The saved breakdown for a month (by the data file id kept in state).
export async function GET(req: NextRequest) {
  const accessToken = await getDriveAccessToken(req);
  if (!accessToken) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const id = req.nextUrl.searchParams.get("id");
  if (!id || !/^[\w-]{10,}$/.test(id)) return NextResponse.json({ error: "invalid id" }, { status: 400 });
  try {
    return NextResponse.json(await readJsonFileById(accessToken, id));
  } catch {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }
}
