// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  formatLinkedInContactNote,
  getLinkedInMatchKey,
  mergeEmailJsonb,
  mergePhoneJsonb,
  mergeTagIds,
  normalizeLinkedInUrl,
  validateLinkedInLeadPayload,
  verifyBearerTokenConstantTime,
} from "./logic";

describe("linkedin_lead_handoff logic", () => {
  it("normalizes LinkedIn URLs and produces matching canonical keys", () => {
    expect(
      normalizeLinkedInUrl("http://www.linkedin.com/in/Max-Mustermann/?trk=123#top"),
    ).toBe("https://www.linkedin.com/in/max-mustermann");

    expect(
      getLinkedInMatchKey("http://linkedin.com/in/Max-Mustermann/"),
    ).toBe("linkedin.com/in/max-mustermann");

    expect(
      getLinkedInMatchKey("https://de.linkedin.com/in/max-mustermann?foo=bar"),
    ).toBe("linkedin.com/in/max-mustermann");
  });

  it("defaults lead_quelle to 'ewu' and create_deal to false", () => {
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
    expect(res.data.channel).toBe("Direktnachricht");
    expect(res.data.requested_at).toBe("2026-12-28T12:00:00.000Z");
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
    expect(res.data.deal_amount).toBe(2500);
  });

  it("rejects invalid payloads", () => {
    const missingContact = validateLinkedInLeadPayload({
      first_name: "Max",
      message: "Hallo",
    });
    expect(missingContact.ok).toBe(false);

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
    expect(note).toContain("Profil: https://www.linkedin.com/in/max-mustermann");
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
      await verifyBearerTokenConstantTime("Bearer my-secret-token", "my-secret-token"),
    ).toBe(true);
    expect(
      await verifyBearerTokenConstantTime("Bearer wrong-token", "my-secret-token"),
    ).toBe(false);
    expect(await verifyBearerTokenConstantTime(null, "my-secret-token")).toBe(
      false,
    );
    expect(
      await verifyBearerTokenConstantTime("Basic my-secret-token", "my-secret-token"),
    ).toBe(false);
  });
});
