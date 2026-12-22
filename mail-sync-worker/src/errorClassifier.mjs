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
 * Computes the next IMAP UID fetch range from the persisted cursor and mailbox UIDVALIDITY.
 * Returns null if no newer messages exist.
 */
export function computeUidFetchRange(cursor, mailboxStatus) {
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

  const lastUid = sameValidity ? Number(cursor.last_uid ?? 0) : 0;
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
