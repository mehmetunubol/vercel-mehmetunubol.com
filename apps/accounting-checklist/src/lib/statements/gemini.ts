import { ApiError, GoogleGenAI } from "@google/genai";
import { z } from "zod";
import { extractionSchema, type Extraction } from "@/lib/statements/analysis";
import { buildStatementPrompt } from "@/lib/statements/prompt";

// Models to try in order; a model that's unavailable (404) or overloaded
// (429/503) falls through to the next. Override with GEMINI_MODELS.
const DEFAULT_MODELS = ["gemini-3.5-flash", "gemini-3.1-flash-lite"];

export function statementModels(): string[] {
  const configured = (process.env.GEMINI_MODELS ?? "")
    .split(",")
    .map((m) => m.trim())
    .filter(Boolean);
  return configured.length > 0 ? configured : DEFAULT_MODELS;
}

export class StatementAnalysisError extends Error {
  constructor(
    readonly reason: "not_configured" | "unavailable" | "unreadable",
    message: string,
  ) {
    super(message);
  }
}

const responseSchema = z.toJSONSchema(extractionSchema);

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, ""));
  } catch {
    return undefined;
  }
}

function isTransient(error: unknown): boolean {
  return error instanceof ApiError && [404, 429, 500, 503].includes(error.status);
}

// One statement per Gemini call, all in parallel: a single call over every
// PDF has to write out every transaction (200+ lines) and can run past the
// function's time limit, which the browser only sees as a dropped
// connection. Per-statement calls each write a fraction of that, so the
// whole analysis takes about as long as the slowest single statement.
export async function extractStatements(
  pdfs: { name: string; data: Buffer }[],
  donem: string,
  client: Pick<GoogleGenAI, "models"> | null = process.env.GEMINI_API_KEY
    ? new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY })
    : null,
): Promise<Extraction> {
  if (!client) throw new StatementAnalysisError("not_configured", "GEMINI_API_KEY is not set");
  const results = await Promise.all(pdfs.map((pdf) => extractOne(client, pdf, donem)));
  return {
    statements: results.flatMap((r) => r.statements),
    transactions: results.flatMap((r) => r.transactions),
  };
}

async function extractOne(
  client: Pick<GoogleGenAI, "models">,
  pdf: { name: string; data: Buffer },
  donem: string,
): Promise<Extraction> {
  let lastError: unknown;
  for (const model of statementModels()) {
    try {
      const response = await client.models.generateContent({
        model,
        contents: [
          {
            role: "user",
            parts: [
              { text: `Ekstre dosyası: ${pdf.name}` },
              { inlineData: { mimeType: "application/pdf", data: pdf.data.toString("base64") } },
              { text: buildStatementPrompt(donem) },
            ],
          },
        ],
        config: { responseMimeType: "application/json", responseSchema, temperature: 0 },
      });
      const parsed = extractionSchema.safeParse(safeJson(response.text ?? ""));
      if (!parsed.success) {
        throw new StatementAnalysisError("unreadable", `Gemini's answer for "${pdf.name}" didn't match the expected structure`);
      }
      return parsed.data;
    } catch (error) {
      // A bad or missing-permission key won't work on any model.
      if (error instanceof ApiError && ([401, 403].includes(error.status) || /API key/i.test(error.message))) {
        throw new StatementAnalysisError("not_configured", error.message);
      }
      lastError = error;
      if (!isTransient(error)) break;
    }
  }
  if (lastError instanceof StatementAnalysisError) throw lastError;
  throw new StatementAnalysisError(
    "unavailable",
    lastError instanceof Error ? lastError.message : "Gemini request failed",
  );
}
