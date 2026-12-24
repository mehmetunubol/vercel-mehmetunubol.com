import { google, type gmail_v1 } from "googleapis";

// Read-only access to the mailbox (gmail.readonly). Drafts are in gmail.ts.

export type EmailSummary = { id: string; from: string; subject: string; date: string; snippet: string };
export type EmailAttachment = { partId: string; filename: string; mimeType: string; size: number };
export type Email = Omit<EmailSummary, "snippet"> & { text: string; attachments: EmailAttachment[] };
export type AttachmentData = { filename: string; mimeType: string; data: Buffer };

type Part = gmail_v1.Schema$MessagePart;

function gmailClient(accessToken: string): gmail_v1.Gmail {
  const auth = new google.auth.OAuth2();
  auth.setCredentials({ access_token: accessToken });
  return google.gmail({ version: "v1", auth });
}

function header(part: Part | undefined, name: string): string {
  return part?.headers?.find((h) => h.name?.toLowerCase() === name)?.value ?? "";
}

function allParts(part: Part | undefined): Part[] {
  return part ? [part, ...(part.parts ?? []).flatMap(allParts)] : [];
}

// Turkish senders still use windows-1254 and iso-8859-9.
function decodeText(data: Buffer, contentType: string): string {
  const charset = /charset="?([^\s";]+)/i.exec(contentType)?.[1] ?? "utf-8";
  try {
    return new TextDecoder(charset).decode(data);
  } catch {
    return new TextDecoder().decode(data);
  }
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

export function htmlToText(html: string): string {
  return html
    .replace(/<!--[\s\S]*?-->|<(style|script|head)\b[\s\S]*?<\/\1\s*>/gi, "")
    .replace(/\s+/g, " ")
    .replace(/<br\b[^>]*>|<\/(p|div|tr|li|h[1-6]|table)\s*>/gi, "\n")
    .replace(/<\/t[dh]\s*>/gi, " ")
    .replace(/<[^>]+>/g, "")
    .replace(/&(?:#x([\da-f]{1,6})|#(\d{1,7})|(\w+));/gi, (entity, hex?: string, dec?: string, name?: string) => {
      if (name) return ENTITIES[name.toLowerCase()] ?? entity;
      const code = hex ? parseInt(hex, 16) : Number(dec);
      return code <= 0x10ffff ? String.fromCodePoint(code) : entity;
    })
    .replace(/[^\S\n]+/g, " ")
    .replace(/ ?\n[\s]*/g, "\n")
    .trim();
}

export async function searchEmails(
  accessToken: string,
  query: string,
  maxResults: number,
  pageToken?: string,
): Promise<{ emails: EmailSummary[]; nextPageToken?: string }> {
  const { messages } = gmailClient(accessToken).users;
  const list = await messages.list({ userId: "me", q: query, maxResults, pageToken });
  const emails = await Promise.all(
    (list.data.messages ?? []).flatMap(({ id }) => (id ? [id] : [])).map(async (id): Promise<EmailSummary> => {
      const { data } = await messages.get({
        userId: "me",
        id,
        format: "metadata",
        metadataHeaders: ["From", "Subject", "Date"],
      });
      return {
        id,
        from: header(data.payload, "from"),
        subject: header(data.payload, "subject"),
        date: header(data.payload, "date"),
        snippet: htmlToText(data.snippet ?? ""),
      };
    }),
  );
  return { emails, nextPageToken: list.data.nextPageToken ?? undefined };
}

async function partData(gmail: gmail_v1.Gmail, messageId: string, part: Part): Promise<Buffer> {
  if (part.body?.data) return Buffer.from(part.body.data, "base64url");
  if (!part.body?.attachmentId) return Buffer.alloc(0);
  const res = await gmail.users.messages.attachments.get({ userId: "me", messageId, id: part.body.attachmentId });
  return Buffer.from(res.data.data ?? "", "base64url");
}

export async function readEmail(accessToken: string, id: string): Promise<Email> {
  const gmail = gmailClient(accessToken);
  const { payload } = (await gmail.users.messages.get({ userId: "me", id, format: "full" })).data;
  const parts = allParts(payload);

  const readParts = async (mimeType: string) => {
    const matching = parts.filter((p) => p.mimeType === mimeType && !p.filename);
    const texts = await Promise.all(
      matching.map(async (p) => decodeText(await partData(gmail, id, p), header(p, "content-type"))),
    );
    return texts.join("\n").trim();
  };
  const plain = await readParts("text/plain");
  const html = htmlToText(await readParts("text/html"));

  return {
    id,
    from: header(payload, "from"),
    subject: header(payload, "subject"),
    date: header(payload, "date"),
    // The longer one: many senders put "view this in a browser" in the plain
    // part and the actual invoice only in the HTML.
    text: html.length > plain.length ? html : plain,
    attachments: parts.flatMap((p) =>
      p.filename && p.partId
        ? [{ partId: p.partId, filename: p.filename, mimeType: p.mimeType ?? "", size: p.body?.size ?? 0 }]
        : [],
    ),
  };
}

// Addressed by part id: Gmail's attachment ids change on every fetch.
export async function readAttachment(
  accessToken: string,
  messageId: string,
  partId: string,
  maxBytes: number,
): Promise<AttachmentData> {
  const gmail = gmailClient(accessToken);
  const { payload } = (await gmail.users.messages.get({ userId: "me", id: messageId, format: "full" })).data;
  const part = allParts(payload).find((p) => p.partId === partId && p.filename);
  if (!part) throw new Error(`Email ${messageId} has no attachment with part id ${partId}`);
  if ((part.body?.size ?? 0) > maxBytes) throw new Error(`${part.filename} is too large to read`);
  return { filename: part.filename ?? "", mimeType: part.mimeType ?? "", data: await partData(gmail, messageId, part) };
}
