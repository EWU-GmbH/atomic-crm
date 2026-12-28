import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { supabaseAdmin } from "../_shared/supabaseAdmin.ts";
import {
  buildBackfillTargets,
  type CompanyCandidate,
  type ContactCandidate,
} from "../imap_sync/matcher.ts";
import {
  buildGraphMessagesUrl,
  buildGraphSearchUrl,
  chunkSearchTerms,
  computeSafeGraphSince,
  CONTACT_BACKFILL_VERSION,
  matchesGraphMessageTargets,
  normalizeGraphMessage,
  type GraphMailboxCursor,
  type GraphMessage,
} from "./graphHelpers.ts";

const SHARED_SECRET = Deno.env.get("IMAP_SYNC_SHARED_SECRET");
const M365_TENANT_ID = Deno.env.get("M365_TENANT_ID");
const M365_CLIENT_ID = Deno.env.get("M365_CLIENT_ID");
const M365_CLIENT_SECRET = Deno.env.get("M365_CLIENT_SECRET");
const SUPABASE_URL = Deno.env.get("SUPABASE_URL");

const jsonResponse = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });

async function fetchGraphAccessToken(): Promise<string> {
  const tokenUrl = `https://login.microsoftonline.com/${encodeURIComponent(
    M365_TENANT_ID!,
  )}/oauth2/v2.0/token`;

  const body = new URLSearchParams({
    client_id: M365_CLIENT_ID!,
    client_secret: M365_CLIENT_SECRET!,
    scope: "https://graph.microsoft.com/.default",
    grant_type: "client_credentials",
  });

  const res = await fetch(tokenUrl, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(
      `M365 token request failed (${res.status}): ${text.slice(0, 200)}`,
    );
  }

  const data = await res.json();
  if (!data?.access_token) {
    throw new Error("M365 token response missing access_token");
  }
  return data.access_token;
}

async function forwardToImapSync(payload: unknown): Promise<void> {
  const targetUrl = `${SUPABASE_URL}/functions/v1/imap_sync`;
  const res = await fetch(targetUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${SHARED_SECRET}`,
    },
    body: JSON.stringify(payload),
  });

  if (!res.ok && res.status !== 202) {
    const text = await res.text().catch(() => "");
    throw new Error(
      `imap_sync rejected Graph message (${res.status}): ${text.slice(0, 200)}`,
    );
  }
}

async function searchGraphFolderBatch(params: {
  accessToken: string;
  mailbox: string;
  folder: "inbox" | "sentitems";
  terms: string[];
  top: number;
}): Promise<GraphMessage[]> {
  const headers = {
    Authorization: `Bearer ${params.accessToken}`,
    ConsistencyLevel: "eventual",
  };

  const url = buildGraphSearchUrl({
    mailbox: params.mailbox,
    folder: params.folder,
    terms: params.terms,
    top: params.top,
  });
  const res = await fetch(url, { headers });
  if (res.ok) {
    const data = await res.json();
    return Array.isArray(data?.value) ? data.value : [];
  }

  // Fallback to individual single-term queries if batched KQL is rejected (400)
  if (res.status === 400 && params.terms.length > 1) {
    const combined: GraphMessage[] = [];
    for (const term of params.terms) {
      const singleUrl = buildGraphSearchUrl({
        mailbox: params.mailbox,
        folder: params.folder,
        terms: [term],
        top: params.top,
      });
      const singleRes = await fetch(singleUrl, { headers });
      if (singleRes.ok) {
        const singleData = await singleRes.json();
        if (Array.isArray(singleData?.value)) {
          combined.push(...singleData.value);
        }
      }
    }
    return combined;
  }

  const errText = await res.text().catch(() => "");
  throw new Error(
    `Graph search ${params.folder} (${res.status}): ${errText.slice(0, 200)}`,
  );
}

Deno.serve(async (req: Request) => {
  const requestStartedMs = Date.now();
  if (req.method !== "POST") {
    return jsonResponse({ error: "Method Not Allowed" }, 405);
  }

  if (!SHARED_SECRET) {
    return jsonResponse(
      { error: "IMAP_SYNC_SHARED_SECRET is not configured" },
      503,
    );
  }

  if (req.headers.get("Authorization") !== `Bearer ${SHARED_SECRET}`) {
    return jsonResponse({ error: "Unauthorized" }, 401);
  }

  if (
    !M365_TENANT_ID ||
    !M365_CLIENT_ID ||
    !M365_CLIENT_SECRET ||
    !SUPABASE_URL
  ) {
    return jsonResponse(
      {
        error: "M365 Graph credentials are not configured",
        required: [
          "M365_TENANT_ID",
          "M365_CLIENT_ID",
          "M365_CLIENT_SECRET",
          "SUPABASE_URL",
        ],
      },
      503,
    );
  }

  let body: {
    dry_run?: boolean;
    mailbox?: string;
    max_per_folder?: number;
    backfill_contacts?: boolean;
    force_backfill?: boolean;
    max_backfill_mailboxes?: number;
  } = {};
  try {
    body = await req.json();
  } catch {
    body = {};
  }
  const dryRun = Boolean(body.dry_run);
  const maxPerFolder = Math.min(
    100,
    Math.max(1, Number(body.max_per_folder ?? 50)),
  );
  const enableBackfill = body.backfill_contacts !== false;
  const forceBackfill = Boolean(body.force_backfill);
  const maxBackfillMailboxes = 1;

  let query = supabaseAdmin
    .from("mailboxes")
    .select(
      "id, email_address, initial_lookback_days, sync_cursor, consecutive_sync_failures",
    )
    .eq("provider", "m365_graph")
    .eq("sync_runtime", "edge_graph")
    .eq("status", "active")
    .order("email_address", { ascending: true });

  if (body.mailbox) {
    query = query.eq("email_address", body.mailbox.trim().toLowerCase());
  }

  const { data: mailboxes, error: mbError } = await query;
  if (mbError) {
    return jsonResponse(
      { error: "Failed to load m365_graph mailboxes", detail: mbError.message },
      500,
    );
  }

  if (!mailboxes || mailboxes.length === 0) {
    return jsonResponse({ status: "ok", dry_run: dryRun, mailboxes: [] });
  }

  let accessToken: string;
  try {
    accessToken = await fetchGraphAccessToken();
  } catch (err) {
    return jsonResponse(
      { error: String(err instanceof Error ? err.message : err) },
      502,
    );
  }

  const needsAnyBackfill =
    enableBackfill &&
    mailboxes.some((mb) => {
      const c = (mb.sync_cursor ?? {}) as GraphMailboxCursor;
      return (
        forceBackfill || c.contact_backfill_version !== CONTACT_BACKFILL_VERSION
      );
    });

  let backfillTargets: {
    domains: string[];
    exactEmails: string[];
    searchTerms: string[];
  } | null = null;
  let searchBatches: string[][] = [];

  if (needsAnyBackfill) {
    const [{ data: contactsData }, { data: companiesData }] = await Promise.all(
      [
        supabaseAdmin.from("contacts").select("id, sales_id, email_jsonb"),
        supabaseAdmin.from("companies").select("id, sales_id, website"),
      ],
    );
    backfillTargets = buildBackfillTargets({
      contacts: (contactsData ?? []) as ContactCandidate[],
      companies: (companiesData ?? []) as CompanyCandidate[],
    });
    searchBatches = chunkSearchTerms(backfillTargets.searchTerms, 5);
  }

  let backfilledInRun = 0;
  const results = [];

  for (const mb of mailboxes) {
    const cursor: GraphMailboxCursor = { ...(mb.sync_cursor ?? {}) };
    const folderCounts: Record<string, number> = {};
    let backfillForwarded = 0;
    let backfillRan = false;
    let hadError = false;
    let errorMessage: string | null = null;
    let errorKind: string | null = null;

    for (const folder of ["inbox", "sentitems"] as const) {
      const cursorKey = folder === "inbox" ? "inbox_since" : "sentitems_since";
      const sinceIso = computeSafeGraphSince({
        cursorSince:
          typeof cursor[cursorKey] === "string"
            ? (cursor[cursorKey] as string)
            : null,
        initialLookbackDays: mb.initial_lookback_days ?? 0,
      });

      const url = buildGraphMessagesUrl({
        mailbox: mb.email_address,
        folder,
        sinceIso,
        top: maxPerFolder,
      });

      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });

      if (!res.ok) {
        hadError = true;
        errorKind =
          res.status === 401 || res.status === 403
            ? "auth_failed"
            : res.status === 429
              ? "rate_limited"
              : "unknown";
        const errText = await res.text().catch(() => "");
        errorMessage = `Graph ${folder} (${res.status}): ${errText.slice(0, 300)}`;
        break;
      }

      const data = await res.json();
      const messages: GraphMessage[] = Array.isArray(data?.value)
        ? data.value
        : [];
      folderCounts[folder] = messages.length;

      let latestIso = sinceIso;
      for (const msg of messages) {
        const payload = normalizeGraphMessage(msg, mb.email_address, folder);
        if (!dryRun) {
          await forwardToImapSync(payload);
        }
        if (Date.parse(payload.received_at) > Date.parse(latestIso)) {
          latestIso = payload.received_at;
        }
      }

      cursor[cursorKey] = latestIso;
    }

    const shouldBackfillThisMailbox =
      !hadError &&
      enableBackfill &&
      backfillTargets &&
      backfilledInRun < maxBackfillMailboxes &&
      Date.now() - requestStartedMs < 25_000 &&
      (forceBackfill ||
        cursor.contact_backfill_version !== CONTACT_BACKFILL_VERSION);

    if (shouldBackfillThisMailbox && backfillTargets) {
      backfillRan = true;
      backfilledInRun += 1;
      try {
        for (const folder of ["inbox", "sentitems"] as const) {
          const seenIds = new Set<string>();
          for (const batch of searchBatches) {
            const found = await searchGraphFolderBatch({
              accessToken,
              mailbox: mb.email_address,
              folder,
              terms: batch,
              top: 50,
            });
            for (const msg of found) {
              if (!msg?.id || seenIds.has(msg.id)) continue;
              seenIds.add(msg.id);
              if (!matchesGraphMessageTargets(msg, backfillTargets)) {
                continue;
              }
              const payload = normalizeGraphMessage(
                msg,
                mb.email_address,
                folder,
              );
              if (!dryRun) {
                await forwardToImapSync(payload);
              }
              backfillForwarded += 1;
            }
          }
        }
        cursor.contact_backfill_version = CONTACT_BACKFILL_VERSION;
        cursor.contact_backfill_at = new Date().toISOString();
      } catch (bfErr) {
        console.error(
          `[m365_graph_sync] backfill error mailbox=${mb.email_address}:`,
          bfErr instanceof Error ? bfErr.message : bfErr,
        );
      }
    }

    if (!dryRun) {
      const nowIso = new Date().toISOString();
      await supabaseAdmin
        .from("mailboxes")
        .update(
          hadError
            ? {
                last_sync_at: nowIso,
                last_error_at: nowIso,
                last_error_kind: errorKind ?? "unknown",
                sync_error: errorMessage,
                consecutive_sync_failures:
                  Number(mb.consecutive_sync_failures ?? 0) + 1,
              }
            : {
                sync_cursor: cursor,
                last_sync_at: nowIso,
                last_success_at: nowIso,
                last_error_kind: null,
                sync_error: null,
                consecutive_sync_failures: 0,
              },
        )
        .eq("id", mb.id);
    }

    results.push({
      mailbox: mb.email_address,
      dry_run: dryRun,
      folders: folderCounts,
      backfill_ran: backfillRan,
      backfill_forwarded: backfillForwarded,
      backfill_completed:
        cursor.contact_backfill_version === CONTACT_BACKFILL_VERSION,
      had_error: hadError,
      error_kind: errorKind,
    });
  }

  return jsonResponse({ status: "ok", dry_run: dryRun, mailboxes: results });
});
