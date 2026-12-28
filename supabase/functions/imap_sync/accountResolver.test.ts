// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  buildBackfillSearchBatches,
  buildImapBackfillQuery,
  isExcludedAddress,
  parseCsvSet,
  resolveImapAccounts,
} from "../../../mail-sync-worker/src/accountResolver.mjs";

describe("mail-sync-worker accountResolver (Vault + public.mailboxes + Backfill)", () => {
  it("resolves active IMAP DB mailboxes with per-mailbox Vault credentials or master password", () => {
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
          id: 5,
          email_address: "fb@ewu-web.de",
          imap_username: "fb@ewu-web.de",
          imap_password: "vault-fb-password",
          imap_host: "server.ewu.email",
          imap_port: 993,
          initial_lookback_days: 0,
          sync_cursor: { contact_backfill_version: "2026-12-28-v1" },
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
        syncCursor: {},
        source: "db_master",
      },
      {
        mailboxId: 5,
        mailbox: "fb@ewu-web.de",
        host: "server.ewu.email",
        port: 993,
        secure: true,
        user: "fb@ewu-web.de",
        pass: "vault-fb-password",
        initialLookbackDays: 0,
        consecutiveSyncFailures: 0,
        syncCursor: { contact_backfill_version: "2026-12-28-v1" },
        source: "db_vault",
      },
    ]);
  });

  it("lets explicit env entries override DB mailboxes while preserving DB metadata even without Vault password", () => {
    const accounts = resolveImapAccounts({
      dbMailboxes: [
        {
          id: 164,
          email_address: "jw@ewu-web.de",
          imap_password: null,
          initial_lookback_days: 0,
          sync_cursor: { contact_backfill_version: "2026-12-28-v1" },
        },
      ],
      envAccounts: [
        {
          mailbox: "jw@ewu-web.de",
          pass: "live-jw-pass",
          initialLookbackDays: 7,
        },
      ],
    });

    expect(accounts).toHaveLength(1);
    expect(accounts[0]).toMatchObject({
      mailboxId: 164,
      mailbox: "jw@ewu-web.de",
      user: "jw@ewu-web.de",
      pass: "live-jw-pass",
      initialLookbackDays: 7,
      syncCursor: { contact_backfill_version: "2026-12-28-v1" },
      source: "env",
    });
  });

  it("builds binary RFC 3501 IMAP OR trees and compact backfill search batches", () => {
    const batches = buildBackfillSearchBatches({
      companies: [{ website: "https://www.wdr.de" }],
      contacts: [
        { email_jsonb: [{ email: "maike.weuster@wdr.de" }] },
        { email_jsonb: [{ email: "svenjahusterer@gmail.com" }] },
        { email_jsonb: [{ email: "info@ewu-web.de" }] },
      ],
      batchSize: 5,
    });
    expect(batches).toEqual([["wdr.de", "svenjahusterer@gmail.com"]]);

    const query = buildImapBackfillQuery(["wdr.de"]);
    expect(query).toEqual({
      or: [{ from: "wdr.de" }, { or: [{ to: "wdr.de" }, { cc: "wdr.de" }] }],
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
