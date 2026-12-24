import { beforeEach, describe, expect, it, vi } from "vitest";

const get = vi.fn();
const getAttachment = vi.fn();

vi.mock("googleapis", () => ({
  google: {
    auth: { OAuth2: class { setCredentials = vi.fn(); } },
    gmail: () => ({ users: { messages: { get, attachments: { get: getAttachment } } } }),
  },
}));

const { htmlToText, readAttachment, readEmail } = await import("@/lib/gmail-inbox");

const b64 = (data: string | Uint8Array) => Buffer.from(data as string).toString("base64url");

beforeEach(() => {
  get.mockReset();
  getAttachment.mockReset();
});

const message = {
  headers: [
    { name: "From", value: "a@b.example" },
    { name: "Subject", value: "Fatura" },
  ],
  mimeType: "multipart/mixed",
  parts: [
    {
      mimeType: "multipart/alternative",
      parts: [
        {
          partId: "0.0",
          mimeType: "text/plain",
          headers: [{ name: "Content-Type", value: 'text/plain; charset="iso-8859-9"' }],
          body: { data: b64(Uint8Array.from([0xfe, 0xf0, 0xfd])) },
        },
        { partId: "0.1", mimeType: "text/html", body: { data: b64("<p>x</p>") } },
      ],
    },
    { partId: "1", mimeType: "application/pdf", filename: "fatura.pdf", body: { attachmentId: "changes", size: 3 } },
  ],
};

describe("readEmail", () => {
  it("decodes Turkish charsets and lists nested attachments", async () => {
    get.mockResolvedValue({ data: { payload: message } });
    const email = await readEmail("token", "m1");
    expect(email).toMatchObject({ from: "a@b.example", subject: "Fatura", text: "şğı" });
    expect(email.attachments).toEqual([{ partId: "1", filename: "fatura.pdf", mimeType: "application/pdf", size: 3 }]);
  });
});

describe("readAttachment", () => {
  it("downloads by part id", async () => {
    get.mockResolvedValue({ data: { payload: message } });
    getAttachment.mockResolvedValue({ data: { data: b64("abc") } });
    expect((await readAttachment("token", "m1", "1", 10)).data.toString()).toBe("abc");
  });

  it("refuses an oversized file without downloading it", async () => {
    get.mockResolvedValue({ data: { payload: message } });
    await expect(readAttachment("token", "m1", "1", 2)).rejects.toThrow("too large");
    expect(getAttachment).not.toHaveBeenCalled();
  });
});

describe("htmlToText", () => {
  it("keeps table rows apart and drops styles", () => {
    const html = "<style>p{}</style><table><tr><td>KDV</td><td>225,07&nbsp;TL</td></tr><tr><td>Toplam &#304;</td></tr></table>";
    expect(htmlToText(html)).toBe("KDV 225,07 TL\nToplam İ");
  });
});
