import { describe, expect, it } from "vitest";
import {
  CHECKLISTS,
  EMPTY_DEFAULTS,
  deparsoftTl,
  emptyMonthState,
  fieldValue,
  incomingFromInvoices,
} from "@/lib/checklist";
import { buildSummaryHtml } from "@/lib/summary";

describe("invoices checklist", () => {
  const items = CHECKLISTS.invoices.items;

  it("keeps Brainrocket's existing items and indexes unchanged", () => {
    const brainrocket = items.filter((i) => i.section === "Brainrocket");
    expect(brainrocket.map((i) => i.index)).toEqual([1, 2, 3, 4, 5]);
    expect(items.find((i) => i.index === 4)?.fields.map((f) => f.key)).toContain("euro");
    expect(items.find((i) => i.index === 5)?.fields.map((f) => f.key)).toContain("bankAmount");
  });

  it("adds a Deparsoft section with internal invoice, SMM and dekont uploads", () => {
    const deparsoft = items.filter((i) => i.section === "Deparsoft");
    expect(deparsoft.map((i) => i.index)).toEqual([6, 7, 8]);
    expect(deparsoft.every((i) => i.hasFile)).toBe(true);
    expect(deparsoft.map((i) => i.title)).toEqual([
      "Internal invoice (iç fatura)",
      "SMM (Serbest Meslek Makbuzu)",
      "Payment received (dekont)",
    ]);
    // Upload names must not collide with Brainrocket's in the shared month folder.
    const labels = items.filter((i) => i.hasFile).map((i) => i.fileLabel);
    expect(new Set(labels).size).toBe(labels.length);
  });

  it("has unique indexes and keeps each section contiguous", () => {
    const indexes = items.map((i) => i.index);
    expect(new Set(indexes).size).toBe(indexes.length);
    const order = items.map((i) => i.section).filter((s, i, a) => s !== a[i - 1]);
    expect(order).toEqual(["Brainrocket", "Deparsoft"]);
  });
});

describe("incomingFromInvoices", () => {
  it("adds Deparsoft's TL to Brainrocket's (TL typed before EUR + rate existed)", () => {
    const month = { ...emptyMonthState(), fields: { bankAmount: "260918.56", deparsoftDekontAmount: "50000", euro: "4800" } };
    const incoming = incomingFromInvoices(month);
    expect(incoming.brainrocketTry).toBe(260918.56);
    expect(incoming.deparsoftTry).toBe(50000);
    expect(incoming.totalTry).toBeCloseTo(310918.56);
    expect(incoming.euro).toBe("4800");
  });

  it("treats missing or blank amounts as nothing received", () => {
    expect(incomingFromInvoices(undefined).totalTry).toBe(0);
    const incoming = incomingFromInvoices({ ...emptyMonthState(), fields: { deparsoftDekontAmount: "" } });
    expect(incoming.deparsoftTry).toBeUndefined();
    expect(incoming.totalTry).toBe(0);
  });
});

describe("Deparsoft EUR → TL", () => {
  const dekont = CHECKLISTS.invoices.items.find((i) => i.index === 8)!;

  it("takes EUR and rate, and calculates the TL equivalent", () => {
    expect(dekont.fields.map((f) => f.key)).toEqual(["deparsoftEuro", "deparsoftRate", "deparsoftTl"]);
    expect(deparsoftTl({ deparsoftEuro: "1000", deparsoftRate: "50.1234" })).toBe(50123.4);
  });

  it("rounds to kuruş", () => {
    expect(deparsoftTl({ deparsoftEuro: "1234.56", deparsoftRate: "54.68825" })).toBe(67515.93);
  });

  it("shows nothing until both EUR and rate are entered", () => {
    expect(deparsoftTl({ deparsoftEuro: "1000" })).toBeUndefined();
    expect(deparsoftTl({ deparsoftRate: "50" })).toBeUndefined();
  });

  it("feeds the calculated TL into incoming totals", () => {
    const month = { ...emptyMonthState(), fields: { bankAmount: "100000", deparsoftEuro: "2000", deparsoftRate: "50" } };
    const incoming = incomingFromInvoices(month);
    expect(incoming.deparsoftTry).toBe(100000);
    expect(incoming.totalTry).toBe(200000);
    expect(incoming.deparsoftEuro).toBe("2000");
  });

  it("is read-only: computed, never defaulted, ignores a stored value", () => {
    const tl = dekont.fields.find((f) => f.key === "deparsoftTl")!;
    expect(tl.noDefault).toBe(true);
    const month = { ...emptyMonthState(), fields: { deparsoftEuro: "10", deparsoftRate: "40", deparsoftTl: "999" } };
    expect(fieldValue(tl, month, "2026-12", EMPTY_DEFAULTS)).toBe(400);
  });

  it("prints EUR, rate and calculated TL in the summary", () => {
    const month = { ...emptyMonthState(), fields: { deparsoftEuro: "10", deparsoftRate: "40" } };
    const html = buildSummaryHtml(CHECKLISTS.invoices, month, "2026-12", EMPTY_DEFAULTS);
    expect(html).toContain("TL equivalent (calculated): 400");
  });
});

describe("summary", () => {
  it("prints a heading per customer section", () => {
    const html = buildSummaryHtml(CHECKLISTS.invoices, emptyMonthState(), "2026-12", EMPTY_DEFAULTS);
    expect(html.indexOf(">Brainrocket<")).toBeGreaterThan(-1);
    expect(html.indexOf(">Deparsoft<")).toBeGreaterThan(html.indexOf(">Brainrocket<"));
  });
});
