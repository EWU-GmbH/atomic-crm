import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { AuthMiddleware, UserMiddleware } from "../_shared/authentication.ts";
import { corsHeaders, OptionsMiddleware } from "../_shared/cors.ts";
import { getUserSale } from "../_shared/getUserSale.ts";
import { supabaseAdmin } from "../_shared/supabaseAdmin.ts";
import { createErrorResponse } from "../_shared/utils.ts";
import {
  buildCdsHandoffPayload,
  validateDealForCdsHandoff,
  type DealHandoffSource,
} from "./payload.ts";

const CDS_WEBHOOK_URL = Deno.env.get("CDS_HANDOFF_WEBHOOK_URL");
const CDS_API_KEY = Deno.env.get("CDS_HANDOFF_API_KEY");
// Safety guard: live writes to CDS stay disabled until CDS supports
// non-AVGS business_line, multi-mandant billing_entity and line_items[].
const CDS_LIVE_SYNC_ENABLED = Deno.env.get("CDS_LIVE_SYNC_ENABLED") === "true";

const jsonResponse = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", ...corsHeaders },
  });

Deno.serve(async (req: Request) =>
  OptionsMiddleware(req, async (req) =>
    AuthMiddleware(req, async (req) =>
      UserMiddleware(req, async (req, user) => {
        if (req.method !== "POST") {
          return createErrorResponse(405, "Method Not Allowed");
        }

        const currentSale = await getUserSale(user);
        if (!currentSale || currentSale.disabled) {
          return createErrorResponse(401, "Unauthorized");
        }

        let body: { deal_id?: number; dry_run?: boolean };
        try {
          body = await req.json();
        } catch {
          return createErrorResponse(400, "Invalid JSON payload");
        }

        if (!body.deal_id) {
          return createErrorResponse(400, "deal_id is required");
        }

        const { data: deal, error: dealError } = await supabaseAdmin
          .from("deals")
          .select("*")
          .eq("id", body.deal_id)
          .single();

        if (dealError || !deal) {
          return createErrorResponse(404, "Deal not found");
        }

        // Enforce freelancer isolation server-side
        if (!currentSale.administrator && deal.sales_id !== currentSale.id) {
          return createErrorResponse(403, "Forbidden");
        }

        // Idempotency: do not create duplicate projects in CDS
        if (deal.cds_project_id) {
          return jsonResponse({
            status: "already_synced",
            cds_project_id: deal.cds_project_id,
            cds_synced_at: deal.cds_synced_at,
          });
        }

        const [
          { data: company },
          { data: contact },
          { data: latestOffer },
          { data: consultant },
          { data: sourcedByConsultant },
        ] = await Promise.all([
          deal.company_id
            ? supabaseAdmin
                .from("companies")
                .select("name")
                .eq("id", deal.company_id)
                .maybeSingle()
            : Promise.resolve({ data: null }),
          Array.isArray(deal.contact_ids) && deal.contact_ids.length > 0
            ? supabaseAdmin
                .from("contacts")
                .select("first_name, last_name, email_jsonb, phone_jsonb")
                .eq("id", deal.contact_ids[0])
                .maybeSingle()
            : Promise.resolve({ data: null }),
          supabaseAdmin
            .from("offers")
            .select("pdf_attachment, line_items, vat_rate")
            .eq("deal_id", deal.id)
            .order("version", { ascending: false })
            .limit(1)
            .maybeSingle(),
          deal.consultant_id
            ? supabaseAdmin
                .from("cds_consultants")
                .select("id, full_name, cds_profile_id")
                .eq("id", deal.consultant_id)
                .maybeSingle()
            : Promise.resolve({ data: null }),
          deal.sourced_by_consultant_id
            ? supabaseAdmin
                .from("cds_consultants")
                .select("id, full_name, cds_profile_id")
                .eq("id", deal.sourced_by_consultant_id)
                .maybeSingle()
            : Promise.resolve({ data: null }),
        ]);

        // Resolve CDS profile UUIDs from public.cds_consultants.
        // Pure Selbstzahler/B2B consultants without CDS profile must fail validation clearly.
        const resolvedConsultantId = consultant
          ? consultant.cds_profile_id
          : deal.consultant_id;
        const resolvedSourcedById = sourcedByConsultant
          ? sourcedByConsultant.cds_profile_id
          : deal.sourced_by_consultant_id;

        if (consultant && !consultant.cds_profile_id) {
          return jsonResponse(
            {
              status: "validation_failed",
              errors: [
                `Dozent "${consultant.full_name}" hat noch keine CDS-Profil-UUID (cds_profile_id). Reine Selbstzahler-/B2B-Berater ohne CDS-Konto können erst nach Anlage im CDS übergeben werden.`,
              ],
            },
            422,
          );
        }

        if (sourcedByConsultant && !sourcedByConsultant.cds_profile_id) {
          return jsonResponse(
            {
              status: "validation_failed",
              errors: [
                `Akquise-Berater "${sourcedByConsultant.full_name}" hat noch keine CDS-Profil-UUID (cds_profile_id).`,
              ],
            },
            422,
          );
        }

        const source: DealHandoffSource = {
          ...deal,
          consultant_id: resolvedConsultantId ?? null,
          sourced_by_consultant_id: resolvedSourcedById ?? null,
          company_name: company?.name ?? null,
          primary_contact: contact
            ? {
                first_name: contact.first_name,
                last_name: contact.last_name,
                email: contact.email_jsonb?.[0]?.email ?? null,
                phone: contact.phone_jsonb?.[0]?.number ?? null,
              }
            : null,
          latest_offer_pdf_path: latestOffer?.pdf_attachment?.path ?? null,
          latest_offer_line_items: Array.isArray(latestOffer?.line_items)
            ? latestOffer.line_items
            : null,
          latest_offer_vat_rate:
            typeof latestOffer?.vat_rate === "number"
              ? latestOffer.vat_rate
              : null,
        };

        const validationErrors = validateDealForCdsHandoff(source);
        if (validationErrors.length > 0) {
          return jsonResponse(
            { status: "validation_failed", errors: validationErrors },
            422,
          );
        }

        const payload = buildCdsHandoffPayload(source);

        if (body.dry_run || !CDS_WEBHOOK_URL || !CDS_LIVE_SYNC_ENABLED) {
          await supabaseAdmin
            .from("deals")
            .update({ cds_sync_status: "ready", cds_sync_error: null })
            .eq("id", deal.id);

          const reason = body.dry_run
            ? "dry_run requested"
            : !CDS_LIVE_SYNC_ENABLED
              ? "CDS_LIVE_SYNC_ENABLED is not active (Phase-1 safety gate until CDS supports non-AVGS & multi-mandant)"
              : "CDS_HANDOFF_WEBHOOK_URL not configured yet";

          return jsonResponse({
            status: "ready",
            dry_run: true,
            reason,
            payload,
          });
        }

        try {
          const response = await fetch(CDS_WEBHOOK_URL, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              ...(CDS_API_KEY
                ? { Authorization: `Bearer ${CDS_API_KEY}` }
                : {}),
            },
            body: JSON.stringify(payload),
          });

          const responseData = await response.json().catch(() => ({}));
          if (!response.ok) {
            const errorMsg =
              responseData?.error || `CDS HTTP ${response.status}`;
            await supabaseAdmin
              .from("deals")
              .update({ cds_sync_status: "error", cds_sync_error: errorMsg })
              .eq("id", deal.id);
            return jsonResponse({ status: "error", error: errorMsg }, 502);
          }

          const cdsProjectId = responseData?.cds_project_id ?? null;
          const syncedAt = new Date().toISOString();
          await supabaseAdmin
            .from("deals")
            .update({
              cds_project_id: cdsProjectId,
              cds_synced_at: syncedAt,
              cds_sync_status: "synced",
              cds_sync_error: null,
            })
            .eq("id", deal.id);

          return jsonResponse({
            status: "synced",
            cds_project_id: cdsProjectId,
            cds_synced_at: syncedAt,
          });
        } catch (error) {
          const errorMsg = (error as Error).message || "Network error";
          await supabaseAdmin
            .from("deals")
            .update({ cds_sync_status: "error", cds_sync_error: errorMsg })
            .eq("id", deal.id);
          return jsonResponse({ status: "error", error: errorMsg }, 502);
        }
      }),
    ),
  ),
);
