import {
  buildBodyPreview,
  canonicalizeEmailTypo,
  extractEmailDomain,
  normalizeEmail,
  type ImapEmailPayload,
} from "../imap_sync/matcher.ts";

export const CONTACT_BACKFILL_VERSION = "2026-12-28-v1";

export interface GraphRecipient {
  emailAddress?: {
    address?: string;
    name?: string;
  };
}

export interface GraphMessage {
  id: string;
  internetMessageId?: string | null;
  subject?: string | null;
  bodyPreview?: string | null;
  body?: {
    contentType?: string;
    content?: string;
  } | null;
  from?: GraphRecipient | null;
  toRecipients?: GraphRecipient[] | null;
  ccRecipients?: GraphRecipient[] | null;
  receivedDateTime?: string | null;
  sentDateTime?: string | null;
  hasAttachments?: boolean | null;
  conversationId?: string | null;
}

export interface GraphMailboxCursor {
  inbox_since?: string;
  sentitems_since?: string;
  contact_backfill_version?: string;
  contact_backfill_at?: string;
  [key: string]: unknown;
}

const GRAPH_MESSAGE_SELECT = [
  "id",
  "internetMessageId",
  "subject",
  "bodyPreview",
  "body",
  "from",
  "toRecipients",
  "ccRecipients",
  "receivedDateTime",
  "sentDateTime",
  "hasAttachments",
  "conversationId",
].join(",");

export function stripHtmlToText(html: string): string {
  return String(html ?? "")
    .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|tr|h[1-6])>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * Computes the safe lower bound timestamp for Microsoft Graph message sync so
 * we never accidentally ingest years of historical @karriere.haus emails.
 */
export function computeSafeGraphSince(params: {
  cursorSince?: string | null;
  initialLookbackDays?: number;
  now?: Date;
}): string {
  if (params.cursorSince) {
    const parsed = Date.parse(params.cursorSince);
    if (Number.isFinite(parsed)) {
      return new Date(parsed).toISOString();
    }
  }

  const nowMs = (params.now ?? new Date()).getTime();
  const clampedDays = Math.min(
    90,
    Math.max(0, Number(params.initialLookbackDays ?? 0)),
  );
  return new Date(nowMs - clampedDays * 86_400_000).toISOString();
}

export function buildGraphMessagesUrl(params: {
  mailbox: string;
  folder: "inbox" | "sentitems";
  sinceIso: string;
  top?: number;
}): string {
  const safeMailbox = encodeURIComponent(normalizeEmail(params.mailbox));
  const top = Math.min(100, Math.max(1, Number(params.top ?? 50)));
  const dateField =
    params.folder === "sentitems" ? "sentDateTime" : "receivedDateTime";

  const filter = encodeURIComponent(`${dateField} gt ${params.sinceIso}`);
  const orderBy = encodeURIComponent(`${dateField} asc`);

  return `https://graph.microsoft.com/v1.0/users/${safeMailbox}/mailFolders/${params.folder}/messages?$select=${GRAPH_MESSAGE_SELECT}&$filter=${filter}&$orderby=${orderBy}&$top=${top}`;
}

export function chunkSearchTerms(terms: string[], batchSize = 6): string[][] {
  const cleaned = terms.map((t) => t.trim().toLowerCase()).filter(Boolean);
  const batches: string[][] = [];
  for (let i = 0; i < cleaned.length; i += batchSize) {
    batches.push(cleaned.slice(i, i + batchSize));
  }
  return batches;
}

export function buildGraphSearchUrl(params: {
  mailbox: string;
  folder: "inbox" | "sentitems";
  terms: string[];
  top?: number;
}): string {
  const safeMailbox = encodeURIComponent(normalizeEmail(params.mailbox));
  const top = Math.min(100, Math.max(1, Number(params.top ?? 50)));
  const kqlInner =
    params.terms.length === 1
      ? params.terms[0].replace(/"/g, "")
      : params.terms.map((t) => `\\"${t.replace(/"/g, "")}\\"`).join(" OR ");
  const searchExpr = encodeURIComponent(`"${kqlInner}"`);

  return `https://graph.microsoft.com/v1.0/users/${safeMailbox}/mailFolders/${params.folder}/messages?$select=${GRAPH_MESSAGE_SELECT}&$search=${searchExpr}&$top=${top}`;
}

function collectRecipients(list?: GraphRecipient[] | null): string[] {
  if (!Array.isArray(list)) return [];
  return Array.from(
    new Set(
      list
        .map((r) => normalizeEmail(String(r?.emailAddress?.address ?? "")))
        .filter((email) => email.includes("@")),
    ),
  );
}

export function matchesGraphMessageTargets(
  msg: GraphMessage,
  targets: { domains: string[]; exactEmails: string[] },
): boolean {
  const exactSet = new Set(targets.exactEmails.map(canonicalizeEmailTypo));
  const participants = [
    normalizeEmail(String(msg.from?.emailAddress?.address ?? "")),
    ...collectRecipients(msg.toRecipients),
    ...collectRecipients(msg.ccRecipients),
  ].filter((email) => email.includes("@"));

  for (const addr of participants) {
    if (exactSet.has(canonicalizeEmailTypo(addr))) return true;
    const dom = extractEmailDomain(addr);
    if (!dom) continue;
    for (const targetDom of targets.domains) {
      if (dom === targetDom || dom.endsWith(`.${targetDom}`)) {
        return true;
      }
    }
  }
  return false;
}

export function normalizeGraphMessage(
  msg: GraphMessage,
  mailbox: string,
  folder: "inbox" | "sentitems",
): ImapEmailPayload {
  const normalizedMailbox = normalizeEmail(mailbox);
  const direction = folder === "sentitems" ? "outbound" : "inbound";
  const fromEmail =
    normalizeEmail(String(msg.from?.emailAddress?.address ?? "")) ||
    normalizedMailbox;
  const toEmails = collectRecipients(msg.toRecipients);
  const ccEmails = collectRecipients(msg.ccRecipients);
  const combinedTo = Array.from(new Set([...toEmails, ...ccEmails]));
  const rawBody = msg.body?.content ?? msg.bodyPreview ?? "";
  const isHtml = String(msg.body?.contentType ?? "").toLowerCase() === "html";
  const textBody = (isHtml ? stripHtmlToText(rawBody) : String(rawBody)).slice(
    0,
    12_000,
  );
  const messageId =
    msg.internetMessageId?.trim() || `<graph-${msg.id}@${normalizedMailbox}>`;
  const receivedAt =
    (folder === "sentitems" ? msg.sentDateTime : msg.receivedDateTime) ||
    msg.receivedDateTime ||
    msg.sentDateTime ||
    new Date().toISOString();

  return {
    message_id: messageId,
    provider_message_id: `graph:${folder}:${msg.id}`,
    internet_message_id: msg.internetMessageId?.trim() || null,
    folder_name: folder === "sentitems" ? "Sent Items" : "INBOX",
    mailbox: normalizedMailbox,
    direction,
    from_email: fromEmail,
    to_emails: combinedTo,
    cc_emails: ccEmails,
    subject: msg.subject ?? "",
    text_body: textBody,
    body_preview: msg.bodyPreview?.trim() || buildBodyPreview(textBody),
    has_attachments: Boolean(msg.hasAttachments),
    raw_headers: {
      "message-id": messageId,
      ...(msg.conversationId ? { "conversation-id": msg.conversationId } : {}),
    },
    received_at: receivedAt,
  };
}
