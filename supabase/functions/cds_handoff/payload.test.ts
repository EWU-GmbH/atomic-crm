// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  buildCdsHandoffPayload,
  validateDealForCdsHandoff,
  type DealHandoffSource,
} from "./payload";

const validDeal: DealHandoffSource = {
  id: 42,
  name: "Führungskräfte-Workshop Q1",
  stage: "won",
  amount: 4800,
  description: "2 Tage Präsenz + 4 Einzelcoachings",
  geschaeftstyp: "b2b",
  durchfuehrungsform: "mischform",
  lead_quelle: "eigenakquise",
  rechnungstraeger: "ewu_gmbh",
  consultant_id: "11111111-2222-3333-4444-555555555555",
  cds_project_id: null,
  company_name: "Muster AG",
  primary_contact: {
    first_name: "Anna",
    last_name: "Beispiel",
    email: "anna@muster.de",
    phone: "+49 341 123456",
  },
  latest_offer_pdf_path: "user-1/offer-v1.pdf",
};

describe("cds_handoff payload", () => {
  it("accepts a complete won deal with all 5 EWU mandatory fields", () => {
    expect(validateDealForCdsHandoff(validDeal)).toEqual([]);
    const payload = buildCdsHandoffPayload(validDeal);
    expect(payload).toEqual({
      atomic_crm_deal_id: 42,
      deal_title: "Führungskräfte-Workshop Q1",
      geschaeftstyp: "b2b",
      durchfuehrungsform: "mischform",
      lead_quelle: "eigenakquise",
      rechnungstraeger: "ewu_gmbh",
      consultant_id: "11111111-2222-3333-4444-555555555555",
      agreed_amount_eur: 4800,
      description: "2 Tage Präsenz + 4 Einzelcoachings",
      customer: {
        company_name: "Muster AG",
        contact_name: "Anna Beispiel",
        contact_email: "anna@muster.de",
        contact_phone: "+49 341 123456",
      },
      offer_pdf_path: "user-1/offer-v1.pdf",
    });
  });

  it("rejects deals that are not won or missing mandatory EWU fields", () => {
    const errors = validateDealForCdsHandoff({
      ...validDeal,
      stage: "proposal-sent",
      consultant_id: null,
      rechnungstraeger: "invalid",
    });
    expect(errors).toHaveLength(3);
  });
});
