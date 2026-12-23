export interface ImapEmailPayload {
  message_id: string;
  mailbox: string;
  direction: "inbound" | "outbound";
  from_email: string;
  to_emails: string[];
  subject: string;
  text_body: string;
  received_at: string;
  provider_message_id?: string | null;
  internet_message_id?: string | null;
  folder_name?: string | null;
  cc_emails?: string[] | null;
  body_preview?: string | null;
  has_attachments?: boolean | null;
  raw_headers?: Record<string, string> | null;
}

export interface ContactCandidate {
  id: number;
  sales_id: number;
  email_jsonb: Array<{ email: string; type?: string }> | null;
}

export type SharedMailboxMatchResult =
  | { status: "matched"; contact: ContactCandidate }
  | { status: "ambiguous"; matchingSalesIds: number[] }
  | { status: "unmatched" };

export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

export function parseSharedMailboxes(raw?: string | null): Set<string> {
  if (!raw) return new Set();
  return new Set(
    raw
      .split(",")
      .map((entry) => normalizeEmail(entry))
      .filter((entry) => entry.includes("@")),
  );
}

export function isBlockedAddress(
  addresses: string[],
  blocklistPatterns: string[],
): string | null {
  const normalizedPatterns = blocklistPatterns
    .map((pattern) => pattern.trim().toLowerCase())
    .filter(Boolean);

  for (const rawAddress of addresses) {
    const address = normalizeEmail(rawAddress);
    for (const pattern of normalizedPatterns) {
      if (address.includes(pattern)) {
        return pattern;
      }
    }
  }
  return null;
}

export function extractCounterpartyEmails(
  payload: Pick<
    ImapEmailPayload,
    "mailbox" | "direction" | "from_email" | "to_emails"
  >,
): string[] {
  const mailbox = normalizeEmail(payload.mailbox);
  const candidates =
    payload.direction === "inbound" ? [payload.from_email] : payload.to_emails;

  return Array.from(
    new Set(
      candidates
        .map(normalizeEmail)
        .filter((email) => email.includes("@") && email !== mailbox),
    ),
  );
}

/**
 * Matches an email strictly within the mailbox owner's sales_id scope
 * so freelancers never receive notes from another freelancer's contacts.
 */
export function matchContactForSales(
  counterpartyEmails: string[],
  salesId: number,
  contacts: ContactCandidate[],
): ContactCandidate | null {
  const emailSet = new Set(counterpartyEmails.map(normalizeEmail));
  if (emailSet.size === 0) return null;

  for (const contact of contacts) {
    if (contact.sales_id !== salesId) continue;
    const contactEmails = (contact.email_jsonb ?? []).map((entry) =>
      normalizeEmail(entry.email),
    );
    if (contactEmails.some((email) => emailSet.has(email))) {
      return contact;
    }
  }
  return null;
}

/**
 * Safe fallback routing for an approved shared sales mailbox (e.g. dedicated
 * EWU sales inbox). Only attaches a note when ownership is unambiguous across
 * active sales accounts, preventing cross-freelancer leakage.
 */
export function matchContactForSharedMailbox(
  counterpartyEmails: string[],
  contacts: ContactCandidate[],
  activeSalesIds: Set<number>,
  adminSalesIds: Set<number>,
): SharedMailboxMatchResult {
  const emailSet = new Set(counterpartyEmails.map(normalizeEmail));
  if (emailSet.size === 0) return { status: "unmatched" };

  const matches = contacts.filter((contact) => {
    if (!activeSalesIds.has(contact.sales_id)) return false;
    const contactEmails = (contact.email_jsonb ?? []).map((entry) =>
      normalizeEmail(entry.email),
    );
    return contactEmails.some((email) => emailSet.has(email));
  });

  if (matches.length === 0) {
    return { status: "unmatched" };
  }

  const distinctSalesIds = Array.from(
    new Set(matches.map((contact) => contact.sales_id)),
  );
  if (distinctSalesIds.length === 1) {
    return { status: "matched", contact: matches[0] };
  }

  const adminMatches = matches.filter((contact) =>
    adminSalesIds.has(contact.sales_id),
  );
  const distinctAdminIds = Array.from(
    new Set(adminMatches.map((contact) => contact.sales_id)),
  );
  if (distinctAdminIds.length === 1) {
    return { status: "matched", contact: adminMatches[0] };
  }

  return { status: "ambiguous", matchingSalesIds: distinctSalesIds };
}

export function buildBodyPreview(text: string, maxLength = 240): string {
  return String(text ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength);
}

export function formatImapNoteText(
  payload: Pick<
    ImapEmailPayload,
    "direction" | "from_email" | "to_emails" | "subject" | "text_body"
  >,
): string {
  const directionLabel =
    payload.direction === "inbound" ? "E-Mail-Eingang" : "E-Mail-Ausgang";
  const subject = payload.subject?.trim() || "(ohne Betreff)";
  const body = (payload.text_body ?? "").trim().slice(0, 8000);
  const recipients = payload.to_emails.join(", ");
  return [
    `**${directionLabel}: ${subject}**`,
    `Von: ${payload.from_email} | An: ${recipients}`,
    "",
    body,
  ].join("\n");
}
