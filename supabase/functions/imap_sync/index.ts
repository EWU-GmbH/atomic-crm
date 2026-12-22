import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { supabaseAdmin } from "../_shared/supabaseAdmin.ts";
import {
  extractCounterpartyEmails,
  formatImapNoteText,
  isBlockedAddress,
  matchContactForSales,
  normalizeEmail,
  type ContactCandidate,
  type ImapEmailPayload,
} from "./matcher.ts";

const SHARED_SECRET = Deno.env.get("IMAP_SYNC_SHARED_SECRET");

const jsonResponse = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });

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

  // 2. Resolve active mailbox owner (primary or secondary_emails)
  const { data: salesRows, error: salesError } = await supabaseAdmin
    .from("sales")
    .select("id, email, secondary_emails, disabled")
    .eq("disabled", false);

  if (salesError) {
    return jsonResponse({ error: "Failed to load sales profiles" }, 500);
  }

  const ownerSale = (salesRows ?? []).find((sale) => {
    const emails = [
      sale.email,
      ...(Array.isArray(sale.secondary_emails) ? sale.secondary_emails : []),
    ].map((e: string) => normalizeEmail(e));
    return emails.includes(mailbox);
  });

  if (!ownerSale) {
    return jsonResponse(
      { status: "ignored", reason: "no_active_sales_for_mailbox" },
      202,
    );
  }

  // 3. Check blocklist
  const { data: blocklistRows } = await supabaseAdmin
    .from("email_sync_blocklist")
    .select("pattern");
  const patterns = (blocklistRows ?? []).map((r) => r.pattern);
  const counterpartyEmails = extractCounterpartyEmails(payload);
  const blockedPattern = isBlockedAddress(counterpartyEmails, patterns);

  if (blockedPattern) {
    await supabaseAdmin.from("email_sync_logs").insert({
      message_id: payload.message_id,
      mailbox,
      direction: payload.direction ?? "inbound",
      from_email: payload.from_email,
      to_emails: payload.to_emails ?? [],
      subject: payload.subject ?? null,
      received_at: payload.received_at ?? new Date().toISOString(),
      sales_id: ownerSale.id,
      status: "blocked",
      error_message: `Blocked by pattern: ${blockedPattern}`,
    });
    return jsonResponse({ status: "blocked", pattern: blockedPattern });
  }

  // 4. Match contact strictly within ownerSale.id
  const { data: contacts, error: contactsError } = await supabaseAdmin
    .from("contacts")
    .select("id, sales_id, email_jsonb")
    .eq("sales_id", ownerSale.id);

  if (contactsError) {
    return jsonResponse({ error: "Failed to query contacts" }, 500);
  }

  const matchedContact = matchContactForSales(
    counterpartyEmails,
    ownerSale.id,
    (contacts ?? []) as ContactCandidate[],
  );

  if (!matchedContact) {
    await supabaseAdmin.from("email_sync_logs").insert({
      message_id: payload.message_id,
      mailbox,
      direction: payload.direction ?? "inbound",
      from_email: payload.from_email,
      to_emails: payload.to_emails ?? [],
      subject: payload.subject ?? null,
      received_at: payload.received_at ?? new Date().toISOString(),
      sales_id: ownerSale.id,
      status: "unmatched",
    });
    return jsonResponse({ status: "unmatched" });
  }

  // 5. Create contact_note
  const noteText = formatImapNoteText(payload);
  const { data: createdNote, error: noteError } = await supabaseAdmin
    .from("contact_notes")
    .insert({
      contact_id: matchedContact.id,
      sales_id: ownerSale.id,
      text: noteText,
      date: payload.received_at ?? new Date().toISOString(),
    })
    .select("id")
    .single();

  if (noteError || !createdNote) {
    return jsonResponse({ error: "Failed to create contact note" }, 500);
  }

  await supabaseAdmin.from("email_sync_logs").insert({
    message_id: payload.message_id,
    mailbox,
    direction: payload.direction ?? "inbound",
    from_email: payload.from_email,
    to_emails: payload.to_emails ?? [],
    subject: payload.subject ?? null,
    received_at: payload.received_at ?? new Date().toISOString(),
    matched_contact_id: matchedContact.id,
    contact_note_id: createdNote.id,
    sales_id: ownerSale.id,
    status: "matched",
  });

  return jsonResponse({
    status: "matched",
    contact_id: matchedContact.id,
    contact_note_id: createdNote.id,
  });
});
