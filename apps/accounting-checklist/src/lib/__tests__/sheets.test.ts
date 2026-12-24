import { beforeEach, describe, expect, it, vi } from "vitest";
import { LEDGER_HEADER } from "@/lib/ledger";

const list = vi.fn();
const create = vi.fn();
const getValues = vi.fn();
const append = vi.fn();

vi.mock("googleapis", () => ({
  google: {
    auth: { OAuth2: class { setCredentials = vi.fn(); } },
    drive: () => ({ files: { list } }),
    sheets: () => ({ spreadsheets: { create, values: { get: getValues, append } } }),
  },
}));

const { appendToLedger, readLedger } = await import("@/lib/sheets");

const entry = {
  date: "2026-11-11", type: "invoice", direction: "expense", category: "other", issuer: "=HYPERLINK(1)",
  documentNo: "1", description: "", amount: "5.10", currency: "TRY", tax: "", messageId: "m1",
} as const;

beforeEach(() => {
  for (const mock of [list, create, getValues, append]) mock.mockReset();
});

describe("ledger spreadsheet", () => {
  it("reading doesn't create a ledger", async () => {
    list.mockResolvedValue({ data: { files: [] } });
    expect(await readLedger("token")).toEqual([]);
    expect(create).not.toHaveBeenCalled();
  });

  it("creates it on the first write and appends without evaluating formulas", async () => {
    list.mockResolvedValue({ data: { files: [] } });
    create.mockResolvedValue({ data: { spreadsheetId: "s1" } });
    expect((await appendToLedger("token", [entry])).url).toContain("/s1");
    expect(append.mock.calls[0]?.[0]).toMatchObject({ spreadsheetId: "s1", valueInputOption: "RAW" });
  });

  it("skips the header and blank rows, and rejects moved columns", async () => {
    list.mockResolvedValue({ data: { files: [{ id: "s1" }] } });
    getValues.mockResolvedValueOnce({ data: { values: [LEDGER_HEADER, [], ["2026-11-11"]] } });
    expect(await readLedger("token")).toHaveLength(1);
    getValues.mockResolvedValueOnce({ data: { values: [[...LEDGER_HEADER].reverse()] } });
    await expect(readLedger("token")).rejects.toThrow("first columns");
  });

  it("refuses to pick between two ledgers", async () => {
    list.mockResolvedValue({ data: { files: [{ id: "a" }, { id: "b" }] } });
    await expect(appendToLedger("token", [entry])).rejects.toThrow("keep one");
    expect(append).not.toHaveBeenCalled();
  });
});
