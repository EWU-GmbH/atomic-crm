export type Geschaeftstyp = "selbstzahler" | "b2b";
export type Durchfuehrungsform = "einzel" | "gruppe_workshop" | "mischform";
export type LeadQuelle = "eigenakquise" | "ewu";
export type Rechnungstraeger = "ewu_gmbh" | "ewu_partner_gmbh";

export interface DealHandoffSource {
  id: number;
  name: string;
  stage: string;
  amount: number | null;
  description: string | null;
  geschaeftstyp: string | null;
  durchfuehrungsform: string | null;
  lead_quelle: string | null;
  rechnungstraeger: string | null;
  consultant_id: string | null;
  cds_project_id: string | null;
  company_name?: string | null;
  primary_contact?: {
    first_name?: string | null;
    last_name?: string | null;
    email?: string | null;
    phone?: string | null;
  } | null;
  latest_offer_pdf_path?: string | null;
}

export interface CdsHandoffPayload {
  atomic_crm_deal_id: number;
  deal_title: string;
  geschaeftstyp: Geschaeftstyp;
  durchfuehrungsform: Durchfuehrungsform;
  lead_quelle: LeadQuelle;
  rechnungstraeger: Rechnungstraeger;
  consultant_id: string;
  agreed_amount_eur: number;
  description: string | null;
  customer: {
    company_name: string | null;
    contact_name: string | null;
    contact_email: string | null;
    contact_phone: string | null;
  };
  offer_pdf_path: string | null;
}

const VALID_GESCHAEFTSTYP = new Set<Geschaeftstyp>(["selbstzahler", "b2b"]);
const VALID_DURCHFUEHRUNGSFORM = new Set<Durchfuehrungsform>([
  "einzel",
  "gruppe_workshop",
  "mischform",
]);
const VALID_LEAD_QUELLE = new Set<LeadQuelle>(["eigenakquise", "ewu"]);
const VALID_RECHNUNGSTRAEGER = new Set<Rechnungstraeger>([
  "ewu_gmbh",
  "ewu_partner_gmbh",
]);
const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function validateDealForCdsHandoff(deal: DealHandoffSource): string[] {
  const errors: string[] = [];

  if (deal.stage !== "won") {
    errors.push("Deal muss den Status 'Gewonnen' (won) haben.");
  }

  if (
    !deal.geschaeftstyp ||
    !VALID_GESCHAEFTSTYP.has(deal.geschaeftstyp as Geschaeftstyp)
  ) {
    errors.push(
      "Pflichtfeld Geschäftstyp (selbstzahler/b2b) fehlt oder ist ungültig.",
    );
  }

  if (
    !deal.durchfuehrungsform ||
    !VALID_DURCHFUEHRUNGSFORM.has(deal.durchfuehrungsform as Durchfuehrungsform)
  ) {
    errors.push(
      "Pflichtfeld Durchführungsform (einzel/gruppe_workshop/mischform) fehlt oder ist ungültig.",
    );
  }

  if (
    !deal.lead_quelle ||
    !VALID_LEAD_QUELLE.has(deal.lead_quelle as LeadQuelle)
  ) {
    errors.push(
      "Pflichtfeld Lead-Quelle (eigenakquise/ewu) fehlt oder ist ungültig.",
    );
  }

  if (
    !deal.rechnungstraeger ||
    !VALID_RECHNUNGSTRAEGER.has(deal.rechnungstraeger as Rechnungstraeger)
  ) {
    errors.push(
      "Pflichtfeld Rechnungsträger (ewu_gmbh/ewu_partner_gmbh) fehlt oder ist ungültig.",
    );
  }

  if (!deal.consultant_id || !UUID_REGEX.test(deal.consultant_id)) {
    errors.push("Pflichtfeld Dozent (gültige CDS consultant_id UUID) fehlt.");
  }

  return errors;
}

export function buildCdsHandoffPayload(
  deal: DealHandoffSource,
): CdsHandoffPayload {
  const contactName = deal.primary_contact
    ? [deal.primary_contact.first_name, deal.primary_contact.last_name]
        .filter(Boolean)
        .join(" ") || null
    : null;

  return {
    atomic_crm_deal_id: deal.id,
    deal_title: deal.name,
    geschaeftstyp: deal.geschaeftstyp as Geschaeftstyp,
    durchfuehrungsform: deal.durchfuehrungsform as Durchfuehrungsform,
    lead_quelle: deal.lead_quelle as LeadQuelle,
    rechnungstraeger: deal.rechnungstraeger as Rechnungstraeger,
    consultant_id: deal.consultant_id!,
    agreed_amount_eur: deal.amount ?? 0,
    description: deal.description,
    customer: {
      company_name: deal.company_name ?? null,
      contact_name: contactName,
      contact_email: deal.primary_contact?.email ?? null,
      contact_phone: deal.primary_contact?.phone ?? null,
    },
    offer_pdf_path: deal.latest_offer_pdf_path ?? null,
  };
}
