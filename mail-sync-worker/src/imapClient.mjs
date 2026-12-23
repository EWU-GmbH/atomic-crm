import { ImapFlow } from "imapflow";
import { simpleParser } from "mailparser";
import {
  classifyImapError,
  computeInitialLastUid,
  computeUidFetchRange,
} from "./errorClassifier.mjs";
import { resolveSyncFolders } from "./folders.mjs";

function extractAddresses(addressObject) {
  if (!addressObject?.value || !Array.isArray(addressObject.value)) {
    return [];
  }
  return addressObject.value
    .map((entry) => String(entry?.address ?? "").trim().toLowerCase())
    .filter((email) => email.includes("@"));
}

function buildBodyPreview(text, maxLength = 240) {
  return String(text ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength);
}

function extractMinimalHeaders(parsed, messageId) {
  const headers = {};
  if (messageId) headers["message-id"] = messageId;
  const inReplyTo = parsed?.inReplyTo;
  if (inReplyTo) headers["in-reply-to"] = String(inReplyTo).slice(0, 500);
  const refs = parsed?.references;
  if (refs) {
    headers.references = Array.isArray(refs)
      ? refs.slice(-10).join(" ").slice(0, 1000)
      : String(refs).slice(0, 1000);
  }
  return headers;
}

async function resolveSafeInitialLastUid(client, status, direction, lookbackDays) {
  const uidNext = Number(status?.uidNext ?? 1);
  if (!lookbackDays || lookbackDays <= 0) {
    return computeInitialLastUid({ uidNext, lookbackDays: 0 });
  }

  const sinceDate = new Date(Date.now() - lookbackDays * 86_400_000);
  const query =
    direction === "outbound" ? { sentSince: sinceDate } : { since: sinceDate };

  const uids = await client.search(query, { uid: true });
  return computeInitialLastUid({
    uidNext,
    matchingUids: Array.isArray(uids) ? uids : [],
    lookbackDays,
  });
}

/**
 * Syncs a single IMAP account strictly read-only:
 * - Registers client.on('error') BEFORE client.connect() (CDS PR #1587 fix)
 * - Auto-discovers INBOX and \Sent folders unless account.folders is explicitly set
 * - Opens folders read-only and fetches via BODY.PEEK[] (source: true)
 * - Protects against historical archive ingestion via initialLookbackDays (default 0 = start from now)
 * - Uses client.close() instead of logout() when the connection is errored
 * - Preserves UID cursor per (mailbox, folder) on failure
 */
export async function syncMailboxAccount({
  account,
  loadCursor,
  saveCursor,
  forwardEmail,
  onMailboxResult,
  maxMessagesPerFolder = 50,
  initialLookbackDays = 0,
  dryRun = false,
}) {
  const effectiveLookbackDays =
    account?.initialLookbackDays != null
      ? Math.min(90, Math.max(0, Number(account.initialLookbackDays)))
      : initialLookbackDays;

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
  let errorClass = null;

  // CRITICAL (PR #1587): register error listener BEFORE connect()
  client.on("error", (err) => {
    connectionError = err;
    errorClass = classifyImapError(err);
    console.error(
      `[imap-worker] socket error mailbox=${account.mailbox} class=${errorClass} message=${err?.message ?? err}`,
    );
  });

  let syncedCount = 0;
  let foldersScanned = 0;
  let initializedFolders = 0;

  try {
    await client.connect();

    const boxes =
      Array.isArray(account.folders) && account.folders.length > 0
        ? []
        : await client.list();
    const folders = resolveSyncFolders(boxes, account.folders);

    for (const folderConfig of folders) {
      const folderName = folderConfig.name;
      const direction = folderConfig.direction || "inbound";
      const cursor = await loadCursor(account.mailbox, folderName);

      let lock = null;
      try {
        lock = await client.getMailboxLock(folderName, { readOnly: true });
        foldersScanned += 1;

        const status = client.mailbox;
        const currentValidity =
          status?.uidValidity != null ? Number(status.uidValidity) : null;
        const needsInitialization =
          !cursor ||
          cursor.uid_validity == null ||
          currentValidity == null ||
          Number(cursor.uid_validity) !== currentValidity;

        let initialLastUid;
        if (needsInitialization) {
          initialLastUid = await resolveSafeInitialLastUid(
            client,
            status,
            direction,
            effectiveLookbackDays,
          );
          initializedFolders += 1;
        }

        const plan = computeUidFetchRange(
          cursor,
          status,
          needsInitialization ? { initialLastUid } : {},
        );

        if (!plan) {
          const baselineUid = needsInitialization
            ? initialLastUid
            : Number(cursor?.last_uid ?? 0);

          if (!dryRun) {
            await saveCursor({
              mailbox: account.mailbox,
              folder: folderName,
              uid_validity: currentValidity,
              last_uid: baselineUid,
              last_synced_at: new Date().toISOString(),
              last_error: null,
              error_class: null,
            });
          } else {
            console.info(
              `[imap-worker] dry-run mailbox=${account.mailbox} folder=${folderName} baseline_uid=${baselineUid} pending=0`,
            );
          }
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
          const toList = extractAddresses(parsed.to);
          const ccList = extractAddresses(parsed.cc);
          const combinedToList = Array.from(new Set([...toList, ...ccList]));
          const messageId =
            parsed.messageId?.trim() ||
            `<uid-${msg.uid}-${plan.uidValidity ?? 0}@${account.mailbox}>`;
          const textBody = (parsed.text || "").slice(0, 12_000);
          const hasAttachments =
            Array.isArray(parsed.attachments) && parsed.attachments.length > 0;

          if (!dryRun) {
            await forwardEmail({
              message_id: messageId,
              provider_message_id: `imap:${folderName}:${plan.uidValidity ?? 0}:${msg.uid}`,
              internet_message_id: parsed.messageId?.trim() || null,
              folder_name: folderName,
              mailbox: account.mailbox,
              direction,
              from_email: fromList[0] || account.mailbox,
              to_emails: combinedToList,
              cc_emails: ccList,
              subject: parsed.subject || "",
              text_body: textBody,
              body_preview: buildBodyPreview(textBody),
              has_attachments: hasAttachments,
              raw_headers: extractMinimalHeaders(parsed, messageId),
              received_at: (
                parsed.date ||
                msg.internalDate ||
                new Date()
              ).toISOString(),
            });
          }

          if (msg.uid > highestUid) {
            highestUid = msg.uid;
          }
          syncedCount += 1;
          fetchedInFolder += 1;

          if (fetchedInFolder >= maxMessagesPerFolder) {
            break;
          }
        }

        if (!dryRun) {
          await saveCursor({
            mailbox: account.mailbox,
            folder: folderName,
            uid_validity: plan.uidValidity,
            last_uid: highestUid,
            last_synced_at: new Date().toISOString(),
            last_error: null,
            error_class: null,
          });
        } else {
          console.info(
            `[imap-worker] dry-run mailbox=${account.mailbox} folder=${folderName} range=${plan.range} scanned=${fetchedInFolder}`,
          );
        }
      } catch (folderError) {
        const folderErrorClass = classifyImapError(folderError);
        console.error(
          `[imap-worker] folder error mailbox=${account.mailbox} folder=${folderName} class=${folderErrorClass} message=${folderError?.message ?? folderError}`,
        );
        if (!dryRun) {
          await saveCursor({
            mailbox: account.mailbox,
            folder: folderName,
            uid_validity: cursor?.uid_validity ?? null,
            last_uid: Number(cursor?.last_uid ?? 0),
            last_synced_at: cursor?.last_synced_at ?? null,
            last_error: String(folderError?.message ?? folderError).slice(0, 500),
            error_class: folderErrorClass,
          });
        }
        if (folderErrorClass === "transient_network") {
          connectionError = folderError;
          errorClass = folderErrorClass;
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
    errorClass = classifyImapError(err);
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

  const summary = {
    mailbox: account.mailbox,
    mailboxId: account.mailboxId ?? null,
    foldersScanned,
    initializedFolders,
    syncedCount,
    hadError: Boolean(connectionError),
    errorClass,
    errorMessage: connectionError
      ? String(connectionError?.message ?? connectionError).slice(0, 500)
      : null,
  };

  if (typeof onMailboxResult === "function" && !dryRun && account.mailboxId) {
    try {
      await onMailboxResult(account, summary);
    } catch (updateErr) {
      console.error(
        `[imap-worker] failed to update mailbox health mailbox=${account.mailbox}: ${updateErr?.message ?? updateErr}`,
      );
    }
  }

  return summary;
}
