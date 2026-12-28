// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  buildGraphMessagesUrl,
  buildGraphSearchUrl,
  chunkSearchTerms,
  computeSafeGraphSince,
  matchesGraphMessageTargets,
  normalizeGraphMessage,
  stripHtmlToText,
} from "./graphHelpers.ts";

describe("m365_graph_sync graphHelpers", () => {
  it("strips HTML safely into readable plaintext", () => {
    const text = stripHtmlToText(
      "<style>body{color:red}</style><p>Hallo&nbsp;Welt &amp; Team<br>Bis bald</p>",
    );
    expect(text).toBe("Hallo Welt & Team\nBis bald");
  });

  it("computes safe lower bound timestamps respecting initialLookbackDays", () => {
    const fixedNow = new Date("2026-12-23T11:00:00.000Z");

    expect(
      computeSafeGraphSince({ initialLookbackDays: 0, now: fixedNow }),
    ).toBe("2026-12-23T11:00:00.000Z");

    expect(
      computeSafeGraphSince({ initialLookbackDays: 7, now: fixedNow }),
    ).toBe("2026-12-16T11:00:00.000Z");

    expect(
      computeSafeGraphSince({
        cursorSince: "2026-12-22T09:15:00.000Z",
        initialLookbackDays: 0,
        now: fixedNow,
      }),
    ).toBe("2026-12-22T09:15:00.000Z");
  });

  it("builds read-only Microsoft Graph message URLs with safe encoding", () => {
    const url = buildGraphMessagesUrl({
      mailbox: "Info@Karriere.Haus",
      folder: "inbox",
      sinceIso: "2026-12-23T10:00:00.000Z",
      top: 25,
    });
    expect(url).toContain(
      "https://graph.microsoft.com/v1.0/users/info%40karriere.haus/mailFolders/inbox/messages?",
    );
    expect(url).toContain("$top=25");
    expect(url).toContain(
      encodeURIComponent("receivedDateTime gt 2026-12-23T10:00:00.000Z"),
    );
  });

  it("builds Graph $search URLs without $filter/$orderby and filters header participants", () => {
    expect(chunkSearchTerms(["a.de", "b.de", "c.de"], 2)).toEqual([
      ["a.de", "b.de"],
      ["c.de"],
    ]);

    const searchUrl = buildGraphSearchUrl({
      mailbox: "jw@karriere.haus",
      folder: "inbox",
      terms: ["wdr.de", "lieken.de"],
      top: 50,
    });
    expect(searchUrl).toContain("$search=");
    expect(searchUrl).not.toContain("$orderby=");
    expect(searchUrl).not.toContain("$filter=");

    expect(
      matchesGraphMessageTargets(
        {
          id: "m1",
          from: { emailAddress: { address: "Sabine.Gogol@wdr.de" } },
          toRecipients: [{ emailAddress: { address: "jw@karriere.haus" } }],
        },
        { domains: ["wdr.de"], exactEmails: ["svenjahusterer@gmail.com"] },
      ),
    ).toBe(true);

    expect(
      matchesGraphMessageTargets(
        {
          id: "m2",
          from: { emailAddress: { address: "newsletter@unrelated.com" } },
          toRecipients: [{ emailAddress: { address: "jw@karriere.haus" } }],
        },
        { domains: ["wdr.de"], exactEmails: ["svenjahusterer@gmail.com"] },
      ),
    ).toBe(false);
  });

  it("normalizes inbound and outbound Graph messages to the imap_sync payload format", () => {
    const inbound = normalizeGraphMessage(
      {
        id: "abc-1",
        internetMessageId: "<msg-1@example.de>",
        subject: "Anfrage Coaching",
        body: { contentType: "html", content: "<p>Guten Tag</p>" },
        from: { emailAddress: { address: "Kunde@Example.de" } },
        toRecipients: [{ emailAddress: { address: "info@karriere.haus" } }],
        ccRecipients: [{ emailAddress: { address: "jw@karriere.haus" } }],
        receivedDateTime: "2026-12-23T10:05:00.000Z",
        hasAttachments: true,
        conversationId: "conv-1",
      },
      "info@karriere.haus",
      "inbox",
    );

    expect(inbound).toEqual({
      message_id: "<msg-1@example.de>",
      provider_message_id: "graph:inbox:abc-1",
      internet_message_id: "<msg-1@example.de>",
      folder_name: "INBOX",
      mailbox: "info@karriere.haus",
      direction: "inbound",
      from_email: "kunde@example.de",
      to_emails: ["info@karriere.haus", "jw@karriere.haus"],
      cc_emails: ["jw@karriere.haus"],
      subject: "Anfrage Coaching",
      text_body: "Guten Tag",
      body_preview: "Guten Tag",
      has_attachments: true,
      raw_headers: {
        "message-id": "<msg-1@example.de>",
        "conversation-id": "conv-1",
      },
      received_at: "2026-12-23T10:05:00.000Z",
    });

    const outbound = normalizeGraphMessage(
      {
        id: "abc-2",
        subject: "Re: Anfrage",
        body: { contentType: "text", content: "Gerne!" },
        toRecipients: [{ emailAddress: { address: "kunde@example.de" } }],
        sentDateTime: "2026-12-23T10:15:00.000Z",
      },
      "info@karriere.haus",
      "sentitems",
    );

    expect(outbound.direction).toBe("outbound");
    expect(outbound.folder_name).toBe("Sent Items");
    expect(outbound.from_email).toBe("info@karriere.haus");
    expect(outbound.message_id).toBe("<graph-abc-2@info@karriere.haus>");
  });
});
