import { extractText } from "unpdf";
import type { AttachmentData } from "@/lib/gmail-inbox";

export const MAX_ATTACHMENT_BYTES = 15 * 1024 * 1024;
const MAX_IMAGE_BYTES = 3.5 * 1024 * 1024; // the API's 5 MB limit is on base64

export type AttachmentContent =
  | { kind: "text"; text: string }
  | { kind: "image"; mimeType: string; data: string }
  | { kind: "unreadable"; reason: string };

// Senders often label everything application/octet-stream, so the file's
// first bytes and extension decide, not the declared type.
export async function attachmentContent({ filename, data }: AttachmentData): Promise<AttachmentContent> {
  if (data.subarray(0, 1024).includes("%PDF-")) {
    try {
      const { text } = await extractText(new Uint8Array(data), { mergePages: true });
      if (text.trim()) return { kind: "text", text };
      return { kind: "unreadable", reason: "The PDF has no text; it is probably a scan" };
    } catch (error) {
      return { kind: "unreadable", reason: `The PDF could not be opened: ${error instanceof Error ? error.message : error}` };
    }
  }

  const imageType = data.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))
    ? "image/jpeg"
    : data.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]))
      ? "image/png"
      : null;
  if (imageType) {
    if (data.length > MAX_IMAGE_BYTES) return { kind: "unreadable", reason: "The image is too large" };
    return { kind: "image", mimeType: imageType, data: data.toString("base64") };
  }

  // XML covers e-Fatura / e-Arşiv documents.
  if (/\.(xml|txt|csv|html?)$/i.test(filename)) return { kind: "text", text: data.toString("utf8") };
  return { kind: "unreadable", reason: "Unsupported file type" };
}
