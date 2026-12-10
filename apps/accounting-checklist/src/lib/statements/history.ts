import { downloadText, findFoldersByName, listFolderChildren, type DriveEntry } from "@/lib/drive";
import type { StatementAnalysis } from "@/lib/statements/analysis";
import { analysisFromCsv } from "@/lib/statements/csv";

// Monthly statement breakdowns from two places:
// - "skill": the aylik-ekstre-analizi skill's Drive folder (read-only), and
// - "app":   months analysed in this app (Payments/YYYY-MM).
// When both have a month, the app's analysis wins; the skill's summary PDF
// and raw statements are still linked.

export const SKILL_FOLDER_NAME = "montly-credit-card-report"; // sic — that's the folder's real name
const MONTH = /^\d{4}-\d{2}$/;
const FOLDER = "application/vnd.google-apps.folder";

export type FileLink = { name: string; webViewLink: string };

export type MonthSource = {
  month: string;
  source: "app" | "skill";
  csv: DriveEntry;
  summaryPdf?: FileLink;
  rawStatements: FileLink[];
};

export type HistoryMonth = {
  month: string;
  source: "app" | "skill";
  netKurus: number;
  transactionCount: number;
  categories: StatementAnalysis["categories"];
  cards: { label: string; netKurus: number }[];
  warnings: string[];
  csv: FileLink;
  summaryPdf?: FileLink;
  rawStatements: FileLink[];
};

const link = (f: DriveEntry): FileLink => ({ name: f.name, webViewLink: f.webViewLink });

// Parsed CSVs, kept per serverless instance; a file re-written by the skill
// (same name, new modifiedTime) is re-read.
const csvCache = new Map<string, { modifiedTime: string; text: string }>();

async function readCsv(accessToken: string, file: DriveEntry): Promise<string> {
  const cached = csvCache.get(file.id);
  if (cached && cached.modifiedTime === file.modifiedTime) return cached.text;
  const text = await downloadText(accessToken, file.id);
  csvCache.set(file.id, { modifiedTime: file.modifiedTime, text });
  return text;
}

async function skillMonths(accessToken: string): Promise<{ found: boolean; months: MonthSource[] }> {
  const roots = await findFoldersByName(accessToken, SKILL_FOLDER_NAME);
  const monthFolders = (await Promise.all(roots.map((r) => listFolderChildren(accessToken, r))))
    .flat()
    .filter((f) => f.mimeType === FOLDER && MONTH.test(f.name));

  const months = await Promise.all(
    monthFolders.map(async (folder): Promise<MonthSource | null> => {
      const children = await listFolderChildren(accessToken, folder.id);
      const csv = children.find((f) => f.name === `${folder.name}_kategori_kirilimi.csv`);
      if (!csv) return null;
      const summary = children.find((f) => f.name === `${folder.name}_ekstre_ozeti.pdf`);
      const rawFolder = children.find((f) => f.mimeType === FOLDER && f.name === "Ham Ekstreler");
      const raw = [
        ...children.filter((f) => f.mimeType === "application/pdf" && f !== summary),
        ...(rawFolder ? (await listFolderChildren(accessToken, rawFolder.id)).filter((f) => f.mimeType === "application/pdf") : []),
      ];
      return {
        month: folder.name,
        source: "skill",
        csv,
        summaryPdf: summary ? link(summary) : undefined,
        rawStatements: raw.map(link).sort((a, b) => a.name.localeCompare(b.name)),
      };
    }),
  );
  return { found: roots.length > 0, months: months.filter((m): m is MonthSource => m !== null) };
}

async function appMonths(accessToken: string, paymentsFolderId: string): Promise<MonthSource[]> {
  const monthFolders = (await listFolderChildren(accessToken, paymentsFolderId)).filter(
    (f) => f.mimeType === FOLDER && MONTH.test(f.name),
  );
  const months = await Promise.all(
    monthFolders.map(async (folder): Promise<MonthSource | null> => {
      const csv = (await listFolderChildren(accessToken, folder.id)).find(
        (f) => f.name === `${folder.name}_kategori_kirilimi.csv`,
      );
      return csv ? { month: folder.name, source: "app", csv, rawStatements: [] } : null;
    }),
  );
  return months.filter((m): m is MonthSource => m !== null);
}

export function mergeSources(skill: MonthSource[], app: MonthSource[]): MonthSource[] {
  const byMonth = new Map<string, MonthSource>();
  for (const m of skill) byMonth.set(m.month, m);
  for (const m of app) {
    const fromSkill = byMonth.get(m.month);
    byMonth.set(m.month, fromSkill ? { ...m, summaryPdf: fromSkill.summaryPdf, rawStatements: fromSkill.rawStatements } : m);
  }
  return [...byMonth.values()].sort((a, b) => a.month.localeCompare(b.month));
}

export async function listStatementSources(accessToken: string, paymentsFolderId: string) {
  const [skill, app] = await Promise.all([skillMonths(accessToken), appMonths(accessToken, paymentsFolderId)]);
  return { skillFolderFound: skill.found, sources: mergeSources(skill.months, app) };
}

export async function loadMonth(accessToken: string, source: MonthSource): Promise<{ history: HistoryMonth; analysis: StatementAnalysis }> {
  const analysis = analysisFromCsv(await readCsv(accessToken, source.csv), source.month);
  return {
    analysis,
    history: {
      month: source.month,
      source: source.source,
      netKurus: analysis.netKurus,
      transactionCount: analysis.transactions.length,
      categories: analysis.categories,
      cards: analysis.cards.map((c) => ({ label: c.label, netKurus: c.netKurus })),
      warnings: analysis.warnings,
      csv: link(source.csv),
      summaryPdf: source.summaryPdf,
      rawStatements: source.rawStatements,
    },
  };
}
