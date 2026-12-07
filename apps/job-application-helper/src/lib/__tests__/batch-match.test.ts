import { beforeEach, describe, expect, it, vi } from "vitest";

const generateContent = vi.fn();

vi.mock("@/lib/gemini", () => ({
  gemini: { models: { generateContent: (...args: unknown[]) => generateContent(...args) } },
  withGeminiRetry: async (fn: (model: string) => Promise<unknown>) => fn("test-model"),
  safeJsonParse: (text: string) => {
    try {
      return JSON.parse(text);
    } catch {
      return null;
    }
  },
}));

const profile = { name: "Test" } as never;
const job = (title: string, description = "desc") => ({
  title,
  company: "Acme",
  location: "Remote",
  description,
});

describe("matchJobsBatch", () => {
  beforeEach(() => {
    vi.resetModules();
    generateContent.mockReset();
  });

  it("maps results back to input order by index and leaves skipped jobs null", async () => {
    generateContent.mockResolvedValue({
      text: JSON.stringify({
        results: [
          { index: 2, score: 81.6, aligned: ["a"], gaps: [], summary: "third" },
          { index: 0, score: 40, aligned: [], gaps: ["g"], summary: "first" },
          { index: 7, score: 99, aligned: [], gaps: [], summary: "out of range" },
          { index: 0, score: 1, aligned: [], gaps: [], summary: "duplicate" },
        ],
      }),
    });
    const { matchJobsBatch } = await import("@/lib/matching");
    const results = await matchJobsBatch([job("A"), job("B"), job("C")], profile);
    expect(results.map((result) => result?.score ?? null)).toEqual([40, null, 82]);
    expect(results[0]!.rationale).toEqual({ aligned: [], gaps: ["g"], summary: "first" });
  });

  it("sends every job, with long descriptions cut", async () => {
    generateContent.mockResolvedValue({ text: JSON.stringify({ results: [] }) });
    const { matchJobsBatch, BATCH_DESCRIPTION_CHARS } = await import("@/lib/matching");
    await matchJobsBatch([job("A", "x".repeat(10_000)), job("B")], profile);
    const prompt = generateContent.mock.calls[0]![0].contents[0].parts[0].text as string;
    expect(prompt).toContain("### JOB 0");
    expect(prompt).toContain("### JOB 1");
    expect(prompt).toContain("x".repeat(BATCH_DESCRIPTION_CHARS));
    expect(prompt).not.toContain("x".repeat(BATCH_DESCRIPTION_CHARS + 1));
  });

  it("returns all nulls for a malformed reply", async () => {
    generateContent.mockResolvedValue({ text: "not json" });
    const { matchJobsBatch } = await import("@/lib/matching");
    expect(await matchJobsBatch([job("A"), job("B")], profile)).toEqual([null, null]);
  });

  it("makes no request for an empty batch", async () => {
    const { matchJobsBatch } = await import("@/lib/matching");
    expect(await matchJobsBatch([], profile)).toEqual([]);
    expect(generateContent).not.toHaveBeenCalled();
  });
});
