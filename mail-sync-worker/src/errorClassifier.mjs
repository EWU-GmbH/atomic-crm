const TRANSIENT_CODES = new Set([
  "ETIMEOUT",
  "ETIMEDOUT",
  "ECONNRESET",
  "ECONNREFUSED",
  "EPIPE",
  "ENOTFOUND",
  "EAI_AGAIN",
  "EHOSTUNREACH",
  "ENETUNREACH",
]);

const AUTH_PATTERNS = [
  "authenticationfailed",
  "authentication failed",
  "invalid credentials",
  "login failed",
  "auth",
];

/**
 * Classifies ImapFlow/socket errors following the verified CDS PR #1587 pattern:
 * ETIMEOUT and network resets are treated as transient_network so the UID cursor
 * stays intact and remaining mailboxes continue syncing.
 */
export function classifyImapError(error) {
  const code = String(error?.code ?? error?.responseStatus ?? "").toUpperCase();
  const message = String(error?.message ?? error ?? "").toLowerCase();

  if (
    TRANSIENT_CODES.has(code) ||
    message.includes("etimeout") ||
    message.includes("timed out") ||
    message.includes("socket timeout") ||
    message.includes("connection closed") ||
    message.includes("econnreset")
  ) {
    return "transient_network";
  }

  if (
    error?.authenticationFailed === true ||
    AUTH_PATTERNS.some((pattern) => message.includes(pattern))
  ) {
    return "auth_failed";
  }

  return "unknown";
}

/**
 * Computes the safe initial last_uid when a folder has no persisted cursor yet
 * or when UIDVALIDITY changed, preventing accidental ingestion of years of old mail.
 * - lookbackDays <= 0: start from "now" (uidNext - 1)
 * - lookbackDays > 0: start directly before the earliest UID matching SEARCH SINCE
 */
export function computeInitialLastUid({
  uidNext,
  matchingUids = [],
  lookbackDays = 0,
}) {
  const safeUidNext = Number.isFinite(Number(uidNext))
    ? Math.max(1, Number(uidNext))
    : 1;
  const tailUid = Math.max(0, safeUidNext - 1);

  if (!Number.isFinite(Number(lookbackDays)) || Number(lookbackDays) <= 0) {
    return tailUid;
  }

  const numeric = (Array.isArray(matchingUids) ? matchingUids : [])
    .map((u) => Number(u))
    .filter((u) => Number.isFinite(u) && u > 0);

  if (numeric.length === 0) {
    return tailUid;
  }

  return Math.max(0, Math.min(...numeric) - 1);
}

/**
 * Computes the next IMAP UID fetch range from the persisted cursor and mailbox UIDVALIDITY.
 * Returns null if no newer messages exist.
 * When options.initialLastUid is provided and the folder is uninitialized or UIDVALIDITY changed,
 * uses that safe boundary instead of starting at UID 1.
 */
export function computeUidFetchRange(cursor, mailboxStatus, options = {}) {
  const uidNext = Number(mailboxStatus?.uidNext ?? 1);
  const currentValidity =
    mailboxStatus?.uidValidity != null
      ? Number(mailboxStatus.uidValidity)
      : null;

  const sameValidity =
    cursor &&
    cursor.uid_validity != null &&
    currentValidity != null &&
    Number(cursor.uid_validity) === currentValidity;

  const hasInitialOverride =
    options?.initialLastUid != null && Number.isFinite(Number(options.initialLastUid));

  const lastUid = sameValidity
    ? Number(cursor.last_uid ?? 0)
    : hasInitialOverride
      ? Math.max(0, Number(options.initialLastUid))
      : 0;

  const startUid = lastUid + 1;

  if (uidNext <= startUid) {
    return null;
  }

  return {
    startUid,
    range: `${startUid}:*`,
    uidValidity: currentValidity,
    resetDueToValidityChange: Boolean(cursor && !sameValidity),
  };
}
