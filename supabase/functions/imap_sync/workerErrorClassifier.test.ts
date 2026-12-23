// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  classifyImapError,
  computeInitialLastUid,
  computeUidFetchRange,
} from "../../../mail-sync-worker/src/errorClassifier.mjs";
import {
  isSentFolder,
  resolveSyncFolders,
} from "../../../mail-sync-worker/src/folders.mjs";

describe("mail-sync-worker errorClassifier & UID cursor", () => {
  it("classifies ETIMEOUT and network resets as transient_network (CDS PR #1587)", () => {
    expect(classifyImapError({ code: "ETIMEOUT", message: "Socket timeout" })).toBe(
      "transient_network",
    );
    expect(classifyImapError({ code: "ETIMEDOUT", message: "connect ETIMEDOUT" })).toBe(
      "transient_network",
    );
    expect(classifyImapError(new Error("Connection closed unexpectedly"))).toBe(
      "transient_network",
    );
    expect(
      classifyImapError({ authenticationFailed: true, message: "NO AUTH" }),
    ).toBe("auth_failed");
    expect(classifyImapError(new Error("Unexpected parser issue"))).toBe(
      "unknown",
    );
  });

  it("advances UID range incrementally and resets cleanly on UIDVALIDITY change", () => {
    expect(
      computeUidFetchRange(
        { uid_validity: 100, last_uid: 42 },
        { uidValidity: 100, uidNext: 45 },
      ),
    ).toEqual({
      startUid: 43,
      range: "43:*",
      uidValidity: 100,
      resetDueToValidityChange: false,
    });

    expect(
      computeUidFetchRange(
        { uid_validity: 100, last_uid: 42 },
        { uidValidity: 100, uidNext: 43 },
      ),
    ).toBeNull();

    expect(
      computeUidFetchRange(
        { uid_validity: 100, last_uid: 42 },
        { uidValidity: 200, uidNext: 5 },
      ),
    ).toEqual({
      startUid: 1,
      range: "1:*",
      uidValidity: 200,
      resetDueToValidityChange: true,
    });
  });

  it("prevents historical archive ingestion via computeInitialLastUid", () => {
    // lookbackDays = 0 -> start from now (uidNext - 1)
    expect(computeInitialLastUid({ uidNext: 5000, lookbackDays: 0 })).toBe(4999);
    expect(
      computeUidFetchRange(null, { uidValidity: 77, uidNext: 5000 }, { initialLastUid: 4999 }),
    ).toBeNull();

    // lookbackDays = 7 with matching UIDs -> start directly before earliest UID in window
    expect(
      computeInitialLastUid({
        uidNext: 5000,
        matchingUids: [4985, 4980, 4999],
        lookbackDays: 7,
      }),
    ).toBe(4979);
    expect(
      computeUidFetchRange(null, { uidValidity: 77, uidNext: 5000 }, { initialLastUid: 4979 }),
    ).toEqual({
      startUid: 4980,
      range: "4980:*",
      uidValidity: 77,
      resetDueToValidityChange: false,
    });

    // lookbackDays = 7 with empty search result -> start from tail
    expect(
      computeInitialLastUid({
        uidNext: 5000,
        matchingUids: [],
        lookbackDays: 7,
      }),
    ).toBe(4999);
  });
});

describe("mail-sync-worker folder discovery", () => {
  it("discovers INBOX and Mailcheap Sent folders while skipping non-selectable folders", () => {
    expect(isSentFolder({ path: "INBOX.Sent", name: "Sent", specialUse: "\\Sent" })).toBe(true);
    expect(isSentFolder({ path: "Gesendet", name: "Gesendet" })).toBe(true);
    expect(isSentFolder({ path: "Trash", name: "Trash", specialUse: "\\Trash" })).toBe(false);

    const resolved = resolveSyncFolders([
      { path: "INBOX", name: "INBOX", flags: new Set() },
      { path: "INBOX.Sent", name: "Sent", specialUse: "\\Sent", flags: new Set() },
      { path: "Gesendete Elemente", name: "Gesendete Elemente", flags: new Set() },
      { path: "GhostSent", name: "Sent", flags: new Set(["\\Noselect"]) },
      { path: "Archive", name: "Archive", flags: new Set() },
    ]);

    expect(resolved).toEqual([
      { name: "INBOX", direction: "inbound" },
      { name: "INBOX.Sent", direction: "outbound" },
      { name: "Gesendete Elemente", direction: "outbound" },
    ]);
  });

  it("honors explicit folder config when provided", () => {
    const resolved = resolveSyncFolders([], [
      { name: "INBOX", direction: "inbound" },
      { name: "Sent", direction: "outbound" },
      { name: "INBOX", direction: "inbound" },
    ]);

    expect(resolved).toEqual([
      { name: "INBOX", direction: "inbound" },
      { name: "Sent", direction: "outbound" },
    ]);
  });
});
