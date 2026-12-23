// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  isExcludedAddress,
  parseCsvSet,
  resolveImapAccounts,
} from "../../../mail-sync-worker/src/accountResolver.mjs";

describe("mail-sync-worker accountResolver (Masterpasswort + public.mailboxes)", () => {
  it("resolves active IMAP DB mailboxes with full address + master password (no user*masteruser)", () => {
    const accounts = resolveImapAccounts({
      masterPassword: "test-master-secret",
      dbMailboxes: [
        {
          id: 1,
          email_address: "INFO@EWU-WEB.DE",
          provider: "imap",
          sync_runtime: "railway_imap",
          status: "active",
          initial_lookback_days: 0,
        },
        {
          id: 2,
          email_address: "paused@ewu-web.de",
          provider: "imap",
          sync_runtime: "railway_imap",
          status: "paused",
        },
        {
          id: 3,
          email_address: "info@karriere.haus",
          provider: "m365_graph",
          sync_runtime: "edge_graph",
          status: "active",
        },
        {
          id: 4,
          email_address: "kontakt@businesswisser.de",
          provider: "imap",
          sync_runtime: "railway_imap",
          status: "active",
        },
      ],
    });

    expect(accounts).toEqual([
      {
        mailboxId: 1,
        mailbox: "info@ewu-web.de",
        host: "server.ewu.email",
        port: 993,
        secure: true,
        user: "info@ewu-web.de",
        pass: "test-master-secret",
        initialLookbackDays: 0,
        consecutiveSyncFailures: 0,
        source: "db_master",
      },
    ]);
  });

  it("lets explicit env entries override DB mailboxes while keeping backwards compatibility", () => {
    const accounts = resolveImapAccounts({
      masterPassword: "master-password",
      dbMailboxes: [
        {
          id: 10,
          email_address: "jw@ewu-web.de",
          provider: "imap",
          sync_runtime: "railway_imap",
          status: "active",
          initial_lookback_days: 0,
        },
      ],
      envAccounts: [
        {
          mailbox: "jw@ewu-web.de",
          pass: "override-pass",
          initialLookbackDays: 7,
        },
        {
          mailbox: "fb@ewu-web.de",
          pass: "fb-pass",
        },
      ],
    });

    expect(accounts).toHaveLength(2);
    expect(accounts[0]).toMatchObject({
      mailboxId: 10,
      mailbox: "jw@ewu-web.de",
      user: "jw@ewu-web.de",
      pass: "override-pass",
      initialLookbackDays: 7,
      source: "env",
    });
    expect(accounts[1]).toMatchObject({
      mailbox: "fb@ewu-web.de",
      pass: "fb-pass",
      source: "env",
    });
  });

  it("filters excluded domains and explicit excluded addresses", () => {
    const opts = {
      excludedAddresses: parseCsvSet("dkw@ewu-web.de, smime@ewu-web.de"),
      excludedDomains: parseCsvSet("businesswisser.de"),
    };
    expect(isExcludedAddress("dkw@ewu-web.de", opts)).toBe(true);
    expect(isExcludedAddress("team@app.businesswisser.de", opts)).toBe(true);
    expect(isExcludedAddress("info@ewu-web.de", opts)).toBe(false);
    expect(isExcludedAddress("invalid", opts)).toBe(true);
  });
});
