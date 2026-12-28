// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  buildCdsHandoffPayload,
  validateDealForCdsHandoff,
  type DealHandoffSource,
} from "./payload";

const validMischformDeal: DealHandoffSource = {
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
  sourced_by_consultant_id: "11111111-2222-3333-4444-555555555555",
  service_from: "2027-01-15",
  service_to: "2027-02-28",
  consultant_fee_mode: "flat_fee",
  consultant_net_rate_eur: 2400,
  consultant_share_percent: null,
  acquisition_bonus_net_eur: 200,
  customer_vat_treatment: "taxable_19",
  cds_line_items: [
    {
      item_type: "gruppe_workshop",
      description: "2 Tage Präsenz-Workshop",
      unit: "day",
      quantity: 2,
      customer_unit_net_eur: 1800,
      customer_vat_rate_percent: 19,
    },
    {
      item_type: "einzelcoaching",
      description: "Transfer-Einzelcoachings",
      unit: "ue",
      quantity: 12,
      customer_unit_net_eur: 100,
      customer_vat_rate_percent: 19,
    },
  ],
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
  it("builds a complete CDS-Contract payload for a won mischform deal", () => {
    expect(validateDealForCdsHandoff(validMischformDeal)).toEqual([]);
    const payload = buildCdsHandoffPayload(validMischformDeal);
    expect(payload).toEqual({
      crm_deal_id: "atomic-crm-deal-42",
      atomic_crm_deal_id: 42,
      deal_title: "Führungskräfte-Workshop Q1",
      business_line: "b2b",
      delivery_format: "mischform",
      lead_source: "eigenakquise",
      billing_entity: "ewu_gmbh",
      consultant_id: "11111111-2222-3333-4444-555555555555",
      sourced_by_consultant_id: "11111111-2222-3333-4444-555555555555",
      service_from: "2027-01-15",
      service_to: "2027-02-28",
      line_items: validMischformDeal.cds_line_items,
      consultant_fee_mode: "flat_fee",
      consultant_net_rate_eur: 2400,
      consultant_share_percent: null,
      acquisition_bonus_net_eur: 200,
      customer_vat_treatment: "taxable_19",
      consultant_vat_policy: {
        avgs_4_21_b_bb_applies: false,
      },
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

  it("maps einzel to einzelcoaching and converts latest offer line items", () => {
    const einzelDeal: DealHandoffSource = {
      ...validMischformDeal,
      id: 77,
      geschaeftstyp: "selbstzahler",
      durchfuehrungsform: "einzel",
      rechnungstraeger: "ewu_dr_wallberg_partner_gmbh",
      consultant_fee_mode: "revenue_share",
      consultant_net_rate_eur: null,
      consultant_share_percent: 60,
      cds_line_items: [],
      latest_offer_line_items: [
        {
          description: "Karrierecoaching Einzel",
          unit: "UE",
          quantity: 10,
          unit_price: 120,
        },
      ],
      latest_offer_vat_rate: 19,
    };

    expect(validateDealForCdsHandoff(einzelDeal)).toEqual([]);
    const payload = buildCdsHandoffPayload(einzelDeal);
    expect(payload.delivery_format).toBe("einzelcoaching");
    expect(payload.billing_entity).toBe("ewu_dr_wallberg_partner_gmbh");
    expect(payload.line_items).toEqual([
      {
        item_type: "einzelcoaching",
        description: "Karrierecoaching Einzel",
        unit: "ue",
        quantity: 10,
        customer_unit_net_eur: 120,
        customer_vat_rate_percent: 19,
      },
    ]);
  });

  it("rejects acquisition bonus without eigenakquise or sourced_by_consultant_id", () => {
    const errors = validateDealForCdsHandoff({
      ...validMischformDeal,
      lead_quelle: "ewu",
      sourced_by_consultant_id: null,
      acquisition_bonus_net_eur: 150,
    });
    expect(errors).toContain(
      "Akquisebonus (acquisition_bonus_net_eur) ist nur bei lead_source 'eigenakquise' zulässig.",
    );
    expect(errors).toContain(
      "Bei Akquisebonus > 0 ist ein gültiger Akquise-Berater (sourced_by_consultant_id) erforderlich.",
    );
  });

  it("requires per-line consultant_unit_net_eur for fixed_unit_rate with mixed units", () => {
    const missingPerLine = validateDealForCdsHandoff({
      ...validMischformDeal,
      consultant_fee_mode: "fixed_unit_rate",
      consultant_net_rate_eur: 80,
    });
    expect(missingPerLine).toContain(
      "Bei fixed_unit_rate mit gemischten Einheiten in line_items muss jede Position ein eigenes consultant_unit_net_eur >= 0 enthalten.",
    );

    const validPerLine = validateDealForCdsHandoff({
      ...validMischformDeal,
      consultant_fee_mode: "fixed_unit_rate",
      consultant_net_rate_eur: null,
      cds_line_items: [
        {
          item_type: "gruppe_workshop",
          description: "2 Tage Präsenz-Workshop",
          unit: "day",
          quantity: 2,
          customer_unit_net_eur: 1800,
          customer_vat_rate_percent: 19,
          consultant_unit_net_eur: 900,
        },
        {
          item_type: "einzelcoaching",
          description: "Transfer-Einzelcoachings",
          unit: "ue",
          quantity: 12,
          customer_unit_net_eur: 100,
          customer_vat_rate_percent: 19,
          consultant_unit_net_eur: 65,
        },
      ],
    });
    expect(validPerLine).toEqual([]);
  });

  it("rejects deals missing service period, fee values, line_items or valid billing_entity", () => {
    const errors = validateDealForCdsHandoff({
      ...validMischformDeal,
      stage: "proposal-sent",
      consultant_id: null,
      rechnungstraeger: "ewu_partner_gmbh",
      service_from: "2027-03-10",
      service_to: "2027-03-01",
      consultant_net_rate_eur: null,
      cds_line_items: [],
    });
    expect(errors.length).toBeGreaterThanOrEqual(6);
  });
});
