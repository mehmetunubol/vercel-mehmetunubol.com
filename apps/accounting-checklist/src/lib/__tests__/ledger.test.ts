import { describe, expect, it } from "vitest";
import { fromRow, LEDGER_HEADER, ledgerEntrySchema, splitDuplicates, toRow, type LedgerEntry } from "@/lib/ledger";

const entry: LedgerEntry = {
  date: "2026-11-11",
  type: "invoice",
  direction: "expense",
  category: "electricity",
  issuer: "AYDEM",
  documentNo: "AYD 123",
  description: "Elektrik",
  amount: "1350.45",
  currency: "TRY",
  tax: "",
  messageId: "m1",
};

describe("ledger rows", () => {
  it("round-trips an entry, storing amounts as numbers", () => {
    const row = toRow(entry);
    expect(row).toHaveLength(LEDGER_HEADER.length);
    expect(row[7]).toBe(1350.45);
    expect(fromRow(row)).toEqual(entry);
  });

  it("reads a hand-edited, shortened row without throwing", () => {
    expect(fromRow(["2026-11-01", "invoice", "", "", "X", "", "", "about 5"])).toMatchObject({ amount: "about 5", messageId: "" });
  });

  it("rejects ambiguous or localised amounts", () => {
    for (const amount of ["1.350,45", "1.350", "1350,45", "-5"]) {
      expect(ledgerEntrySchema.safeParse({ ...entry, amount }).success).toBe(false);
    }
  });
});

describe("splitDuplicates", () => {
  it("matches the same document across emails and spacing", () => {
    const { fresh, duplicates } = splitDuplicates([entry], [{ ...entry, documentNo: "ayd123", messageId: "m2" }]);
    expect(fresh).toEqual([]);
    expect(duplicates).toHaveLength(1);
  });

  it("keeps different totals and numberless documents from other emails", () => {
    const numberless = { ...entry, documentNo: "" };
    const { fresh } = splitDuplicates([entry, numberless], [
      { ...entry, amount: "10" },
      { ...numberless, messageId: "m2" },
    ]);
    expect(fresh).toHaveLength(2);
  });

  it("finds duplicates within one batch", () => {
    expect(splitDuplicates([], [entry, entry]).fresh).toHaveLength(1);
  });
});
