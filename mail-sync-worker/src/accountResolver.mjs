export const CONTACT_BACKFILL_VERSION = "2026-12-28-v1";

const INTERNAL_DOMAINS = new Set([
  "ewu-web.de",
  "karriere.haus",
  "ewu.email",
  "ewu.tools",
  "businesswisser.de",
  "businesswisser.com",
]);

const GENERIC_EMAIL_DOMAINS = new Set([
  "gmail.com",
  "googlemail.com",
  "gmx.de",
  "gmx.net",
  "gmx.at",
  "gmx.ch",
  "web.de",
  "outlook.com",
  "outlook.de",
  "hotmail.com",
  "hotmail.de",
  "live.com",
  "live.de",
  "msn.com",
  "icloud.com",
  "me.com",
  "mac.com",
  "t-online.de",
  "yahoo.com",
  "yahoo.de",
  "posteo.de",
  "proton.me",
  "protonmail.com",
  "freenet.de",
  "arcor.de",
  "vodafone.de",
  "kabelmail.de",
  "aol.com",
  "aol.de",
  "mail.de",
  "1und1.de",
  "ionos.de",
  "strato.de",
  "arbeitsagentur.de",
  "jobcenter-ge.de",
  "bund.de",
  "sachsen.de",
  "hamburg.de",
  "berlin.de",
  "koeln.de",
  "dresden.de",
  "leipzig.de",
]);

const DOMAIN_ALIASES = {
  "engagementstiftung-sachsen.de": ["es-sn.de"],
  "es-sn.de": ["engagementstiftung-sachsen.de"],
  "tu-ilmenau.de": ["tu-illmenau.de"],
  "tu-illmenau.de": ["tu-ilmenau.de"],
  "primobius.com": ["sms-group.com"],
  "asb-koeln.de": ["asj.de"],
  "galeria.de": ["karstadt.de"],
};

function normalizeEmail(value) {
  return String(value ?? "")
    .trim()
    .toLowerCase();
}

export function parseCsvSet(raw) {
  if (!raw) return new Set();
  return new Set(
    String(raw)
      .split(",")
      .map((entry) => entry.trim().toLowerCase())
      .filter(Boolean),
  );
}

export function isExcludedAddress(
  address,
  { excludedAddresses = new Set(), excludedDomains = new Set() } = {},
) {
  const normalized = normalizeEmail(address);
  if (!normalized || !normalized.includes("@")) return true;
  if (excludedAddresses.has(normalized)) return true;
  const domain = normalized.slice(normalized.lastIndexOf("@") + 1);
  for (const excluded of excludedDomains) {
    if (domain === excluded || domain.endsWith(`.${excluded}`)) {
      return true;
    }
  }
  return false;
}

function isInternalDomain(domain) {
  for (const internal of INTERNAL_DOMAINS) {
    if (domain === internal || domain.endsWith(`.${internal}`)) return true;
  }
  return false;
}

function isCorporateDomain(domain) {
  if (!domain || !domain.includes(".")) return false;
  if (isInternalDomain(domain)) return false;
  if (GENERIC_EMAIL_DOMAINS.has(domain)) return false;
  return true;
}

function extractDomainFromWebsite(website) {
  if (!website) return null;
  let cleaned = String(website).trim().toLowerCase();
  if (!cleaned) return null;
  if (!/^https?:\/\//.test(cleaned)) cleaned = `https://${cleaned}`;
  try {
    const host = new URL(cleaned).hostname.replace(/^www\./, "").trim();
    return isCorporateDomain(host) ? host : null;
  } catch {
    return null;
  }
}

export function buildBackfillSearchBatches({
  contacts = [],
  companies = [],
  batchSize = 5,
} = {}) {
  const domainSet = new Set();
  const exactEmailSet = new Set();

  const addDomainWithAliases = (dom) => {
    for (const candidate of [dom, ...(DOMAIN_ALIASES[dom] ?? [])]) {
      if (isCorporateDomain(candidate)) domainSet.add(candidate);
    }
  };

  for (const comp of companies) {
    const webDom = extractDomainFromWebsite(comp?.website);
    if (webDom) addDomainWithAliases(webDom);
  }

  for (const contact of contacts) {
    const entries = Array.isArray(contact?.email_jsonb)
      ? contact.email_jsonb
      : [];
    for (const entry of entries) {
      const email = normalizeEmail(entry?.email);
      if (!email.includes("@")) continue;
      const dom = email.slice(email.lastIndexOf("@") + 1);
      if (isInternalDomain(dom)) continue;
      if (isCorporateDomain(dom)) {
        addDomainWithAliases(dom);
      } else {
        exactEmailSet.add(email);
      }
    }
  }

  const domains = Array.from(domainSet).sort();
  const exactEmails = Array.from(exactEmailSet)
    .filter((email) => {
      const dom = email.slice(email.lastIndexOf("@") + 1);
      return !domains.some((d) => dom === d || dom.endsWith(`.${d}`));
    })
    .sort();

  const allTerms = [...domains, ...exactEmails];
  const batches = [];
  for (let i = 0; i < allTerms.length; i += batchSize) {
    batches.push(allTerms.slice(i, i + batchSize));
  }
  return batches;
}

export function buildImapOrTree(clauses) {
  if (!Array.isArray(clauses) || clauses.length === 0) return null;
  if (clauses.length === 1) return clauses[0];
  if (clauses.length === 2) return { or: [clauses[0], clauses[1]] };
  return { or: [clauses[0], buildImapOrTree(clauses.slice(1))] };
}

export function buildImapBackfillQuery(terms) {
  const clauses = [];
  for (const raw of terms ?? []) {
    const term = String(raw ?? "")
      .trim()
      .toLowerCase();
    if (!term) continue;
    clauses.push({ from: term }, { to: term }, { cc: term });
  }
  return buildImapOrTree(clauses);
}

/**
 * Builds the effective IMAP account list combining:
 * 1. Active IMAP rows from public.mailboxes / Vault RPC (per-mailbox decrypted password or master password)
 * 2. Explicit MAIL_SYNC_ACCOUNTS_JSON entries (take priority for overrides while preserving DB metadata)
 */
export function resolveImapAccounts({
  envAccounts = [],
  dbMailboxes = [],
  masterPassword = "",
  defaultHost = "server.ewu.email",
  defaultPort = 993,
  defaultLookbackDays = 0,
  excludedAddresses = new Set(),
  excludedDomains = new Set(["businesswisser.de"]),
} = {}) {
  const byMailbox = new Map();
  const dbMetadataByMailbox = new Map();
  const normalizedExcludedAddresses =
    excludedAddresses instanceof Set
      ? excludedAddresses
      : parseCsvSet(excludedAddresses);
  const normalizedExcludedDomains =
    excludedDomains instanceof Set
      ? excludedDomains
      : parseCsvSet(excludedDomains);

  const isBlocked = (email) =>
    isExcludedAddress(email, {
      excludedAddresses: normalizedExcludedAddresses,
      excludedDomains: normalizedExcludedDomains,
    });

  if (Array.isArray(dbMailboxes)) {
    for (const row of dbMailboxes) {
      const mailbox = normalizeEmail(row?.email_address);
      if (row?.provider && row.provider !== "imap") continue;
      if (row?.status && row.status !== "active") continue;
      if (row?.sync_runtime && row.sync_runtime !== "railway_imap") continue;
      if (isBlocked(mailbox)) continue;

      const lookback = Number.isFinite(Number(row?.initial_lookback_days))
        ? Math.min(90, Math.max(0, Number(row.initial_lookback_days)))
        : defaultLookbackDays;
      const syncCursor =
        row?.sync_cursor && typeof row.sync_cursor === "object"
          ? row.sync_cursor
          : {};

      dbMetadataByMailbox.set(mailbox, {
        mailboxId: row.id ?? null,
        host: row.imap_host || defaultHost,
        port: Number(row.imap_port || defaultPort),
        initialLookbackDays: lookback,
        consecutiveSyncFailures: Number(row.consecutive_sync_failures ?? 0),
        syncCursor,
      });

      const rowPassword = row?.imap_password || masterPassword;
      if (!rowPassword) continue;

      byMailbox.set(mailbox, {
        mailboxId: row.id ?? null,
        mailbox,
        host: row.imap_host || defaultHost,
        port: Number(row.imap_port || defaultPort),
        secure: true,
        user: row?.imap_username || mailbox,
        pass: rowPassword,
        initialLookbackDays: lookback,
        consecutiveSyncFailures: Number(row.consecutive_sync_failures ?? 0),
        syncCursor,
        source: row?.imap_password ? "db_vault" : "db_master",
      });
    }
  }

  // Apply explicit env overrides (preserves backwards compatibility & DB metadata)
  if (Array.isArray(envAccounts)) {
    for (const entry of envAccounts) {
      const mailbox = normalizeEmail(entry?.mailbox ?? entry?.user);
      if (isBlocked(mailbox)) continue;
      const existing = byMailbox.get(mailbox);
      const dbMeta = dbMetadataByMailbox.get(mailbox);
      const pass = entry?.pass || existing?.pass || masterPassword;
      if (!pass) continue;

      byMailbox.set(mailbox, {
        mailboxId: existing?.mailboxId ?? dbMeta?.mailboxId ?? null,
        mailbox,
        host: entry?.host || existing?.host || dbMeta?.host || defaultHost,
        port: Number(
          entry?.port || existing?.port || dbMeta?.port || defaultPort,
        ),
        secure: entry?.secure !== false,
        user: entry?.user || mailbox,
        pass,
        folders: entry?.folders,
        initialLookbackDays:
          entry?.initialLookbackDays != null
            ? Math.min(90, Math.max(0, Number(entry.initialLookbackDays)))
            : (existing?.initialLookbackDays ??
              dbMeta?.initialLookbackDays ??
              defaultLookbackDays),
        consecutiveSyncFailures:
          existing?.consecutiveSyncFailures ??
          dbMeta?.consecutiveSyncFailures ??
          0,
        syncCursor: existing?.syncCursor ?? dbMeta?.syncCursor ?? {},
        source: "env",
      });
    }
  }

  return Array.from(byMailbox.values());
}
