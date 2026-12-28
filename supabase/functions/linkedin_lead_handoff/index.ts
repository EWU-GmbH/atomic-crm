import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { supabaseAdmin } from "../_shared/supabaseAdmin.ts";
import {
  computeDealNoteEventId,
  escapeLikePattern,
  formatLinkedInContactNote,
  formatLinkedInDealNote,
  getLinkedInMatchKey,
  hasMatchingDealNoteEventId,
  mergeEmailJsonb,
  mergePhoneJsonb,
  mergeTagIds,
  selectExistingDeal,
  validateLinkedInLeadPayload,
  verifyBearerTokenConstantTime,
  type DealCandidate,
  type DealNoteCandidate,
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

async function findExistingContact(lead: NormalizedLinkedInLead): Promise<{
  contact: ExistingContactRow;
  matchedBy: "linkedin_url" | "email";
} | null> {
  if (lead.linkedin_match_key) {
    // Narrow server-side with path fragment, then compare canonical key exactly.
    const slashIdx = lead.linkedin_match_key.indexOf("/");
    const pathPart =
      slashIdx >= 0
        ? lead.linkedin_match_key.slice(slashIdx)
        : lead.linkedin_match_key;
    const escapedPath = escapeLikePattern(pathPart);

    const { data: candidates, error } = await supabaseAdmin
      .from("contacts")
      .select(
        "id, first_name, last_name, title, company_id, sales_id, linkedin_url, email_jsonb, phone_jsonb, tags, lead_quelle, status",
      )
      .ilike("linkedin_url", `%${escapedPath}%`)
      .order("id", { ascending: true })
      .limit(25);

    if (error) {
      throw new Error(
        `Failed to search contacts by linkedin_url: ${error.message}`,
      );
    }

    const match = (candidates ?? []).find(
      (row) =>
        getLinkedInMatchKey(row.linkedin_url) === lead.linkedin_match_key,
    );
    if (match) {
      return {
        contact: match as ExistingContactRow,
        matchedBy: "linkedin_url",
      };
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

  const escaped = escapeLikePattern(companyName);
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

async function findDealForSync(
  dealId: number | null,
  contactId: number | null,
): Promise<{ deal: DealCandidate | null; explicitMissing: boolean }> {
  if (dealId !== null) {
    const { data, error } = await supabaseAdmin
      .from("deals")
      .select("id, stage, contact_ids, archived_at")
      .eq("id", dealId)
      .is("archived_at", null)
      .maybeSingle();

    if (error) {
      throw new Error(`Failed to load deal ${dealId}: ${error.message}`);
    }

    if (!data) {
      return { deal: null, explicitMissing: true };
    }

    return { deal: data as DealCandidate, explicitMissing: false };
  }

  if (contactId === null) {
    return { deal: null, explicitMissing: false };
  }

  const { data: candidates, error } = await supabaseAdmin
    .from("deals")
    .select("id, stage, contact_ids, archived_at")
    .contains("contact_ids", [contactId])
    .is("archived_at", null)
    .order("id", { ascending: false })
    .limit(25);

  if (error) {
    throw new Error(
      `Failed to search deals for contact ${contactId}: ${error.message}`,
    );
  }

  return {
    deal: selectExistingDeal((candidates ?? []) as DealCandidate[]),
    explicitMissing: false,
  };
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
    const hasContactIdentifier = Boolean(lead.linkedin_url || lead.email);

    let linkedinTagId: number | null = null;
    let existingMatch: {
      contact: ExistingContactRow;
      matchedBy: "linkedin_url" | "email";
    } | null = null;
    let contactId: number | null = null;
    let contactAction: "created" | "updated" | "skipped" = "skipped";
    let matchedBy: "linkedin_url" | "email" | null = null;
    let companyId: number | null = null;
    let contactNoteId: number | null = null;
    let noteText: string | null = null;

    if (hasContactIdentifier) {
      existingMatch = await findExistingContact(lead);

      if (!existingMatch && !lead.first_name && !lead.last_name) {
        return jsonResponse(
          {
            error:
              "first_name or last_name is required to create a new contact",
          },
          400,
        );
      }

      // If an explicit deal_id is supplied, fail fast before mutating contacts.
      if (lead.deal_id !== null) {
        const preCheck = await findDealForSync(lead.deal_id, null);
        if (preCheck.explicitMissing) {
          return jsonResponse({ error: "Deal not found" }, 404);
        }
      }

      linkedinTagId = await ensureLinkedInTag();
      companyId = existingMatch?.contact.company_id ?? null;

      if (!companyId && lead.company_name) {
        companyId = await ensureCompanyId(
          lead.company_name,
          existingMatch?.contact.sales_id ??
            lead.sales_id ??
            lead.actor_sales_id,
        );
      }

      if (existingMatch) {
        const existing = existingMatch.contact;
        matchedBy = existingMatch.matchedBy;

        const updatePayload: Record<string, unknown> = {
          linkedin_url: existing.linkedin_url || lead.linkedin_url,
          linkedin_imported_at: nowIso,
          last_seen: nowIso,
          tags: mergeTagIds(existing.tags, linkedinTagId),
          email_jsonb: mergeEmailJsonb(existing.email_jsonb, lead.email),
          phone_jsonb: mergePhoneJsonb(existing.phone_jsonb, lead.phone),
        };

        if (lead.message !== null) {
          updatePayload.linkedin_import_message = lead.message;
        }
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

      if (lead.message !== null) {
        noteText = formatLinkedInContactNote({
          requested_at: lead.requested_at,
          channel: lead.channel,
          lead_quelle: lead.lead_quelle,
          linkedin_url: lead.linkedin_url,
          message: lead.message,
        });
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

        contactNoteId = Number(createdNote.id);
      }
    }

    const { deal: existingDeal, explicitMissing } = await findDealForSync(
      lead.deal_id,
      contactId,
    );
    if (explicitMissing) {
      return jsonResponse({ error: "Deal not found" }, 404);
    }

    let dealId: number | null = null;
    let dealAction: "created" | "updated" | "matched" | "none" = "none";
    let dealStage: string | null = null;
    let dealPreviousStage: string | null = null;
    let dealStageUpdated = false;

    if (existingDeal) {
      dealId = Number(existingDeal.id);
      dealPreviousStage = existingDeal.stage;

      if (lead.deal_stage_provided && existingDeal.stage !== lead.deal_stage) {
        const { error: stageError } = await supabaseAdmin
          .from("deals")
          .update({ stage: lead.deal_stage, updated_at: nowIso })
          .eq("id", dealId);

        if (stageError) {
          throw new Error(`Failed to update deal stage: ${stageError.message}`);
        }

        dealStage = lead.deal_stage;
        dealStageUpdated = true;
        dealAction = "updated";
      } else {
        dealStage = existingDeal.stage;
        dealAction = "matched";
      }
    } else if (lead.create_deal && contactId !== null) {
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
          description: lead.deal_description ?? noteText ?? lead.deal_note_text,
          sales_id:
            existingMatch?.contact.sales_id ??
            lead.sales_id ??
            lead.actor_sales_id,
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
      dealAction = "created";
      dealStage = lead.deal_stage;
    }

    let dealNoteId: number | null = null;
    let dealNoteAction: "created" | "deduplicated" | "none" = "none";
    let dealNoteEventId: string | null = null;

    if (dealId !== null && lead.deal_note_text) {
      const eventId = await computeDealNoteEventId({
        explicitEventId: lead.external_event_id,
        dealId,
        actorSalesId: lead.actor_sales_id,
        activityAt: lead.activity_at,
        text: lead.deal_note_text,
      });
      dealNoteEventId = eventId;

      const escapedEventId = escapeLikePattern(eventId);
      const { data: existingNotes, error: noteLookupError } =
        await supabaseAdmin
          .from("deal_notes")
          .select("id, text")
          .eq("deal_id", dealId)
          .ilike("text", `%Event-ID: ${escapedEventId}%`)
          .order("id", { ascending: true })
          .limit(25);

      if (noteLookupError) {
        throw new Error(
          `Failed to check existing deal notes: ${noteLookupError.message}`,
        );
      }

      const duplicate = hasMatchingDealNoteEventId(
        (existingNotes ?? []) as DealNoteCandidate[],
        eventId,
      );

      if (duplicate) {
        dealNoteId = Number(duplicate.id);
        dealNoteAction = "deduplicated";
      } else {
        const formattedDealNote = formatLinkedInDealNote({
          actorSalesId: lead.actor_sales_id,
          activityAt: lead.activity_at,
          activityType: lead.activity_type,
          eventId,
          text: lead.deal_note_text,
        });

        const { data: createdDealNote, error: dealNoteError } =
          await supabaseAdmin
            .from("deal_notes")
            .insert({
              deal_id: dealId,
              text: formattedDealNote,
              date: lead.activity_at,
              sales_id: lead.actor_sales_id,
              type: lead.activity_type,
            })
            .select("id")
            .single();

        if (dealNoteError || !createdDealNote) {
          throw new Error(
            `Failed to create deal note: ${dealNoteError?.message ?? "unknown error"}`,
          );
        }

        dealNoteId = Number(createdDealNote.id);
        dealNoteAction = "created";
      }
    }

    return jsonResponse(
      {
        status: contactAction,
        contact_id: contactId,
        contact_note_id: contactNoteId,
        linkedin_tag_id: linkedinTagId,
        company_id: companyId,
        deal_id: dealId,
        deal_action: dealAction,
        deal_stage: dealStage,
        deal_previous_stage: dealPreviousStage,
        deal_stage_updated: dealStageUpdated,
        deal_note_id: dealNoteId,
        deal_note_action: dealNoteAction,
        deal_note_event_id: dealNoteEventId,
        actor_sales_id: lead.actor_sales_id,
        matched_by: matchedBy,
        lead_quelle: lead.lead_quelle,
      },
      contactAction === "created" ? 201 : 200,
    );
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Internal Server Error";
    console.error("[linkedin_lead_handoff] error:", message);
    return jsonResponse({ error: "Internal Server Error" }, 500);
  }
});
