// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  computeDealNoteEventId,
  escapeLikePattern,
  formatActorLabel,
  formatLinkedInContactNote,
  formatLinkedInDealNote,
  getLinkedInMatchKey,
  hasMatchingDealNoteEventId,
  mergeEmailJsonb,
  mergePhoneJsonb,
  mergeTagIds,
  normalizeLinkedInUrl,
  selectExistingDeal,
  validateLinkedInLeadPayload,
  verifyBearerTokenConstantTime,
} from "./logic";

describe("linkedin_lead_handoff logic", () => {
  it("normalizes LinkedIn URLs and produces matching canonical keys", () => {
    expect(
      normalizeLinkedInUrl(
        "http://www.linkedin.com/in/Max-Mustermann/?trk=123#top",
      ),
    ).toBe("https://www.linkedin.com/in/max-mustermann");

    expect(getLinkedInMatchKey("http://linkedin.com/in/Max-Mustermann/")).toBe(
      "linkedin.com/in/max-mustermann",
    );

    expect(
      getLinkedInMatchKey("https://de.linkedin.com/in/max-mustermann?foo=bar"),
    ).toBe("linkedin.com/in/max-mustermann");
  });

  it("defaults lead_quelle to 'ewu', actor_sales_id to 4, and create_deal to false", () => {
    const res = validateLinkedInLeadPayload(
      {
        linkedin_url: "https://www.linkedin.com/in/erika-musterfrau/",
        first_name: "Erika",
        last_name: "Musterfrau",
        message: "Interesse an einem Führungskräfte-Coaching.",
      },
      "2026-12-28T12:00:00.000Z",
    );

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data.lead_quelle).toBe("ewu");
    expect(res.data.create_deal).toBe(false);
    expect(res.data.deal_stage_provided).toBe(false);
    expect(res.data.actor_sales_id).toBe(4);
    expect(res.data.company_name).toBeNull();
    expect(res.data.channel).toBe("Direktnachricht");
    expect(res.data.requested_at).toBe("2026-12-28T12:00:00.000Z");
    expect(res.data.activity_at).toBe("2026-12-28T12:00:00.000Z");
    expect(res.data.linkedin_url).toBe(
      "https://www.linkedin.com/in/erika-musterfrau",
    );
  });

  it("allows overriding lead_quelle to 'eigenakquise' and enabling create_deal", () => {
    const res = validateLinkedInLeadPayload({
      email: "ERIKA@Example.de",
      first_name: "Erika",
      message: "Bitte um Rückruf zum Workshop.",
      lead_quelle: "eigenakquise",
      channel: "Kommentar",
      create_deal: true,
      deal_stage: "proposal-sent",
      deal_amount: 2500,
    });

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data.lead_quelle).toBe("eigenakquise");
    expect(res.data.email).toBe("erika@example.de");
    expect(res.data.create_deal).toBe(true);
    expect(res.data.deal_stage).toBe("proposal-sent");
    expect(res.data.deal_stage_provided).toBe(true);
    expect(res.data.deal_amount).toBe(2500);
  });

  it("accepts all 6 pipeline stages including in-negociation even when create_deal is false", () => {
    for (const stage of [
      "opportunity",
      "proposal-sent",
      "in-negociation",
      "won",
      "lost",
      "delayed",
    ]) {
      const res = validateLinkedInLeadPayload({
        deal_id: 59,
        deal_stage: stage,
      });
      expect(res.ok).toBe(true);
      if (!res.ok) continue;
      expect(res.data.deal_stage).toBe(stage);
      expect(res.data.deal_stage_provided).toBe(true);
      expect(res.data.message).toBeNull();
    }

    const badStage = validateLinkedInLeadPayload({
      deal_id: 59,
      deal_stage: "in-negotiation",
    });
    expect(badStage.ok).toBe(false);
  });

  it("supports nested activity object and flat fields with nested precedence", () => {
    const flatRes = validateLinkedInLeadPayload({
      linkedin_url: "https://www.linkedin.com/in/max-mustermann",
      deal_note_text: "Angebot per DM gesendet",
      actor_sales_id: 12,
      activity_at: "2026-12-28T15:30:00Z",
      external_event_id: "li-msg-42",
    });
    expect(flatRes.ok).toBe(true);
    if (flatRes.ok) {
      expect(flatRes.data.deal_note_text).toBe("Angebot per DM gesendet");
      expect(flatRes.data.actor_sales_id).toBe(12);
      expect(flatRes.data.activity_at).toBe("2026-12-28T15:30:00.000Z");
      expect(flatRes.data.external_event_id).toBe("li-msg-42");
    }

    const nestedRes = validateLinkedInLeadPayload({
      deal_id: 59,
      deal_note_text: "Fallback-Text",
      actor_sales_id: 4,
      activity_at: "2026-12-28T10:00:00Z",
      external_event_id: "fallback-id",
      activity: {
        text: "Nachfassen durch Diana M.",
        type: "follow-up",
        actor_sales_id: 12,
        activity_at: "2026-12-28T16:15:00Z",
        external_event_id: "nested-id",
      },
    });
    expect(nestedRes.ok).toBe(true);
    if (nestedRes.ok) {
      expect(nestedRes.data.deal_note_text).toBe("Nachfassen durch Diana M.");
      expect(nestedRes.data.activity_type).toBe("follow-up");
      expect(nestedRes.data.actor_sales_id).toBe(12);
      expect(nestedRes.data.activity_at).toBe("2026-12-28T16:15:00.000Z");
      expect(nestedRes.data.external_event_id).toBe("nested-id");
    }
  });

  it("rejects invalid payloads", () => {
    const missingContact = validateLinkedInLeadPayload({
      first_name: "Max",
      message: "Hallo",
    });
    expect(missingContact.ok).toBe(false);

    const emptyAction = validateLinkedInLeadPayload({
      linkedin_url: "https://linkedin.com/in/max",
      first_name: "Max",
    });
    expect(emptyAction.ok).toBe(false);

    const badQuelle = validateLinkedInLeadPayload({
      linkedin_url: "https://linkedin.com/in/max",
      first_name: "Max",
      message: "Hallo",
      lead_quelle: "cold_call",
    });
    expect(badQuelle.ok).toBe(false);

    const nonLinkedInUrl = validateLinkedInLeadPayload({
      linkedin_url: "https://example.com/max",
      first_name: "Max",
      message: "Hallo",
    });
    expect(nonLinkedInUrl.ok).toBe(false);

    const badActor = validateLinkedInLeadPayload({
      deal_id: 59,
      deal_note_text: "Test",
      actor_sales_id: -1,
    });
    expect(badActor.ok).toBe(false);

    const badDealId = validateLinkedInLeadPayload({
      deal_id: 0,
      deal_stage: "won",
    });
    expect(badDealId.ok).toBe(false);

    const newlineEventId = validateLinkedInLeadPayload({
      deal_id: 59,
      deal_note_text: "Test",
      external_event_id: "evt-1\nfake-line",
    });
    expect(newlineEventId.ok).toBe(false);

    const badActivityType = validateLinkedInLeadPayload({
      deal_id: 59,
      deal_stage: "won",
      activity: "not-an-object" as unknown as Record<string, unknown>,
    });
    expect(badActivityType.ok).toBe(false);
  });

  it("formats actor labels and deal notes with provenance and Event-ID", () => {
    expect(formatActorLabel(4)).toBe("Jörg Wallberg");
    expect(formatActorLabel(12)).toBe("Diana Mazmanyan");
    expect(formatActorLabel(99)).toBe("Sales #99");

    const noteWithType = formatLinkedInDealNote({
      actorSalesId: 12,
      activityAt: "2026-12-28T16:15:00.000Z",
      activityType: "Angebot",
      eventId: "evt-123",
      text: "Angebot per LinkedIn DM übermittelt.",
    });
    expect(noteWithType).toContain("Quelle: LinkedIn");
    expect(noteWithType).toContain("Akteur: Diana Mazmanyan (sales_id: 12)");
    expect(noteWithType).toContain("Zeitpunkt: 2026-12-28T16:15:00.000Z");
    expect(noteWithType).toContain("Aktion: Angebot");
    expect(noteWithType).toContain("Event-ID: evt-123");
    expect(noteWithType).toContain("Angebot per LinkedIn DM übermittelt.");

    const noteWithoutType = formatLinkedInDealNote({
      actorSalesId: 4,
      activityAt: "2026-12-28T16:15:00.000Z",
      eventId: "evt-456",
      text: "Kurze Antwort gesendet.",
    });
    expect(noteWithoutType).toContain("Akteur: Jörg Wallberg (sales_id: 4)");
    expect(noteWithoutType).not.toContain("Aktion:");
  });

  it("computes explicit or deterministic SHA-256 event IDs and matches exact lines", async () => {
    expect(
      await computeDealNoteEventId({
        explicitEventId: "  evt-custom-1  ",
        dealId: 59,
        actorSalesId: 4,
        activityAt: "2026-12-28T12:00:00.000Z",
        text: "Hallo",
      }),
    ).toBe("evt-custom-1");

    const hashA = await computeDealNoteEventId({
      dealId: 59,
      actorSalesId: 4,
      activityAt: "2026-12-28T12:00:00.000Z",
      text: "Nachfassen",
    });
    const hashB = await computeDealNoteEventId({
      dealId: 59,
      actorSalesId: 4,
      activityAt: "2026-12-28T12:00:00.000Z",
      text: "  Nachfassen  ",
    });
    const hashC = await computeDealNoteEventId({
      dealId: 59,
      actorSalesId: 12,
      activityAt: "2026-12-28T12:00:00.000Z",
      text: "Nachfassen",
    });
    expect(hashA).toMatch(/^li-[0-9a-f]{24}$/);
    expect(hashA).toBe(hashB);
    expect(hashA).not.toBe(hashC);

    const rows = [
      { id: 1, text: "Quelle: LinkedIn\nEvent-ID: evt-10\n\nText A" },
      { id: 2, text: "Quelle: LinkedIn\nEvent-ID: evt-1\n\nText B" },
    ];
    expect(hasMatchingDealNoteEventId(rows, "evt-1")?.id).toBe(2);
    expect(hasMatchingDealNoteEventId(rows, "evt-10")?.id).toBe(1);
    expect(hasMatchingDealNoteEventId([rows[0]], "evt-1")).toBeNull();
  });

  it("escapes LIKE wildcards including backslash", () => {
    expect(escapeLikePattern("a%b_c\\d")).toBe("a\\%b\\_c\\\\d");
  });

  it("selects open non-archived deals first, then newest id", () => {
    expect(selectExistingDeal([])).toBeNull();
    expect(
      selectExistingDeal([
        { id: 10, stage: "proposal-sent", archived_at: "2026-01-01T00:00:00Z" },
      ]),
    ).toBeNull();

    const picked = selectExistingDeal([
      { id: 30, stage: "won", archived_at: null },
      { id: 15, stage: "opportunity", archived_at: null },
      { id: 20, stage: "proposal-sent", archived_at: null },
      { id: 40, stage: "in-negociation", archived_at: "2026-02-01T00:00:00Z" },
    ]);
    expect(picked?.id).toBe(20);

    const onlyClosed = selectExistingDeal([
      { id: 11, stage: "lost", archived_at: null },
      { id: 18, stage: "won", archived_at: null },
    ]);
    expect(onlyClosed?.id).toBe(18);
  });

  it("formats contact notes with explicit LinkedIn provenance", () => {
    const note = formatLinkedInContactNote({
      requested_at: "2026-12-28T13:45:00.000Z",
      channel: "Direktnachricht",
      lead_quelle: "ewu",
      linkedin_url: "https://www.linkedin.com/in/max-mustermann",
      message: "Können wir nächste Woche sprechen?",
    });

    expect(note).toContain("Quelle: LinkedIn");
    expect(note).toContain("Datum: 2026-12-28");
    expect(note).toContain("Kanal/Art: Direktnachricht");
    expect(note).toContain("Lead-Quelle: ewu");
    expect(note).toContain(
      "Profil: https://www.linkedin.com/in/max-mustermann",
    );
    expect(note).toContain("Können wir nächste Woche sprechen?");
  });

  it("merges tag IDs, emails, and phones without duplicates", () => {
    expect(mergeTagIds([1, 2, 2], 2)).toEqual([1, 2]);
    expect(mergeTagIds([1], 5)).toEqual([1, 5]);
    expect(mergeTagIds(null, 3)).toEqual([3]);

    expect(
      mergeEmailJsonb([{ email: "a@b.de", type: "Work" }], "A@B.DE"),
    ).toEqual([{ email: "a@b.de", type: "Work" }]);
    expect(
      mergeEmailJsonb([{ email: "a@b.de", type: "Work" }], "c@d.de"),
    ).toEqual([
      { email: "a@b.de", type: "Work" },
      { email: "c@d.de", type: "Work" },
    ]);

    expect(
      mergePhoneJsonb([{ number: "+49 30 1234", type: "Work" }], "+49301234"),
    ).toEqual([{ number: "+49 30 1234", type: "Work" }]);
  });

  it("verifies bearer tokens in constant time", async () => {
    expect(
      await verifyBearerTokenConstantTime(
        "Bearer my-secret-token",
        "my-secret-token",
      ),
    ).toBe(true);
    expect(
      await verifyBearerTokenConstantTime(
        "Bearer wrong-token",
        "my-secret-token",
      ),
    ).toBe(false);
    expect(await verifyBearerTokenConstantTime(null, "my-secret-token")).toBe(
      false,
    );
    expect(
      await verifyBearerTokenConstantTime(
        "Basic my-secret-token",
        "my-secret-token",
      ),
    ).toBe(false);
  });
});
