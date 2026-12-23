function normalizeEmail(value) {
  return String(value ?? "").trim().toLowerCase();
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

/**
 * Checks whether an email address is excluded from syncing (e.g. businesswisser.de
 * or explicitly blocked mailboxes).
 */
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

/**
 * Builds the effective IMAP account list combining:
 * 1. Explicit MAIL_SYNC_ACCOUNTS_JSON entries (take priority for overrides)
 * 2. Active IMAP rows from public.mailboxes using the verified Mailcheap login format:
 *    full email address as `user` and current master password as `pass`
 *    (no Dovecot `user*masteruser` syntax).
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

  // First add DB mailboxes backed by the shared Mailcheap master password
  if (Array.isArray(dbMailboxes) && masterPassword) {
    for (const row of dbMailboxes) {
      const mailbox = normalizeEmail(row?.email_address);
      if (row?.provider !== "imap" || row?.status !== "active") continue;
      if (row?.sync_runtime && row.sync_runtime !== "railway_imap") continue;
      if (isBlocked(mailbox)) continue;

      const lookback = Number.isFinite(Number(row?.initial_lookback_days))
        ? Math.min(90, Math.max(0, Number(row.initial_lookback_days)))
        : defaultLookbackDays;

      byMailbox.set(mailbox, {
        mailboxId: row.id ?? null,
        mailbox,
        host: row.imap_host || defaultHost,
        port: Number(row.imap_port || defaultPort),
        secure: true,
        // Verified Mailcheap format (Mail-Admin, 23.12.2026):
        // full email address + current master password (no user*masteruser)
        user: mailbox,
        pass: masterPassword,
        initialLookbackDays: lookback,
        consecutiveSyncFailures: Number(row.consecutive_sync_failures ?? 0),
        source: "db_master",
      });
    }
  }

  // Then apply explicit env overrides (preserves backwards compatibility)
  if (Array.isArray(envAccounts)) {
    for (const entry of envAccounts) {
      const mailbox = normalizeEmail(entry?.mailbox ?? entry?.user);
      if (isBlocked(mailbox)) continue;
      const pass = entry?.pass || masterPassword;
      if (!pass) continue;

      const existing = byMailbox.get(mailbox);
      byMailbox.set(mailbox, {
        mailboxId: existing?.mailboxId ?? null,
        mailbox,
        host: entry?.host || existing?.host || defaultHost,
        port: Number(entry?.port || existing?.port || defaultPort),
        secure: entry?.secure !== false,
        user: entry?.user || mailbox,
        pass,
        folders: entry?.folders,
        initialLookbackDays:
          entry?.initialLookbackDays != null
            ? Math.min(90, Math.max(0, Number(entry.initialLookbackDays)))
            : (existing?.initialLookbackDays ?? defaultLookbackDays),
        consecutiveSyncFailures: existing?.consecutiveSyncFailures ?? 0,
        source: "env",
      });
    }
  }

  return Array.from(byMailbox.values());
}
