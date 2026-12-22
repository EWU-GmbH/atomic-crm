// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  classifyImapError,
  computeUidFetchRange,
} from "../../../mail-sync-worker/src/errorClassifier.mjs";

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
});
