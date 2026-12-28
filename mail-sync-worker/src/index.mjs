import http from "node:http";
import {
  buildBackfillSearchBatches,
  CONTACT_BACKFILL_VERSION,
  parseCsvSet,
  resolveImapAccounts,
} from "./accountResolver.mjs";
import { syncMailboxAccount } from "./imapClient.mjs";

const IMAP_SYNC_URL = process.env.ATOMIC_CRM_IMAP_SYNC_URL;
const IMAP_SYNC_SECRET = process.env.IMAP_SYNC_SHARED_SECRET;
const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const MAILCHEAP_IMAP_MASTER_PASS = process.env.MAILCHEAP_IMAP_MASTER_PASS || "";
const USE_DB_MAILBOXES = process.env.MAIL_SYNC_USE_DB_MAILBOXES === "true";
const TRIGGER_M365_GRAPH = process.env.MAIL_SYNC_TRIGGER_M365_GRAPH !== "false";
const ENABLE_CONTACT_BACKFILL =
  process.env.MAIL_SYNC_CONTACT_BACKFILL !== "false";
const MAX_BACKFILL_ACCOUNTS_PER_CYCLE = Math.min(
  100,
  Math.max(1, Number(process.env.MAIL_SYNC_MAX_BACKFILL_ACCOUNTS || 60)),
);
const M365_GRAPH_SYNC_URL =
  process.env.ATOMIC_CRM_M365_GRAPH_SYNC_URL ||
  (SUPABASE_URL
    ? `${SUPABASE_URL.replace(/\/+$/, "")}/functions/v1/m365_graph_sync`
    : "");
const DEFAULT_IMAP_HOST =
  process.env.MAIL_SYNC_DEFAULT_HOST || "server.ewu.email";
const DEFAULT_IMAP_PORT = Number(process.env.MAIL_SYNC_DEFAULT_PORT || 993);
const EXCLUDED_ADDRESSES = parseCsvSet(
  process.env.MAIL_SYNC_EXCLUDED_ADDRESSES,
);
const EXCLUDED_DOMAINS = parseCsvSet(
  process.env.MAIL_SYNC_EXCLUDED_DOMAINS || "businesswisser.de",
);
const POLL_INTERVAL_MS = Math.max(
  30_000,
  Number(process.env.MAIL_SYNC_POLL_INTERVAL_MS || 120_000),
);
const INITIAL_LOOKBACK_DAYS = Math.min(
  90,
  Math.max(0, Number(process.env.MAIL_SYNC_INITIAL_LOOKBACK_DAYS || 0)),
);
const MAX_MESSAGES_PER_FOLDER = Math.min(
  200,
  Math.max(1, Number(process.env.MAIL_SYNC_MAX_MESSAGES_PER_FOLDER || 50)),
);
const PORT = Number(process.env.PORT || 3001);
const DRY_RUN =
  process.argv.includes("--dry-run") ||
  process.env.MAIL_SYNC_DRY_RUN === "true";

let stopping = false;
let cycleInProgress = false;
let lastCycleStartedAt = null;
let lastCycleFinishedAt = null;
let lastCycleError = null;
let lastAccountSummaries = [];
let configuredAccountCount = 0;
let lastM365Summary = null;

function loadEnvAccounts() {
  const raw = process.env.MAIL_SYNC_ACCOUNTS_JSON;
  if (!raw) return [];
  const parsed = JSON.parse(raw);
  if (!Array.isArray(parsed)) {
    throw new Error("MAIL_SYNC_ACCOUNTS_JSON must be a JSON array");
  }
  return parsed;
}

async function loadDbMailboxes() {
  if (!USE_DB_MAILBOXES) return [];

  const rpcUrl = `${SUPABASE_URL}/rest/v1/rpc/get_active_imap_mailboxes_with_credentials`;
  const rpcRes = await fetch(rpcUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
    },
    body: "{}",
  });

  if (rpcRes.ok) {
    return await rpcRes.json();
  }

  const url = new URL(`${SUPABASE_URL}/rest/v1/mailboxes`);
  url.searchParams.set("provider", "eq.imap");
  url.searchParams.set("status", "eq.active");
  url.searchParams.set("sync_runtime", "eq.railway_imap");
  url.searchParams.set("order", "email_address.asc");

  const res = await fetch(url, {
    headers: {
      apikey: SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
    },
  });

  if (!res.ok) {
    throw new Error(`Failed to load mailboxes (${res.status})`);
  }

  return await res.json();
}

async function loadBackfillSearchBatches() {
  const headers = {
    apikey: SUPABASE_SERVICE_ROLE_KEY,
    Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
  };
  const [contactsRes, companiesRes] = await Promise.all([
    fetch(`${SUPABASE_URL}/rest/v1/contacts?select=id,sales_id,email_jsonb`, {
      headers,
    }),
    fetch(`${SUPABASE_URL}/rest/v1/companies?select=id,sales_id,website`, {
      headers,
    }),
  ]);

  if (!contactsRes.ok || !companiesRes.ok) {
    throw new Error(
      `Failed to load contacts/companies for backfill (${contactsRes.status}/${companiesRes.status})`,
    );
  }

  const [contacts, companies] = await Promise.all([
    contactsRes.json(),
    companiesRes.json(),
  ]);

  return buildBackfillSearchBatches({ contacts, companies, batchSize: 5 });
}

async function updateMailboxHealth(account, summary) {
  if (!account.mailboxId) return;
  const nowIso = new Date().toISOString();
  const nextCursor = summary.backfillCompleted
    ? {
        ...(account.syncCursor ?? {}),
        contact_backfill_version: CONTACT_BACKFILL_VERSION,
        contact_backfill_at: nowIso,
      }
    : undefined;

  const patch = summary.hadError
    ? {
        last_sync_at: nowIso,
        last_error_at: nowIso,
        last_error_kind: summary.errorClass || "unknown",
        sync_error: summary.errorMessage || "IMAP sync error",
        consecutive_sync_failures:
          Number(account.consecutiveSyncFailures ?? 0) + 1,
      }
    : {
        last_sync_at: nowIso,
        last_success_at: nowIso,
        last_error_kind: null,
        sync_error: null,
        consecutive_sync_failures: 0,
        ...(nextCursor ? { sync_cursor: nextCursor } : {}),
      };

  const url = new URL(`${SUPABASE_URL}/rest/v1/mailboxes`);
  url.searchParams.set("id", `eq.${account.mailboxId}`);

  const res = await fetch(url, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      apikey: SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
    },
    body: JSON.stringify(patch),
  });

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`Failed to update mailbox health (${res.status}): ${text}`);
  }
}

async function loadCursor(mailbox, folder) {
  const url = new URL(`${SUPABASE_URL}/rest/v1/email_sync_cursors`);
  url.searchParams.set("mailbox", `eq.${mailbox.toLowerCase()}`);
  url.searchParams.set("folder", `eq.${folder}`);
  url.searchParams.set("limit", "1");

  const res = await fetch(url, {
    headers: {
      apikey: SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
    },
  });

  if (!res.ok) {
    throw new Error(`Failed to load cursor (${res.status})`);
  }

  const rows = await res.json();
  return rows[0] ?? null;
}

async function saveCursor(record) {
  const url = `${SUPABASE_URL}/rest/v1/email_sync_cursors?on_conflict=mailbox,folder`;
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
      Prefer: "resolution=merge-duplicates",
    },
    body: JSON.stringify({
      ...record,
      mailbox: record.mailbox.toLowerCase(),
      updated_at: new Date().toISOString(),
    }),
  });

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`Failed to save cursor (${res.status}): ${text}`);
  }
}

async function forwardEmail(payload) {
  const res = await fetch(IMAP_SYNC_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${IMAP_SYNC_SECRET}`,
    },
    body: JSON.stringify(payload),
  });

  if (!res.ok && res.status !== 202) {
    const text = await res.text().catch(() => "");
    throw new Error(`imap_sync rejected message (${res.status}): ${text}`);
  }
}

async function triggerM365GraphSync() {
  if (!TRIGGER_M365_GRAPH || !M365_GRAPH_SYNC_URL) {
    return null;
  }

  const startedAt = new Date().toISOString();
  try {
    let lastStatus = 200;
    let mailboxes = [];
    let totalBackfillForwarded = 0;

    // Run up to 4 passes if M365 mailboxes still need one-time contact backfill (3 per pass = up to 12 mailboxes)
    for (let pass = 0; pass < 4; pass += 1) {
      if (stopping) break;
      const res = await fetch(M365_GRAPH_SYNC_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${IMAP_SYNC_SECRET}`,
        },
        body: JSON.stringify({
          dry_run: DRY_RUN,
          backfill_contacts: ENABLE_CONTACT_BACKFILL,
          max_backfill_mailboxes: 3,
          max_per_folder: Math.min(100, MAX_MESSAGES_PER_FOLDER),
        }),
      });

      lastStatus = res.status;
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        const errorMsg =
          data?.error || `m365_graph_sync failed with HTTP ${res.status}`;
        console.error(`[imap-worker] m365_graph_sync error: ${errorMsg}`);
        return {
          started_at: startedAt,
          finished_at: new Date().toISOString(),
          ok: false,
          status: res.status,
          error: String(errorMsg).slice(0, 240),
          mailboxes_count: 0,
          error_mailboxes: 0,
        };
      }

      mailboxes = Array.isArray(data?.mailboxes) ? data.mailboxes : [];
      for (const m of mailboxes) {
        totalBackfillForwarded += Number(m?.backfill_forwarded ?? 0);
      }

      const pendingBackfill =
        ENABLE_CONTACT_BACKFILL &&
        mailboxes.some((m) => !m?.had_error && !m?.backfill_completed);
      if (!pendingBackfill) {
        break;
      }
    }

    const errorMailboxes = mailboxes.filter((m) => m?.had_error).length;
    return {
      started_at: startedAt,
      finished_at: new Date().toISOString(),
      ok: errorMailboxes === 0,
      status: lastStatus,
      error: null,
      mailboxes_count: mailboxes.length,
      error_mailboxes: errorMailboxes,
      backfill_forwarded: totalBackfillForwarded,
    };
  } catch (err) {
    const errorMsg = String(err?.message ?? err).slice(0, 240);
    console.error(`[imap-worker] m365_graph_sync request failed: ${errorMsg}`);
    return {
      started_at: startedAt,
      finished_at: new Date().toISOString(),
      ok: false,
      status: 0,
      error: errorMsg,
      mailboxes_count: 0,
      error_mailboxes: 0,
    };
  }
}

async function runSyncCycle() {
  if (cycleInProgress || stopping) {
    return;
  }

  cycleInProgress = true;
  lastCycleStartedAt = new Date().toISOString();
  lastCycleError = null;

  try {
    // Run M365 Graph first so @karriere.haus completes immediately (<15s), then IMAP
    if (!stopping) {
      lastM365Summary = await triggerM365GraphSync();
    }

    const envAccounts = loadEnvAccounts();
    const dbMailboxes = await loadDbMailboxes();
    const accounts = resolveImapAccounts({
      envAccounts,
      dbMailboxes,
      masterPassword: MAILCHEAP_IMAP_MASTER_PASS,
      defaultHost: DEFAULT_IMAP_HOST,
      defaultPort: DEFAULT_IMAP_PORT,
      defaultLookbackDays: INITIAL_LOOKBACK_DAYS,
      excludedAddresses: EXCLUDED_ADDRESSES,
      excludedDomains: EXCLUDED_DOMAINS,
    });
    configuredAccountCount = accounts.length;

    const needsImapBackfill =
      ENABLE_CONTACT_BACKFILL &&
      accounts.some(
        (acc) =>
          acc.syncCursor?.contact_backfill_version !== CONTACT_BACKFILL_VERSION,
      );

    let backfillBatches = null;
    if (needsImapBackfill) {
      try {
        backfillBatches = await loadBackfillSearchBatches();
      } catch (bfLoadErr) {
        console.error(
          `[imap-worker] failed to load backfill targets: ${bfLoadErr?.message ?? bfLoadErr}`,
        );
      }
    }

    if (accounts.length === 0) {
      console.warn(
        "[imap-worker] No active IMAP accounts configured, skipping IMAP part",
      );
      lastAccountSummaries = [];
    } else {
      const summaries = [];
      let backfilledAccountsInCycle = 0;

      for (const account of accounts) {
        if (stopping) break;
        const accountNeedsBackfill =
          ENABLE_CONTACT_BACKFILL &&
          Array.isArray(backfillBatches) &&
          backfillBatches.length > 0 &&
          backfilledAccountsInCycle < MAX_BACKFILL_ACCOUNTS_PER_CYCLE &&
          account.syncCursor?.contact_backfill_version !==
            CONTACT_BACKFILL_VERSION;

        if (accountNeedsBackfill) {
          backfilledAccountsInCycle += 1;
        }

        const summary = await syncMailboxAccount({
          account,
          loadCursor,
          saveCursor,
          forwardEmail,
          onMailboxResult: account.mailboxId ? updateMailboxHealth : undefined,
          maxMessagesPerFolder: MAX_MESSAGES_PER_FOLDER,
          initialLookbackDays: INITIAL_LOOKBACK_DAYS,
          backfillBatches: accountNeedsBackfill ? backfillBatches : null,
          dryRun: DRY_RUN,
        });
        summaries.push(summary);
      }
      lastAccountSummaries = summaries;
    }
  } catch (err) {
    lastCycleError = String(err?.message ?? err).slice(0, 300);
    console.error(`[imap-worker] cycle error: ${lastCycleError}`);
  } finally {
    cycleInProgress = false;
    lastCycleFinishedAt = new Date().toISOString();
  }
}

function startHealthServer() {
  const server = http.createServer((req, res) => {
    if (req.url !== "/health") {
      res.writeHead(404, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "Not Found" }));
      return;
    }

    res.writeHead(200, {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    });
    res.end(
      JSON.stringify({
        status: "ok",
        service: "atomic-crm-mail-sync",
        dry_run: DRY_RUN,
        use_db_mailboxes: USE_DB_MAILBOXES,
        trigger_m365_graph: TRIGGER_M365_GRAPH,
        contact_backfill_version: CONTACT_BACKFILL_VERSION,
        poll_interval_ms: POLL_INTERVAL_MS,
        initial_lookback_days: INITIAL_LOOKBACK_DAYS,
        configured_accounts: configuredAccountCount,
        cycle_in_progress: cycleInProgress,
        last_cycle_started_at: lastCycleStartedAt,
        last_cycle_finished_at: lastCycleFinishedAt,
        last_cycle_error: lastCycleError,
        m365_graph: lastM365Summary,
        accounts: lastAccountSummaries.map((item) => ({
          mailbox: item.mailbox,
          folders_scanned: item.foldersScanned,
          synced_count: item.syncedCount,
          backfill_synced_count: item.backfillSyncedCount ?? 0,
          backfill_completed: Boolean(item.backfillCompleted),
          had_error: item.hadError,
          error_class: item.errorClass,
        })),
      }),
    );
  });

  server.listen(PORT, "0.0.0.0", () => {
    console.warn(`[imap-worker] health endpoint listening on :${PORT}/health`);
  });

  return server;
}

async function main() {
  const missing = [
    !IMAP_SYNC_URL && "ATOMIC_CRM_IMAP_SYNC_URL",
    !IMAP_SYNC_SECRET && "IMAP_SYNC_SHARED_SECRET",
    !SUPABASE_URL && "SUPABASE_URL",
    !SUPABASE_SERVICE_ROLE_KEY && "SUPABASE_SERVICE_ROLE_KEY",
  ].filter(Boolean);

  if (missing.length > 0) {
    console.error(
      `[imap-worker] Missing required env vars: ${missing.join(", ")}`,
    );
    process.exit(1);
  }

  const runOnce = process.argv.includes("--once");

  if (runOnce) {
    await runSyncCycle();
    return;
  }

  const server = startHealthServer();

  for (const signal of ["SIGTERM", "SIGINT"]) {
    process.on(signal, () => {
      console.warn(`[imap-worker] received ${signal}, shutting down`);
      stopping = true;
      server.close();
    });
  }

  await runSyncCycle();

  const timer = setInterval(() => {
    if (stopping) {
      clearInterval(timer);
      return;
    }
    runSyncCycle().catch((err) => {
      console.error(
        `[imap-worker] unhandled cycle error: ${err?.message ?? err}`,
      );
    });
  }, POLL_INTERVAL_MS);
}

main().catch((err) => {
  console.error(`[imap-worker] fatal startup error: ${err?.message ?? err}`);
  process.exit(1);
});
