import { describe, expect, it } from "vitest";
import {
  CHECKLISTS,
  EMPTY_DEFAULTS,
  checklistStateSchema,
  computeItemsTotal,
  emptyMonthState,
  isExcludedFromTotal,
  type MonthState,
} from "@/lib/checklist";
import { linkFile, linksTo, planRemoval, removeFileEntry, removeLinksTo } from "@/lib/files";
import { planReportEmail } from "@/lib/report-email";
import { buildSummaryHtml } from "@/lib/summary";

const smm = { itemIndex: 7, driveFileId: "smm-file", name: "Deparsoft SMM receipt (SMM makbuz).pdf", webViewLink: "https://drive/smm" };

describe("linking Invoices uploads into Report", () => {
  it("adds a reference to the same Drive file, once", () => {
    const report = emptyMonthState();
    const once = linkFile(report, smm, 2, { checklist: "invoices", itemIndex: 7 });
    const twice = linkFile(once, smm, 2, { checklist: "invoices", itemIndex: 7 });
    expect(twice.files).toHaveLength(1);
    expect(twice.files[0]).toMatchObject({ itemIndex: 2, driveFileId: "smm-file", linkedFrom: { checklist: "invoices", itemIndex: 7 } });
    expect(linksTo(twice, "smm-file")).toHaveLength(1);
  });

  it("counts a linked file as present for the accountant email", () => {
    const report = linkFile(emptyMonthState(), smm, 2, { checklist: "invoices", itemIndex: 7 });
    const plan = planReportEmail(CHECKLISTS.report.items, report, "2026-12");
    expect(plan.files.map((f) => f.driveFileId)).toEqual(["smm-file"]);
    expect(plan.missing).not.toContain("Invoice — Deparsoft");
  });

  it("round-trips linkedFrom through the state schema", () => {
    const report = linkFile(emptyMonthState(), smm, 2, { checklist: "invoices", itemIndex: 7 });
    const parsed = checklistStateSchema.parse({ months: { "2026-12": report } });
    expect(parsed.months["2026-12"]?.files[0]?.linkedFrom).toEqual({ checklist: "invoices", itemIndex: 7 });
  });

  it("still loads older state.json without the new fields", () => {
    const parsed = checklistStateSchema.parse({ months: { "2026-08": { items: {}, fields: {}, files: [smm] } } });
    expect(parsed.months["2026-08"]?.excludeFromTotal).toEqual({});
  });
});

describe("removing files", () => {
  it("only unlinks a linked copy, never trashes the original", () => {
    const report = linkFile(emptyMonthState(), smm, 2, { checklist: "invoices", itemIndex: 7 });
    expect(planRemoval(report.files[0]!, 0)).toEqual({ kind: "unlink_only" });
  });

  it("asks before trashing an original that Report still uses", () => {
    expect(planRemoval(smm, 1)).toEqual({ kind: "ask", linkCount: 1 });
  });

  it("trashes an original used nowhere else", () => {
    expect(planRemoval(smm, 0)).toEqual({ kind: "trash" });
  });

  it("removes just the chosen entry, and links by Drive file", () => {
    const invoices: MonthState = { ...emptyMonthState(), files: [smm, { ...smm, driveFileId: "other" }] };
    expect(removeFileEntry(invoices, 7, "smm-file").files.map((f) => f.driveFileId)).toEqual(["other"]);
    const report = linkFile(emptyMonthState(), smm, 2, { checklist: "invoices", itemIndex: 7 });
    expect(removeLinksTo(report, "smm-file").files).toHaveLength(0);
  });
});

describe("excluding payments from the total", () => {
  const items = CHECKLISTS.payments.items;
  const bagkur = items.find((i) => i.title === "Bağkur")!;
  const month = (patch: Partial<MonthState>): MonthState => ({
    ...emptyMonthState(),
    fields: { bagkurAmount: "5000", maliMusavirAmount: "3000", kiraAmount: "0", ofisKiraAmount: "0" },
    ...patch,
  });

  it("leaves Bağkur out by default (paid by card)", () => {
    expect(isExcludedFromTotal(bagkur, month({}))).toBe(true);
    expect(computeItemsTotal(items, month({}), EMPTY_DEFAULTS, "2026-12")).toBe(3000);
  });

  it("can be switched per month, both ways", () => {
    const included = month({ excludeFromTotal: { [bagkur.index]: false } });
    expect(computeItemsTotal(items, included, EMPTY_DEFAULTS, "2026-12")).toBe(8000);
    const advisorOut = month({ excludeFromTotal: { 3: true } });
    expect(computeItemsTotal(items, advisorOut, EMPTY_DEFAULTS, "2026-12")).toBe(0);
  });

  it("skips custom expenses marked as paid by card", () => {
    const m = month({
      customExpenses: [
        { id: "a", label: "Card thing", amount: "700", done: false, excludeFromTotal: true },
        { id: "b", label: "Cash thing", amount: "300", done: false },
      ],
    });
    expect(computeItemsTotal(items, m, EMPTY_DEFAULTS, "2026-12")).toBe(3300);
  });

  it("never offers exclusion for the credit cards item itself", () => {
    expect(items.find((i) => i.repeatableKey === "creditCards")?.excludableFromTotal).toBeFalsy();
  });

  it("marks excluded items in the printed summary", () => {
    const html = buildSummaryHtml(CHECKLISTS.payments, month({}), "2026-12", EMPTY_DEFAULTS);
    expect(html).toContain("Bağkur <span");
    expect(html).toContain("not in total");
  });
});
