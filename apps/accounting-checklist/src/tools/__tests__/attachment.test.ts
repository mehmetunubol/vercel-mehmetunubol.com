import { describe, expect, it } from "vitest";
import { attachmentContent } from "../attachment";

function pdf(content: string): Buffer {
  const objects = [
    "<</Type/Catalog/Pages 2 0 R>>",
    "<</Type/Pages/Kids[3 0 R]/Count 1>>",
    "<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 300]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>",
    `<</Length ${content.length}>>stream\n${content}\nendstream`,
    "<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>",
  ];
  const body = objects.map((o, i) => `${i + 1} 0 obj${o}endobj\n`).join("");
  return Buffer.from(`%PDF-1.4\n${body}trailer<</Root 1 0 R/Size 6>>\n%%EOF`);
}

const file = (filename: string, data: Buffer) => ({ filename, mimeType: "application/octet-stream", data });

describe("attachmentContent", () => {
  it("extracts PDF text whatever the declared type", async () => {
    const data = pdf("BT /F1 12 Tf 10 100 Td (Toplam 1.350,45 TL) Tj ET");
    expect(await attachmentContent(file("fatura", data))).toEqual({ kind: "text", text: "Toplam 1.350,45 TL" });
  });

  it("says when a PDF has no text or is damaged", async () => {
    expect(await attachmentContent(file("a.pdf", pdf("")))).toMatchObject({ kind: "unreadable" });
    expect(await attachmentContent(file("a.pdf", Buffer.from("%PDF-garbage")))).toMatchObject({ kind: "unreadable" });
  });

  it("returns images and XML, and refuses other files", async () => {
    expect(await attachmentContent(file("x", Buffer.from([0x89, 0x50, 0x4e, 0x47])))).toMatchObject({ mimeType: "image/png" });
    expect(await attachmentContent(file("e.XML", Buffer.from("<a/>")))).toEqual({ kind: "text", text: "<a/>" });
    expect(await attachmentContent(file("a.zip", Buffer.from("PK")))).toMatchObject({ kind: "unreadable" });
  });
});
