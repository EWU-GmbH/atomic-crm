import { syncMailboxAccount } from "./imapClient.mjs";

const IMAP_SYNC_URL = process.env.ATOMIC_CRM_IMAP_SYNC_URL;
const IMAP_SYNC_SECRET = process.env.IMAP_SYNC_SHARED_SECRET;
const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const POLL_INTERVAL_MS = Number(process.env.MAIL_SYNC_POLL_INTERVAL_MS || 120_000);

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
  const accounts = loadAccountsFromEnv();
  if (accounts.length === 0) {
    console.warn("[imap-worker] MAIL_SYNC_ACCOUNTS_JSON is empty, skipping cycle");
    return;
  }

  for (const account of accounts) {
    await syncMailboxAccount({
      account,
      loadCursor,
      saveCursor,
      forwardEmail,
    });
  }
}

async function main() {
  const missing = [
    !IMAP_SYNC_URL && "ATOMIC_CRM_IMAP_SYNC_URL",
    !IMAP_SYNC_SECRET && "IMAP_SYNC_SHARED_SECRET",
    !SUPABASE_URL && "SUPABASE_URL",
    !SUPABASE_SERVICE_ROLE_KEY && "SUPABASE_SERVICE_ROLE_KEY",
  ].filter(Boolean);

  if (missing.length > 0) {
    console.error(`[imap-worker] Missing required env vars: ${missing.join(", ")}`);
    process.exit(1);
  }

  const runOnce = process.argv.includes("--once");
  await runSyncCycle();

  if (!runOnce) {
    setInterval(() => {
      runSyncCycle().catch((err) => {
        console.error(`[imap-worker] unhandled cycle error: ${err?.message ?? err}`);
      });
    }, POLL_INTERVAL_MS);
  }
}

main().catch((err) => {
  console.error(`[imap-worker] fatal startup error: ${err?.message ?? err}`);
  process.exit(1);
});
