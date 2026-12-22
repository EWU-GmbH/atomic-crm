// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  extractCounterpartyEmails,
  formatImapNoteText,
  isBlockedAddress,
  matchContactForSales,
  matchContactForSharedMailbox,
  parseSharedMailboxes,
} from "./matcher";

describe("imap_sync matcher", () => {
  it("blocks addresses matching blocklist patterns", () => {
    expect(
      isBlockedAddress(["NoReply@example.com"], ["noreply@", "mailer-daemon@"]),
    ).toBe("noreply@");
    expect(
      isBlockedAddress(["kunde@firma.de"], ["noreply@", "@ewu-internal.de"]),
    ).toBeNull();
  });

  it("extracts sender for inbound and recipients for outbound while skipping own mailbox", () => {
    expect(
      extractCounterpartyEmails({
        mailbox: "vertrieb@ewu-web.de",
        direction: "inbound",
        from_email: "Kunde@Firma.DE ",
        to_emails: ["vertrieb@ewu-web.de"],
      }),
    ).toEqual(["kunde@firma.de"]);

    expect(
      extractCounterpartyEmails({
        mailbox: "vertrieb@ewu-web.de",
        direction: "outbound",
        from_email: "vertrieb@ewu-web.de",
        to_emails: ["vertrieb@ewu-web.de", "a@firma.de", "b@firma.de"],
      }),
    ).toEqual(["a@firma.de", "b@firma.de"]);
  });

  it("matches contacts strictly within the owning sales_id (freelancer isolation)", () => {
    const contacts = [
      { id: 1, sales_id: 10, email_jsonb: [{ email: "lead@kunde.de" }] },
      { id: 2, sales_id: 20, email_jsonb: [{ email: "lead@kunde.de" }] },
    ];

    expect(matchContactForSales(["lead@kunde.de"], 20, contacts)?.id).toBe(2);
    expect(matchContactForSales(["lead@kunde.de"], 30, contacts)).toBeNull();
  });

  it("routes shared mailboxes unambiguously without leaking across freelancers", () => {
    const contacts = [
      { id: 1, sales_id: 10, email_jsonb: [{ email: "unique@kunde.de" }] },
      { id: 2, sales_id: 10, email_jsonb: [{ email: "shared@kunde.de" }] },
      { id: 3, sales_id: 20, email_jsonb: [{ email: "shared@kunde.de" }] },
      { id: 4, sales_id: 1, email_jsonb: [{ email: "admin@kunde.de" }] },
      { id: 5, sales_id: 20, email_jsonb: [{ email: "admin@kunde.de" }] },
    ];
    const activeSales = new Set([1, 10, 20]);
    const adminSales = new Set([1]);

    expect(
      matchContactForSharedMailbox(
        ["unique@kunde.de"],
        contacts,
        activeSales,
        adminSales,
      ),
    ).toEqual({ status: "matched", contact: contacts[0] });

    expect(
      matchContactForSharedMailbox(
        ["shared@kunde.de"],
        contacts,
        activeSales,
        adminSales,
      ),
    ).toEqual({ status: "ambiguous", matchingSalesIds: [10, 20] });

    expect(
      matchContactForSharedMailbox(
        ["admin@kunde.de"],
        contacts,
        activeSales,
        adminSales,
      ),
    ).toEqual({ status: "matched", contact: contacts[3] });
  });

  it("parses comma-separated shared mailboxes cleanly", () => {
    const parsed = parseSharedMailboxes(
      " Info@ewu-web.de, vertrieb@ewu-web.de , invalid ",
    );
    expect(Array.from(parsed)).toEqual([
      "info@ewu-web.de",
      "vertrieb@ewu-web.de",
    ]);
  });

  it("formats a German note header for synced mails", () => {
    const text = formatImapNoteText({
      direction: "inbound",
      from_email: "kunde@firma.de",
      to_emails: ["info@ewu-web.de"],
      subject: "Anfrage Führungskräftetraining",
      text_body: "Guten Tag, wir suchen ein B2B-Training.",
    });

    expect(text).toContain(
      "**E-Mail-Eingang: Anfrage Führungskräftetraining**",
    );
    expect(text).toContain("Von: kunde@firma.de | An: info@ewu-web.de");
    expect(text).toContain("B2B-Training");
  });
});
