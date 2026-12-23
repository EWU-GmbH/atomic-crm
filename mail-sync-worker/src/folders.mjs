export const SENT_FOLDER_NAMES = new Set([
  "sent",
  "sent items",
  "sent messages",
  "sent mail",
  "gesendet",
  "gesendete elemente",
  "gesendete objekte",
  "gesendete nachrichten",
]);

function hasFlag(box, flag) {
  const flags = box?.flags;
  if (!flags) return false;
  if (flags instanceof Set) return flags.has(flag);
  return Array.isArray(flags) && flags.includes(flag);
}

function leafName(box) {
  const name = String(box?.name || "").trim();
  if (name) return name.toLowerCase();
  const path = String(box?.path || "").trim();
  const delimiter = box?.delimiter || "/";
  return path.split(delimiter).pop().toLowerCase();
}

export function isSentFolder(box) {
  return box?.specialUse === "\\Sent" || SENT_FOLDER_NAMES.has(leafName(box));
}

/**
 * Resolves the folders to sync for a mailbox.
 * - If explicitFolders is provided and non-empty, uses those entries directly.
 * - Otherwise discovers INBOX plus all selectable Sent folders (specialUse \Sent
 *   or standard Mailcheap/German/English Sent folder names).
 */
export function resolveSyncFolders(boxes, explicitFolders = []) {
  if (Array.isArray(explicitFolders) && explicitFolders.length > 0) {
    const seen = new Set();
    const result = [];
    for (const entry of explicitFolders) {
      const name = String(entry?.name ?? "").trim();
      if (!name) continue;
      const key = name.toUpperCase() === "INBOX" ? "INBOX" : name;
      if (seen.has(key)) continue;
      seen.add(key);
      result.push({
        name,
        direction: entry?.direction === "outbound" ? "outbound" : "inbound",
      });
    }
    if (result.length > 0) return result;
  }

  const selectable = (Array.isArray(boxes) ? boxes : []).filter(
    (box) =>
      box?.path &&
      !hasFlag(box, "\\Noselect") &&
      !hasFlag(box, "\\NonExistent"),
  );

  const targets = [{ name: "INBOX", direction: "inbound" }];
  const seen = new Set(["INBOX"]);

  for (const box of selectable) {
    if (!isSentFolder(box)) continue;
    const folderPath = String(box.path).trim();
    const key = folderPath.toUpperCase() === "INBOX" ? "INBOX" : folderPath;
    if (seen.has(key)) continue;
    seen.add(key);
    targets.push({ name: folderPath, direction: "outbound" });
  }

  return targets;
}
