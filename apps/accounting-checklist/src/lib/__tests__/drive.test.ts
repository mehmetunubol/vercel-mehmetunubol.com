import { describe, expect, it, vi, beforeEach } from "vitest";

const filesList = vi.fn();
const filesCreate = vi.fn();
const filesUpdate = vi.fn();
const filesGet = vi.fn();
const filesDelete = vi.fn();

vi.mock("googleapis", () => ({
  google: {
    auth: {
      OAuth2: class {
        setCredentials = vi.fn();
      },
    },
    drive: vi.fn().mockImplementation(() => ({
      files: {
        list: filesList,
        create: filesCreate,
        update: filesUpdate,
        get: filesGet,
        delete: filesDelete,
      },
    })),
  },
}));

const { downloadFile, getOrCreateChecklistFolder, readState, writeState } = await import("@/lib/drive");

beforeEach(() => {
  filesList.mockReset();
  filesCreate.mockReset();
  filesUpdate.mockReset();
  filesGet.mockReset();
  filesDelete.mockReset();
});

describe("getOrCreateChecklistFolder", () => {
  it("returns the existing nested folder id when both parent and child exist", async () => {
    filesList
      .mockResolvedValueOnce({ data: { files: [{ id: "parent-id", isAppAuthorized: true }] } })
      .mockResolvedValueOnce({ data: { files: [{ id: "child-id", isAppAuthorized: true }] } });
    const id = await getOrCreateChecklistFolder("token", "invoices");
    expect(id).toBe("child-id");
    expect(filesCreate).not.toHaveBeenCalled();
  });

  it("creates parent and child folders when neither exist", async () => {
    filesList.mockResolvedValue({ data: { files: [] } });
    filesCreate
      .mockResolvedValueOnce({ data: { id: "parent-id", isAppAuthorized: true } })
      .mockResolvedValueOnce({ data: { id: "child-id", isAppAuthorized: true } });
    const id = await getOrCreateChecklistFolder("token", "payments");
    expect(id).toBe("child-id");
    expect(filesCreate).toHaveBeenCalledTimes(2);
  });
});

describe("state round-trip", () => {
  it("readState returns EMPTY_STATE when state.json doesn't exist yet", async () => {
    filesList.mockResolvedValue({ data: { files: [] } });
    const state = await readState("token", "root-id");
    expect(state).toEqual({ months: {} });
  });

  it("readState parses an existing state.json", async () => {
    filesList.mockResolvedValue({ data: { files: [{ id: "state-id", isAppAuthorized: true }] } });
    filesGet.mockResolvedValue({ data: { months: { "2026-07": { items: { "1": true }, fields: {}, files: [] } } } });
    const state = await readState("token", "root-id");
    expect(state.months["2026-07"]?.items["1"]).toBe(true);
  });

  it("writeState creates state.json when missing", async () => {
    filesList.mockResolvedValue({ data: { files: [] } });
    filesCreate.mockResolvedValue({ data: { id: "state-id", isAppAuthorized: true } });
    await writeState("token", "root-id", { months: {} });
    expect(filesCreate).toHaveBeenCalledOnce();
    expect(filesUpdate).not.toHaveBeenCalled();
  });

  it("writeState updates existing state.json", async () => {
    filesList.mockResolvedValue({ data: { files: [{ id: "state-id", isAppAuthorized: true }] } });
    await writeState("token", "root-id", { months: {} });
    expect(filesUpdate).toHaveBeenCalledOnce();
    expect(filesCreate).not.toHaveBeenCalled();
  });
});

describe("downloadFile", () => {
  it("skips the media download when metadata says the file won't fit", async () => {
    filesGet.mockResolvedValueOnce({ data: { mimeType: "application/pdf", size: "5000" } });
    const result = await downloadFile("token", "file-id", 1000);
    expect(result).toEqual({ kind: "too_large", size: 5000 });
    expect(filesGet).toHaveBeenCalledTimes(1);
  });

  it("downloads files that fit", async () => {
    filesGet
      .mockResolvedValueOnce({ data: { mimeType: "application/pdf", size: "3" } })
      .mockResolvedValueOnce({ data: new Uint8Array([1, 2, 3]).buffer });
    const result = await downloadFile("token", "file-id", 1000);
    expect(result.kind).toBe("downloaded");
    if (result.kind === "downloaded") {
      expect(result.size).toBe(3);
      expect(result.mimeType).toBe("application/pdf");
    }
  });

  it("re-checks the real size when metadata has none", async () => {
    filesGet
      .mockResolvedValueOnce({ data: { mimeType: "image/heic" } })
      .mockResolvedValueOnce({ data: new Uint8Array(10).buffer });
    expect(await downloadFile("token", "file-id", 5)).toEqual({ kind: "too_large", size: 10 });
  });
});

describe("only this app's own files count (drive.readonly sees others too)", () => {
  const appFile = { id: "app-state", modifiedTime: "2026-12-15T22:23:53Z", isAppAuthorized: true };
  const otherToolsFile = { id: "automation-state", modifiedTime: "2026-12-20T00:00:00Z", isAppAuthorized: false };

  it("reads the app's state.json and never touches one another tool wrote", async () => {
    // The automation's file is even newer — it must still be ignored.
    filesList.mockResolvedValue({ data: { files: [otherToolsFile, appFile] } });
    filesGet.mockResolvedValue({ data: { months: { "2026-12": { items: { "1": true }, fields: {}, files: [] } } } });
    const state = await readState("token", "payments-folder");
    expect(filesGet).toHaveBeenCalledWith(expect.objectContaining({ fileId: "app-state" }), expect.anything());
    expect(filesDelete).not.toHaveBeenCalled();
    expect(state.months["2026-12"]?.items["1"]).toBe(true);
  });

  it("writes to the app's own file, not the other tool's", async () => {
    filesList.mockResolvedValue({ data: { files: [otherToolsFile, appFile] } });
    await writeState("token", "payments-folder", { months: {} });
    expect(filesUpdate).toHaveBeenCalledWith(expect.objectContaining({ fileId: "app-state" }));
    expect(filesCreate).not.toHaveBeenCalled();
  });

  it("still loads when cleaning up a real duplicate fails", async () => {
    filesList.mockResolvedValue({ data: { files: [appFile, { ...appFile, id: "app-dup", modifiedTime: "2026-12-01T00:00:00Z" }] } });
    filesDelete.mockRejectedValue(Object.assign(new Error("forbidden"), { code: 403 }));
    filesGet.mockResolvedValue({ data: { months: {} } });
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(readState("token", "payments-folder")).resolves.toEqual({ months: {} });
    expect(filesDelete).toHaveBeenCalledWith({ fileId: "app-dup" });
    errors.mockRestore();
  });

  it("ignores a same-named folder another tool made", async () => {
    filesList
      .mockResolvedValueOnce({ data: { files: [{ id: "someone-elses", isAppAuthorized: false }, { id: "parent-id", isAppAuthorized: true }] } })
      .mockResolvedValueOnce({ data: { files: [{ id: "child-id", isAppAuthorized: true }] } });
    expect(await getOrCreateChecklistFolder("token", "payments")).toBe("child-id");
    expect(filesList.mock.calls[1]![0].q).toContain("'parent-id' in parents");
  });
});
