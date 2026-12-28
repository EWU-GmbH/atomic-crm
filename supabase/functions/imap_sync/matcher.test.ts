// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  buildBackfillTargets,
  extractCounterpartyEmails,
  extractDomainFromWebsite,
  formatImapNoteText,
  isBlockedAddress,
  isInternalAddress,
  matchContactForSales,
  matchContactForSharedMailbox,
  matchContactOrCompany,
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

  it("excludes internal EWU and Karriere.Haus addresses from counterparties", () => {
    expect(isInternalAddress("info@ewu-web.de")).toBe(true);
    expect(isInternalAddress("jw@karriere.haus")).toBe(true);
    expect(isInternalAddress("kunde@wdr.de")).toBe(false);

    expect(
      extractCounterpartyEmails({
        mailbox: "jw@ewu-web.de",
        direction: "inbound",
        from_email: "info@ewu-web.de",
        to_emails: ["jw@ewu-web.de"],
      }),
    ).toEqual([]);
  });

  it("extracts sender, recipients and cc while skipping own/internal mailboxes", () => {
    expect(
      extractCounterpartyEmails({
        mailbox: "vertrieb@ewu-web.de",
        direction: "inbound",
        from_email: "Kunde@Firma.DE ",
        to_emails: ["vertrieb@ewu-web.de"],
        cc_emails: ["kollege@firma.de", "ak@karriere.haus"],
      }),
    ).toEqual(["kunde@firma.de", "kollege@firma.de"]);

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

  it("matches corporate company domains and lastname while preserving freelancer isolation", () => {
    const companies = [
      { id: 20, sales_id: 4, name: "WDR", website: "https://www.wdr.de" },
      { id: 22, sales_id: 4, name: "Danone", website: "https://www.danone.de" },
      { id: 48, sales_id: 4, name: "AA Leipzig", website: null },
    ];
    const contacts = [
      {
        id: 20,
        sales_id: 4,
        company_id: 20,
        first_name: "Maike",
        last_name: "Weuster",
        email_jsonb: [{ email: "maike.weuster@wdr.de" }],
      },
      {
        id: 22,
        sales_id: 4,
        company_id: 20,
        first_name: "Sabine",
        last_name: "Gogol",
        email_jsonb: [],
      },
      {
        id: 24,
        sales_id: 4,
        company_id: 22,
        first_name: "Rudolf",
        last_name: "Weiser",
        email_jsonb: [],
      },
      {
        id: 50,
        sales_id: 4,
        company_id: 37,
        first_name: "Svenja",
        last_name: "Husterer",
        email_jsonb: [{ email: "svenjahusterer@gmail.com" }],
      },
    ];
    const activeSales = new Set([4, 11, 99]);
    const adminSales = new Set([4, 11]);

    // Internal Verwalter (id=11, admin) receives mail from sabine.gogol@wdr.de -> matches Sabine Gogol (id=22) + enriches email!
    const verwalterMatch = matchContactOrCompany({
      counterpartyEmails: ["sabine.gogol@wdr.de"],
      ownerSale: { id: 11, administrator: true },
      isSharedMailbox: false,
      contacts,
      companies,
      activeSalesIds: activeSales,
      adminSalesIds: adminSales,
    });
    expect(verwalterMatch).toMatchObject({
      status: "matched",
      companyId: 20,
      salesId: 4,
      matchedBy: "company_domain_lastname",
      matchedAddress: "sabine.gogol@wdr.de",
      enrichContactEmail: true,
    });
    if (verwalterMatch.status === "matched") {
      expect(verwalterMatch.contact?.id).toBe(22);
    }

    // Freelancer (id=99, non-admin) MUST NOT match admin's contacts/companies
    const freelancerMatch = matchContactOrCompany({
      counterpartyEmails: ["sabine.gogol@wdr.de"],
      ownerSale: { id: 99, administrator: false },
      isSharedMailbox: false,
      contacts,
      companies,
      activeSalesIds: activeSales,
      adminSalesIds: adminSales,
    });
    expect(freelancerMatch).toEqual({ status: "unmatched" });

    // Generic freemail (@gmail.com) or generic authority (@arbeitsagentur.de) does NOT domain-match unrelated senders
    expect(
      matchContactOrCompany({
        counterpartyEmails: [
          "random.person@gmail.com",
          "karlsruhe@arbeitsagentur.de",
        ],
        ownerSale: { id: 4, administrator: true },
        isSharedMailbox: false,
        contacts,
        companies,
        activeSalesIds: activeSales,
        adminSalesIds: adminSales,
      }),
    ).toEqual({ status: "unmatched" });
  });

  it("builds compact backfill targets from corporate domains and generic-domain contact emails", () => {
    expect(extractDomainFromWebsite("https://www.kit.edu/impressum")).toBe(
      "kit.edu",
    );
    const targets = buildBackfillTargets({
      companies: [{ id: 37, sales_id: 4, website: "https://www.kit.edu" }],
      contacts: [
        {
          id: 45,
          sales_id: 4,
          email_jsonb: [{ email: "lisa-ann.kautz@kit.edu" }],
        },
        {
          id: 50,
          sales_id: 4,
          email_jsonb: [{ email: "svenjahusterer@gmail.com" }],
        },
        {
          id: 3,
          sales_id: 4,
          email_jsonb: [{ email: "info@ewu-web.de" }],
        },
      ],
    });

    expect(targets.domains).toEqual(["kit.edu"]);
    expect(targets.exactEmails).toEqual(["svenjahusterer@gmail.com"]);
    expect(targets.searchTerms).toEqual([
      "kit.edu",
      "svenjahusterer@gmail.com",
    ]);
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
