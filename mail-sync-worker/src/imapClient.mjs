import { ImapFlow } from "imapflow";
import { simpleParser } from "mailparser";
import { classifyImapError, computeUidFetchRange } from "./errorClassifier.mjs";

const DEFAULT_FOLDERS = [
  { name: "INBOX", direction: "inbound" },
  { name: "Sent", direction: "outbound" },
];

function extractAddresses(addressObject) {
  if (!addressObject?.value || !Array.isArray(addressObject.value)) {
    return [];
  }
  return addressObject.value
    .map((entry) => String(entry?.address ?? "").trim().toLowerCase())
    .filter((email) => email.includes("@"));
}

/**
 * Syncs a single IMAP account strictly read-only:
 * - Registers client.on('error') BEFORE client.connect() (CDS PR #1587 fix)
 * - Opens folders read-only and fetches via BODY.PEEK[] (source: true)
 * - Uses client.close() instead of logout() when the connection is errored
 * - Preserves UID cursor per (mailbox, folder) on failure
 */
export async function syncMailboxAccount({
  account,
  loadCursor,
  saveCursor,
  forwardEmail,
  maxMessagesPerFolder = 50,
}) {
  const client = new ImapFlow({
    host: account.host || "server.ewu.email",
    port: Number(account.port || 993),
    secure: account.secure !== false,
    auth: {
      user: account.user,
      pass: account.pass,
    },
    logger: false,
    socketTimeout: 30_000,
  });

  let connectionError = null;

  // CRITICAL (PR #1587): register error listener BEFORE connect()
  client.on("error", (err) => {
    connectionError = err;
    const errorClass = classifyImapError(err);
    console.error(
      `[imap-worker] socket error mailbox=${account.mailbox} class=${errorClass} message=${err?.message ?? err}`,
    );
  });

  const folders =
    Array.isArray(account.folders) && account.folders.length > 0
      ? account.folders
      : DEFAULT_FOLDERS;

  let syncedCount = 0;

  try {
    await client.connect();

    for (const folderConfig of folders) {
      const folderName = folderConfig.name;
      const direction = folderConfig.direction || "inbound";
      const cursor = await loadCursor(account.mailbox, folderName);

      let lock = null;
      try {
        lock = await client.getMailboxLock(folderName, { readOnly: true });
        const status = client.mailbox;
        const plan = computeUidFetchRange(cursor, status);

        if (!plan) {
          await saveCursor({
            mailbox: account.mailbox,
            folder: folderName,
            uid_validity:
              status?.uidValidity != null ? Number(status.uidValidity) : null,
            last_uid: Number(cursor?.last_uid ?? 0),
            last_synced_at: new Date().toISOString(),
            last_error: null,
            error_class: null,
          });
          continue;
        }

        let highestUid = plan.startUid - 1;
        let fetchedInFolder = 0;

        // Read-only fetch: with readOnly lock + source: true, ImapFlow uses BODY.PEEK[]
        for await (const msg of client.fetch(
          plan.range,
          { uid: true, envelope: true, internalDate: true, source: true },
          { uid: true },
        )) {
          if (msg.uid < plan.startUid) continue;
          if (!msg.source) continue;

          const parsed = await simpleParser(msg.source);
          const fromList = extractAddresses(parsed.from);
          const toList = [
            ...extractAddresses(parsed.to),
            ...extractAddresses(parsed.cc),
          ];
          const messageId =
            parsed.messageId?.trim() ||
            `<uid-${msg.uid}-${plan.uidValidity ?? 0}@${account.mailbox}>`;

          await forwardEmail({
            message_id: messageId,
            mailbox: account.mailbox,
            direction,
            from_email: fromList[0] || account.mailbox,
            to_emails: toList,
            subject: parsed.subject || "",
            text_body: (parsed.text || "").slice(0, 12_000),
            received_at: (
              parsed.date ||
              msg.internalDate ||
              new Date()
            ).toISOString(),
          });

          if (msg.uid > highestUid) {
            highestUid = msg.uid;
          }
          syncedCount += 1;
          fetchedInFolder += 1;

          if (fetchedInFolder >= maxMessagesPerFolder) {
            break;
          }
        }

        await saveCursor({
          mailbox: account.mailbox,
          folder: folderName,
          uid_validity: plan.uidValidity,
          last_uid: highestUid,
          last_synced_at: new Date().toISOString(),
          last_error: null,
          error_class: null,
        });
      } catch (folderError) {
        const errorClass = classifyImapError(folderError);
        console.error(
          `[imap-worker] folder error mailbox=${account.mailbox} folder=${folderName} class=${errorClass} message=${folderError?.message ?? folderError}`,
        );
        await saveCursor({
          mailbox: account.mailbox,
          folder: folderName,
          uid_validity: cursor?.uid_validity ?? null,
          last_uid: Number(cursor?.last_uid ?? 0),
          last_synced_at: cursor?.last_synced_at ?? null,
          last_error: String(folderError?.message ?? folderError).slice(0, 500),
          error_class: errorClass,
        });
        if (errorClass === "transient_network") {
          connectionError = folderError;
          break;
        }
      } finally {
        if (lock) {
          lock.release();
        }
      }
    }
  } catch (err) {
    connectionError = err;
    const errorClass = classifyImapError(err);
    console.error(
      `[imap-worker] account error mailbox=${account.mailbox} class=${errorClass} message=${err?.message ?? err}`,
    );
  } finally {
    // CRITICAL (PR #1587): use close() instead of logout() on errored connection
    if (connectionError) {
      try {
        client.close();
      } catch {
        // ignore close error on already dead socket
      }
    } else {
      try {
        await client.logout();
      } catch {
        try {
          client.close();
        } catch {
          // ignore
        }
      }
    }
  }

  return {
    mailbox: account.mailbox,
    syncedCount,
    hadError: Boolean(connectionError),
  };
}
