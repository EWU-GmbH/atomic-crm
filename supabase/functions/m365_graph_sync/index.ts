import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { supabaseAdmin } from "../_shared/supabaseAdmin.ts";
import {
  buildBackfillTargets,
  normalizeEmail,
  type CompanyCandidate,
  type ContactCandidate,
} from "../imap_sync/matcher.ts";
import {
  buildGraphMessagesUrl,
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

const HEADER_SCAN_SELECT = [
  "id",
  "internetMessageId",
  "subject",
  "bodyPreview",
  "from",
  "toRecipients",
  "ccRecipients",
  "receivedDateTime",
  "sentDateTime",
  "hasAttachments",
  "conversationId",
].join(",");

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

function sanitizeNullBytes(value: string | null | undefined): string {
  return String(value ?? "")
    .split("\0")
    .join("");
}

async function forwardToImapSync(
  payload: Record<string, unknown>,
): Promise<void> {
  const cleanPayload = {
    ...payload,
    subject: sanitizeNullBytes(payload.subject as string),
    text_body: sanitizeNullBytes(payload.text_body as string),
    body_preview: sanitizeNullBytes(payload.body_preview as string),
  };

  const targetUrl = `${SUPABASE_URL}/functions/v1/imap_sync`;
  const res = await fetch(targetUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${SHARED_SECRET}`,
    },
    body: JSON.stringify(cleanPayload),
  });

  if (!res.ok && res.status !== 202) {
    const text = await res.text().catch(() => "");
    throw new Error(
      `imap_sync rejected Graph message (${res.status}): ${text.slice(0, 200)}`,
    );
  }
}

async function scanGraphFolderHeadersForTargets(params: {
  accessToken: string;
  mailbox: string;
  folder: "inbox" | "sentitems";
  targets: { domains: string[]; exactEmails: string[] };
  maxPages?: number;
  maxMatches?: number;
}): Promise<GraphMessage[]> {
  const safeMailbox = encodeURIComponent(normalizeEmail(params.mailbox));
  const maxPages = params.maxPages ?? 12;
  const maxMatches = params.maxMatches ?? 80;
  let nextUrl: string | null =
    `https://graph.microsoft.com/v1.0/users/${safeMailbox}/mailFolders/${params.folder}/messages?$select=${HEADER_SCAN_SELECT}&$top=250`;

  const matchedHeaders: GraphMessage[] = [];
  let page = 0;

  while (nextUrl && page < maxPages && matchedHeaders.length < maxMatches) {
    page += 1;
    const res = await fetch(nextUrl, {
      headers: { Authorization: `Bearer ${params.accessToken}` },
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      throw new Error(
        `Graph header scan ${params.folder} (${res.status}): ${errText.slice(0, 200)}`,
      );
    }

    const data = await res.json();
    const items: GraphMessage[] = Array.isArray(data?.value) ? data.value : [];
    for (const item of items) {
      if (matchesGraphMessageTargets(item, params.targets)) {
        matchedHeaders.push(item);
        if (matchedHeaders.length >= maxMatches) break;
      }
    }

    nextUrl =
      typeof data?.["@odata.nextLink"] === "string"
        ? data["@odata.nextLink"]
        : null;
  }

  return matchedHeaders;
}

async function hydrateGraphMessageBody(params: {
  accessToken: string;
  mailbox: string;
  msg: GraphMessage;
}): Promise<GraphMessage> {
  const safeMailbox = encodeURIComponent(normalizeEmail(params.mailbox));
  const safeId = encodeURIComponent(params.msg.id);
  const url = `https://graph.microsoft.com/v1.0/users/${safeMailbox}/messages/${safeId}?$select=id,body`;

  try {
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${params.accessToken}` },
    });
    if (!res.ok) return params.msg;
    const detail = await res.json();
    return {
      ...params.msg,
      body: detail?.body ?? params.msg.body ?? null,
    };
  } catch {
    return params.msg;
  }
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
  let alreadyMatchedIds = new Set<string>();

  if (needsAnyBackfill) {
    const [
      { data: contactsData },
      { data: companiesData },
      { data: existingLogs },
    ] = await Promise.all([
      supabaseAdmin.from("contacts").select("id, sales_id, email_jsonb"),
      supabaseAdmin.from("companies").select("id, sales_id, website"),
      supabaseAdmin
        .from("email_sync_logs")
        .select("message_id")
        .in("status", ["matched", "blocked"]),
    ]);
    backfillTargets = buildBackfillTargets({
      contacts: (contactsData ?? []) as ContactCandidate[],
      companies: (companiesData ?? []) as CompanyCandidate[],
    });
    alreadyMatchedIds = new Set(
      (existingLogs ?? [])
        .map((r) => String(r.message_id ?? "").trim())
        .filter(Boolean),
    );
  }

  let backfilledInRun = 0;
  const results = [];

  for (const mb of mailboxes) {
    const cursor: GraphMailboxCursor = { ...(mb.sync_cursor ?? {}) };
    const folderCounts: Record<string, number> = {};
    let backfillForwarded = 0;
    let backfillRan = false;
    let backfillError: string | null = null;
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
          try {
            await forwardToImapSync(
              payload as unknown as Record<string, unknown>,
            );
          } catch (fwdErr) {
            console.error(
              `[m365_graph_sync] forward error mailbox=${mb.email_address}:`,
              fwdErr instanceof Error ? fwdErr.message : fwdErr,
            );
          }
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
      backfilledInRun < 2 &&
      Date.now() - requestStartedMs < 25_000 &&
      (forceBackfill ||
        cursor.contact_backfill_version !== CONTACT_BACKFILL_VERSION);

    if (shouldBackfillThisMailbox && backfillTargets) {
      backfillRan = true;
      backfilledInRun += 1;
      try {
        for (const folder of ["inbox", "sentitems"] as const) {
          const matchedHeaders = await scanGraphFolderHeadersForTargets({
            accessToken,
            mailbox: mb.email_address,
            folder,
            targets: backfillTargets,
            maxPages: 12,
            maxMatches: 80,
          });

          // Oldest first so conversation notes appear in chronological order
          matchedHeaders.reverse();

          for (const headerMsg of matchedHeaders) {
            const msgIdCandidate =
              headerMsg.internetMessageId?.trim() ||
              `<graph-${headerMsg.id}@${normalizeEmail(mb.email_address)}>`;
            if (alreadyMatchedIds.has(msgIdCandidate)) {
              continue;
            }

            const fullMsg = await hydrateGraphMessageBody({
              accessToken,
              mailbox: mb.email_address,
              msg: headerMsg,
            });
            const payload = normalizeGraphMessage(
              fullMsg,
              mb.email_address,
              folder,
            );

            if (!dryRun) {
              try {
                await forwardToImapSync(
                  payload as unknown as Record<string, unknown>,
                );
                alreadyMatchedIds.add(payload.message_id);
                backfillForwarded += 1;
              } catch (fwdErr) {
                console.error(
                  `[m365_graph_sync] backfill forward error mailbox=${mb.email_address}:`,
                  fwdErr instanceof Error ? fwdErr.message : fwdErr,
                );
              }
            }
          }
        }
        cursor.contact_backfill_version = CONTACT_BACKFILL_VERSION;
        cursor.contact_backfill_at = new Date().toISOString();
      } catch (bfErr) {
        backfillError = String(
          bfErr instanceof Error ? bfErr.message : bfErr,
        ).slice(0, 240);
        console.error(
          `[m365_graph_sync] backfill error mailbox=${mb.email_address}:`,
          backfillError,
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
      backfill_error: backfillError,
      backfill_completed:
        cursor.contact_backfill_version === CONTACT_BACKFILL_VERSION,
      had_error: hadError,
      error_kind: errorKind,
    });
  }

  return jsonResponse({ status: "ok", dry_run: dryRun, mailboxes: results });
});
