import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { supabaseAdmin } from "../_shared/supabaseAdmin.ts";
import {
  buildBodyPreview,
  extractCounterpartyEmails,
  formatImapNoteText,
  isBlockedAddress,
  matchContactForSales,
  matchContactForSharedMailbox,
  normalizeEmail,
  parseSharedMailboxes,
  type ContactCandidate,
  type ImapEmailPayload,
} from "./matcher.ts";

const SHARED_SECRET = Deno.env.get("IMAP_SYNC_SHARED_SECRET");
const SHARED_MAILBOXES = parseSharedMailboxes(
  Deno.env.get("IMAP_SHARED_MAILBOXES"),
);

const jsonResponse = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });

function isMissingRelation(error: { code?: string } | null | undefined): boolean {
  return error?.code === "42P01" || error?.code === "PGRST205";
}

async function persistEmailMessage(params: {
  mailboxId: number | null;
  mailbox: string;
  payload: ImapEmailPayload;
  receivedAt: string;
  matchStatus: "matched" | "unmatched" | "blocked";
  matchedBy: string | null;
  matchedContactId: number | null;
  contactNoteId: number | null;
  salesId: number | null;
}) {
  const providerMessageId =
    params.payload.provider_message_id?.trim() || params.payload.message_id;
  const textBody = (params.payload.text_body ?? "").slice(0, 12_000);
  const bodyPreview =
    params.payload.body_preview?.trim() || buildBodyPreview(textBody);

  const { error } = await supabaseAdmin.from("email_messages").upsert(
    {
      mailbox_id: params.mailboxId,
      mailbox: params.mailbox,
      provider_message_id: providerMessageId,
      internet_message_id:
        params.payload.internet_message_id?.trim() || params.payload.message_id,
      folder_name: params.payload.folder_name?.trim() || "INBOX",
      direction: params.payload.direction ?? "inbound",
      from_email: params.payload.from_email,
      to_emails: params.payload.to_emails ?? [],
      cc_emails: params.payload.cc_emails ?? [],
      subject: params.payload.subject ?? "",
      body_text: textBody,
      body_preview: bodyPreview,
      received_at: params.receivedAt,
      matched_contact_id: params.matchedContactId,
      contact_note_id: params.contactNoteId,
      sales_id: params.salesId,
      match_status: params.matchStatus,
      matched_by: params.matchedBy,
      has_attachments: Boolean(params.payload.has_attachments),
      raw_headers: params.payload.raw_headers ?? {},
    },
    { onConflict: "mailbox,provider_message_id" },
  );

  if (error && !isMissingRelation(error)) {
    console.error("[imap_sync] failed to persist email_messages row:", error.message);
  }
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") {
    return jsonResponse({ error: "Method Not Allowed" }, 405);
  }

  if (!SHARED_SECRET) {
    return jsonResponse(
      { error: "IMAP_SYNC_SHARED_SECRET is not configured" },
      503,
    );
  }

  const authHeader = req.headers.get("Authorization");
  if (authHeader !== `Bearer ${SHARED_SECRET}`) {
    return jsonResponse({ error: "Unauthorized" }, 401);
  }

  let payload: ImapEmailPayload;
  try {
    payload = await req.json();
  } catch {
    return jsonResponse({ error: "Invalid JSON payload" }, 400);
  }

  if (!payload.message_id || !payload.mailbox || !payload.from_email) {
    return jsonResponse(
      { error: "message_id, mailbox and from_email are required" },
      400,
    );
  }

  const receivedAt = payload.received_at ?? new Date().toISOString();

  // 1. Deduplication by Message-ID
  const { data: existingLog } = await supabaseAdmin
    .from("email_sync_logs")
    .select("id, status")
    .eq("message_id", payload.message_id)
    .maybeSingle();

  if (existingLog) {
    return jsonResponse({ status: "duplicate", log_id: existingLog.id });
  }

  const mailbox = normalizeEmail(payload.mailbox);

  // 2. Load optional mailbox registry record (CDS concept)
  let mailboxRecord: {
    id: number;
    owner_sales_id: number | null;
    is_shared: boolean;
    status: string;
  } | null = null;
  const { data: mbData, error: mbError } = await supabaseAdmin
    .from("mailboxes")
    .select("id, owner_sales_id, is_shared, status")
    .eq("email_address", mailbox)
    .maybeSingle();

  if (!mbError && mbData) {
    mailboxRecord = mbData;
  }

  // 3. Resolve active mailbox owner (primary/secondary_emails/mailbox registry) or shared mailbox
  const { data: salesRows, error: salesError } = await supabaseAdmin
    .from("sales")
    .select("id, email, secondary_emails, administrator, disabled")
    .eq("disabled", false);

  if (salesError) {
    return jsonResponse({ error: "Failed to load sales profiles" }, 500);
  }

  const activeSales = salesRows ?? [];
  const ownerSale =
    (mailboxRecord?.owner_sales_id != null
      ? activeSales.find((sale) => Number(sale.id) === Number(mailboxRecord?.owner_sales_id))
      : undefined) ??
    activeSales.find((sale) => {
      const emails = [
        sale.email,
        ...(Array.isArray(sale.secondary_emails) ? sale.secondary_emails : []),
      ].map((e: string) => normalizeEmail(e));
      return emails.includes(mailbox);
    });

  const isSharedMailbox =
    !ownerSale && (SHARED_MAILBOXES.has(mailbox) || Boolean(mailboxRecord?.is_shared));
  if (!ownerSale && !isSharedMailbox && !mailboxRecord) {
    return jsonResponse(
      { status: "ignored", reason: "no_active_sales_for_mailbox" },
      202,
    );
  }

  // 4. Check blocklist
  const { data: blocklistRows } = await supabaseAdmin
    .from("email_sync_blocklist")
    .select("pattern");
  const patterns = (blocklistRows ?? []).map((r) => r.pattern);
  const counterpartyEmails = extractCounterpartyEmails(payload);
  const blockedPattern = isBlockedAddress(counterpartyEmails, patterns);

  if (blockedPattern) {
    await persistEmailMessage({
      mailboxId: mailboxRecord?.id ?? null,
      mailbox,
      payload,
      receivedAt,
      matchStatus: "blocked",
      matchedBy: `blocklist:${blockedPattern}`,
      matchedContactId: null,
      contactNoteId: null,
      salesId: ownerSale?.id ?? null,
    });

    await supabaseAdmin.from("email_sync_logs").insert({
      message_id: payload.message_id,
      mailbox,
      direction: payload.direction ?? "inbound",
      from_email: payload.from_email,
      to_emails: payload.to_emails ?? [],
      subject: payload.subject ?? null,
      received_at: receivedAt,
      sales_id: ownerSale?.id ?? null,
      status: "blocked",
      error_message: `Blocked by pattern: ${blockedPattern}`,
    });
    return jsonResponse({ status: "blocked", pattern: blockedPattern });
  }

  // 5. Match contact strictly within ownerSale.id or safely via shared mailbox fallback
  let matchedContact: ContactCandidate | null = null;
  let targetSalesId: number | null = ownerSale?.id ?? null;
  let unmatchedReason: string | null = null;
  let matchedBy: string | null = null;

  if (ownerSale) {
    const { data: contacts, error: contactsError } = await supabaseAdmin
      .from("contacts")
      .select("id, sales_id, email_jsonb")
      .eq("sales_id", ownerSale.id);

    if (contactsError) {
      return jsonResponse({ error: "Failed to query contacts" }, 500);
    }

    matchedContact = matchContactForSales(
      counterpartyEmails,
      ownerSale.id,
      (contacts ?? []) as ContactCandidate[],
    );
    if (matchedContact) {
      matchedBy = "contact_email";
    }
  } else {
    const { data: contacts, error: contactsError } = await supabaseAdmin
      .from("contacts")
      .select("id, sales_id, email_jsonb");

    if (contactsError) {
      return jsonResponse({ error: "Failed to query contacts" }, 500);
    }

    const activeSalesIds = new Set(activeSales.map((s) => Number(s.id)));
    const adminSalesIds = new Set(
      activeSales.filter((s) => s.administrator).map((s) => Number(s.id)),
    );
    const sharedResult = matchContactForSharedMailbox(
      counterpartyEmails,
      (contacts ?? []) as ContactCandidate[],
      activeSalesIds,
      adminSalesIds,
    );

    if (sharedResult.status === "matched") {
      matchedContact = sharedResult.contact;
      targetSalesId = sharedResult.contact.sales_id;
      matchedBy = "shared_mailbox_contact_email";
    } else if (sharedResult.status === "ambiguous") {
      unmatchedReason = "ambiguous_shared_mailbox";
    }
  }

  if (!matchedContact || targetSalesId == null) {
    await persistEmailMessage({
      mailboxId: mailboxRecord?.id ?? null,
      mailbox,
      payload,
      receivedAt,
      matchStatus: "unmatched",
      matchedBy: unmatchedReason,
      matchedContactId: null,
      contactNoteId: null,
      salesId: targetSalesId,
    });

    await supabaseAdmin.from("email_sync_logs").insert({
      message_id: payload.message_id,
      mailbox,
      direction: payload.direction ?? "inbound",
      from_email: payload.from_email,
      to_emails: payload.to_emails ?? [],
      subject: payload.subject ?? null,
      received_at: receivedAt,
      sales_id: targetSalesId,
      status: "unmatched",
      error_message: unmatchedReason,
    });
    return jsonResponse({
      status: "unmatched",
      ...(unmatchedReason ? { reason: unmatchedReason } : {}),
    });
  }

  // 6. Create contact_note
  const noteText = formatImapNoteText(payload);
  const { data: createdNote, error: noteError } = await supabaseAdmin
    .from("contact_notes")
    .insert({
      contact_id: matchedContact.id,
      sales_id: targetSalesId,
      text: noteText,
      date: receivedAt,
    })
    .select("id")
    .single();

  if (noteError || !createdNote) {
    return jsonResponse({ error: "Failed to create contact note" }, 500);
  }

  await persistEmailMessage({
    mailboxId: mailboxRecord?.id ?? null,
    mailbox,
    payload,
    receivedAt,
    matchStatus: "matched",
    matchedBy,
    matchedContactId: matchedContact.id,
    contactNoteId: createdNote.id,
    salesId: targetSalesId,
  });

  await supabaseAdmin.from("email_sync_logs").insert({
    message_id: payload.message_id,
    mailbox,
    direction: payload.direction ?? "inbound",
    from_email: payload.from_email,
    to_emails: payload.to_emails ?? [],
    subject: payload.subject ?? null,
    received_at: receivedAt,
    matched_contact_id: matchedContact.id,
    contact_note_id: createdNote.id,
    sales_id: targetSalesId,
    status: "matched",
  });

  return jsonResponse({
    status: "matched",
    contact_id: matchedContact.id,
    contact_note_id: createdNote.id,
    sales_id: targetSalesId,
  });
});
