import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { supabaseAdmin } from "../_shared/supabaseAdmin.ts";
import {
  formatLinkedInContactNote,
  getLinkedInMatchKey,
  mergeEmailJsonb,
  mergePhoneJsonb,
  mergeTagIds,
  validateLinkedInLeadPayload,
  verifyBearerTokenConstantTime,
  type NormalizedLinkedInLead,
} from "./logic.ts";

const LINKEDIN_TAG_NAME = "LinkedIn";
const LINKEDIN_TAG_COLOR = "#0a66c2";

const jsonResponse = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });

interface ExistingContactRow {
  id: number;
  first_name: string | null;
  last_name: string | null;
  title: string | null;
  company_id: number | null;
  sales_id: number | null;
  linkedin_url: string | null;
  email_jsonb: unknown;
  phone_jsonb: unknown;
  tags: number[] | null;
  lead_quelle: string | null;
  status: string | null;
}

async function ensureLinkedInTag(): Promise<number> {
  const { data: existingTags, error: lookupError } = await supabaseAdmin
    .from("tags")
    .select("id, name")
    .ilike("name", LINKEDIN_TAG_NAME)
    .order("id", { ascending: true })
    .limit(1);

  if (lookupError) {
    throw new Error(`Failed to look up LinkedIn tag: ${lookupError.message}`);
  }

  if (existingTags && existingTags.length > 0) {
    return Number(existingTags[0].id);
  }

  const { data: createdTag, error: insertError } = await supabaseAdmin
    .from("tags")
    .insert({ name: LINKEDIN_TAG_NAME, color: LINKEDIN_TAG_COLOR })
    .select("id")
    .single();

  if (insertError || !createdTag) {
    throw new Error(
      `Failed to create LinkedIn tag: ${insertError?.message ?? "unknown error"}`,
    );
  }

  return Number(createdTag.id);
}

async function findExistingContact(
  lead: NormalizedLinkedInLead,
): Promise<{ contact: ExistingContactRow; matchedBy: "linkedin_url" | "email" } | null> {
  if (lead.linkedin_match_key) {
    // Narrow server-side with path fragment, then compare canonical key exactly.
    const slashIdx = lead.linkedin_match_key.indexOf("/");
    const pathPart =
      slashIdx >= 0
        ? lead.linkedin_match_key.slice(slashIdx)
        : lead.linkedin_match_key;
    const escapedPath = pathPart.replace(/[%_]/g, "\\$&");

    const { data: candidates, error } = await supabaseAdmin
      .from("contacts")
      .select(
        "id, first_name, last_name, title, company_id, sales_id, linkedin_url, email_jsonb, phone_jsonb, tags, lead_quelle, status",
      )
      .ilike("linkedin_url", `%${escapedPath}%`)
      .order("id", { ascending: true })
      .limit(25);

    if (error) {
      throw new Error(`Failed to search contacts by linkedin_url: ${error.message}`);
    }

    const match = (candidates ?? []).find(
      (row) => getLinkedInMatchKey(row.linkedin_url) === lead.linkedin_match_key,
    );
    if (match) {
      return { contact: match as ExistingContactRow, matchedBy: "linkedin_url" };
    }
  }

  if (lead.email) {
    const { data: emailCandidates, error } = await supabaseAdmin
      .from("contacts")
      .select(
        "id, first_name, last_name, title, company_id, sales_id, linkedin_url, email_jsonb, phone_jsonb, tags, lead_quelle, status",
      )
      .contains("email_jsonb", [{ email: lead.email }])
      .order("id", { ascending: true })
      .limit(1);

    if (error) {
      throw new Error(`Failed to search contacts by email: ${error.message}`);
    }

    if (emailCandidates && emailCandidates.length > 0) {
      return {
        contact: emailCandidates[0] as ExistingContactRow,
        matchedBy: "email",
      };
    }
  }

  return null;
}

async function ensureCompanyId(
  companyName: string | null,
  salesId: number | null,
): Promise<number | null> {
  if (!companyName) return null;

  const escaped = companyName.replace(/[%_]/g, "\\$&");
  const { data: existing, error: lookupError } = await supabaseAdmin
    .from("companies")
    .select("id")
    .ilike("name", escaped)
    .order("id", { ascending: true })
    .limit(1);

  if (lookupError) {
    throw new Error(`Failed to look up company: ${lookupError.message}`);
  }

  if (existing && existing.length > 0) {
    return Number(existing[0].id);
  }

  const { data: created, error: insertError } = await supabaseAdmin
    .from("companies")
    .insert({ name: companyName, sales_id: salesId })
    .select("id")
    .single();

  if (insertError || !created) {
    throw new Error(
      `Failed to create company: ${insertError?.message ?? "unknown error"}`,
    );
  }

  return Number(created.id);
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") {
    return jsonResponse({ error: "Method Not Allowed" }, 405);
  }

  const sharedSecret = Deno.env.get("LINKEDIN_LEAD_WEBHOOK_SECRET");
  if (!sharedSecret) {
    return jsonResponse(
      { error: "LINKEDIN_LEAD_WEBHOOK_SECRET is not configured" },
      503,
    );
  }

  const isAuthorized = await verifyBearerTokenConstantTime(
    req.headers.get("Authorization"),
    sharedSecret,
  );
  if (!isAuthorized) {
    return jsonResponse({ error: "Unauthorized" }, 401);
  }

  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return jsonResponse({ error: "Invalid JSON payload" }, 400);
  }

  const explicitLeadQuelle =
    rawBody &&
    typeof rawBody === "object" &&
    !Array.isArray(rawBody) &&
    typeof (rawBody as { lead_quelle?: unknown }).lead_quelle === "string" &&
    (rawBody as { lead_quelle: string }).lead_quelle.trim().length > 0;

  const nowIso = new Date().toISOString();
  const validation = validateLinkedInLeadPayload(rawBody, nowIso);
  if (!validation.ok) {
    return jsonResponse(
      { error: "Invalid payload", details: validation.errors },
      400,
    );
  }

  const lead = validation.data;

  try {
    const linkedinTagId = await ensureLinkedInTag();
    const existingMatch = await findExistingContact(lead);

    let contactId: number;
    let contactAction: "created" | "updated";
    let matchedBy: "linkedin_url" | "email" | null = null;
    let companyId: number | null =
      existingMatch?.contact.company_id ?? null;

    if (!companyId && lead.company_name) {
      companyId = await ensureCompanyId(
        lead.company_name,
        existingMatch?.contact.sales_id ?? lead.sales_id,
      );
    }

    if (existingMatch) {
      const existing = existingMatch.contact;
      matchedBy = existingMatch.matchedBy;

      const updatePayload: Record<string, unknown> = {
        linkedin_url: existing.linkedin_url || lead.linkedin_url,
        linkedin_import_message: lead.message,
        linkedin_imported_at: nowIso,
        last_seen: nowIso,
        tags: mergeTagIds(existing.tags, linkedinTagId),
        email_jsonb: mergeEmailJsonb(existing.email_jsonb, lead.email),
        phone_jsonb: mergePhoneJsonb(existing.phone_jsonb, lead.phone),
      };

      if (!existing.first_name && lead.first_name) {
        updatePayload.first_name = lead.first_name;
      }
      if (!existing.last_name && lead.last_name) {
        updatePayload.last_name = lead.last_name;
      }
      if (!existing.title && lead.title) {
        updatePayload.title = lead.title;
      }
      if (!existing.company_id && companyId) {
        updatePayload.company_id = companyId;
      }
      if (!existing.sales_id && lead.sales_id) {
        updatePayload.sales_id = lead.sales_id;
      }
      if (explicitLeadQuelle || !existing.lead_quelle) {
        updatePayload.lead_quelle = lead.lead_quelle;
      }

      const { error: updateError } = await supabaseAdmin
        .from("contacts")
        .update(updatePayload)
        .eq("id", existing.id);

      if (updateError) {
        throw new Error(`Failed to update contact: ${updateError.message}`);
      }

      contactId = Number(existing.id);
      contactAction = "updated";
    } else {
      const { data: createdContact, error: insertError } = await supabaseAdmin
        .from("contacts")
        .insert({
          first_name: lead.first_name,
          last_name: lead.last_name,
          title: lead.title,
          company_id: companyId,
          sales_id: lead.sales_id,
          linkedin_url: lead.linkedin_url,
          email_jsonb: mergeEmailJsonb([], lead.email),
          phone_jsonb: mergePhoneJsonb([], lead.phone),
          lead_quelle: lead.lead_quelle,
          linkedin_import_message: lead.message,
          linkedin_imported_at: nowIso,
          first_seen: nowIso,
          last_seen: nowIso,
          status: lead.status,
          tags: [linkedinTagId],
        })
        .select("id")
        .single();

      if (insertError || !createdContact) {
        throw new Error(
          `Failed to create contact: ${insertError?.message ?? "unknown error"}`,
        );
      }

      contactId = Number(createdContact.id);
      contactAction = "created";
    }

    const noteText = formatLinkedInContactNote(lead);
    const { data: createdNote, error: noteError } = await supabaseAdmin
      .from("contact_notes")
      .insert({
        contact_id: contactId,
        text: noteText,
        date: lead.requested_at,
        sales_id: existingMatch?.contact.sales_id ?? lead.sales_id,
        status: lead.status,
      })
      .select("id")
      .single();

    if (noteError || !createdNote) {
      throw new Error(
        `Failed to create contact note: ${noteError?.message ?? "unknown error"}`,
      );
    }

    let dealId: number | null = null;
    if (lead.create_deal) {
      const fullName = [lead.first_name, lead.last_name]
        .filter(Boolean)
        .join(" ")
        .trim();
      const dealName =
        lead.deal_name || `LinkedIn-Anfrage ${fullName || `#${contactId}`}`;

      const { data: createdDeal, error: dealError } = await supabaseAdmin
        .from("deals")
        .insert({
          name: dealName,
          company_id: companyId,
          contact_ids: [contactId],
          stage: lead.deal_stage,
          amount: lead.deal_amount,
          description: lead.deal_description ?? noteText,
          sales_id: existingMatch?.contact.sales_id ?? lead.sales_id,
          lead_quelle: lead.lead_quelle,
          geschaeftstyp: lead.deal_geschaeftstyp,
          durchfuehrungsform: lead.deal_durchfuehrungsform,
        })
        .select("id")
        .single();

      if (dealError || !createdDeal) {
        throw new Error(
          `Failed to create deal: ${dealError?.message ?? "unknown error"}`,
        );
      }

      dealId = Number(createdDeal.id);
    }

    return jsonResponse(
      {
        status: contactAction,
        contact_id: contactId,
        contact_note_id: Number(createdNote.id),
        linkedin_tag_id: linkedinTagId,
        company_id: companyId,
        deal_id: dealId,
        matched_by: matchedBy,
        lead_quelle: lead.lead_quelle,
      },
      contactAction === "created" ? 201 : 200,
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : "Internal Server Error";
    console.error("[linkedin_lead_handoff] error:", message);
    return jsonResponse({ error: "Internal Server Error" }, 500);
  }
});
