import http from "node:http";
import { syncMailboxAccount } from "./imapClient.mjs";

const IMAP_SYNC_URL = process.env.ATOMIC_CRM_IMAP_SYNC_URL;
const IMAP_SYNC_SECRET = process.env.IMAP_SYNC_SHARED_SECRET;
const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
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

function loadAccountsFromEnv() {
  const raw = process.env.MAIL_SYNC_ACCOUNTS_JSON;
  if (!raw) return [];
  const parsed = JSON.parse(raw);
  if (!Array.isArray(parsed)) {
    throw new Error("MAIL_SYNC_ACCOUNTS_JSON must be a JSON array");
  }
  return parsed;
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

async function runSyncCycle() {
  if (cycleInProgress || stopping) {
    return;
  }

  cycleInProgress = true;
  lastCycleStartedAt = new Date().toISOString();
  lastCycleError = null;

  try {
    const accounts = loadAccountsFromEnv();
    configuredAccountCount = accounts.length;

    if (accounts.length === 0) {
      console.warn(
        "[imap-worker] MAIL_SYNC_ACCOUNTS_JSON is empty, skipping cycle",
      );
      lastAccountSummaries = [];
      return;
    }

    const summaries = [];
    for (const account of accounts) {
      if (stopping) break;
      const summary = await syncMailboxAccount({
        account,
        loadCursor,
        saveCursor,
        forwardEmail,
        maxMessagesPerFolder: MAX_MESSAGES_PER_FOLDER,
        initialLookbackDays: INITIAL_LOOKBACK_DAYS,
        dryRun: DRY_RUN,
      });
      summaries.push(summary);
    }
    lastAccountSummaries = summaries;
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
        poll_interval_ms: POLL_INTERVAL_MS,
        initial_lookback_days: INITIAL_LOOKBACK_DAYS,
        configured_accounts: configuredAccountCount,
        cycle_in_progress: cycleInProgress,
        last_cycle_started_at: lastCycleStartedAt,
        last_cycle_finished_at: lastCycleFinishedAt,
        last_cycle_error: lastCycleError,
        accounts: lastAccountSummaries.map((item) => ({
          mailbox: item.mailbox,
          folders_scanned: item.foldersScanned,
          synced_count: item.syncedCount,
          had_error: item.hadError,
          error_class: item.errorClass,
        })),
      }),
    );
  });

  server.listen(PORT, "0.0.0.0", () => {
    console.info(`[imap-worker] health endpoint listening on :${PORT}/health`);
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
      console.info(`[imap-worker] received ${signal}, shutting down`);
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
