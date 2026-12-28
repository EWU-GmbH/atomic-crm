export type Geschaeftstyp = "selbstzahler" | "b2b";
export type Durchfuehrungsform = "einzel" | "gruppe_workshop" | "mischform";
export type LeadQuelle = "eigenakquise" | "ewu";
export type Rechnungstraeger = "ewu_gmbh" | "ewu_dr_wallberg_partner_gmbh";
export type ConsultantFeeMode =
  "fixed_unit_rate" | "flat_fee" | "revenue_share";
export type CustomerVatTreatment = "taxable_19" | "exempt_4_21";
export type CdsSyncStatus = "pending" | "ready" | "synced" | "error";

export type SupplierCategory =
  | "trainer"
  | "raum"
  | "technik"
  | "druck"
  | "software"
  | "catering"
  | "sonstiges";

export type SupplierStatus = "aktiv" | "archiviert";
export type ConsultantStatus = "aktiv" | "inaktiv";
export type OfferTemplateType = "positionsangebot" | "konzeptangebot";
export type OfferStatus = "entwurf" | "versendet" | "angenommen" | "abgelehnt";

export const GESCHAEFTSTYP_CHOICES = [
  { id: "selbstzahler" as const, name: "Selbstzahler" },
  { id: "b2b" as const, name: "B2B / Unternehmen" },
];

export const DURCHFUEHRUNGSFORM_CHOICES = [
  { id: "einzel" as const, name: "Einzelmaßnahme" },
  { id: "gruppe_workshop" as const, name: "Gruppe / Workshop" },
  { id: "mischform" as const, name: "Mischform (Einzel + Gruppe)" },
];

export const LEAD_QUELLE_CHOICES = [
  { id: "eigenakquise" as const, name: "Eigenakquise" },
  { id: "ewu" as const, name: "EWU" },
];

export const RECHNUNGSTRAEGER_CHOICES = [
  { id: "ewu_gmbh" as const, name: "EWU GmbH" },
  {
    id: "ewu_dr_wallberg_partner_gmbh" as const,
    name: "EWU Dr. Wallberg & Partner GmbH / Karriere.Haus",
  },
];

export const CONSULTANT_FEE_MODE_CHOICES = [
  { id: "fixed_unit_rate" as const, name: "Fester Satz (UE / Std / Tag)" },
  { id: "flat_fee" as const, name: "Pauschalhonorar (Netto)" },
  { id: "revenue_share" as const, name: "Umsatzbeteiligung (%)" },
];

export const CUSTOMER_VAT_TREATMENT_CHOICES = [
  { id: "taxable_19" as const, name: "Regelbesteuerung 19 % USt" },
  { id: "exempt_4_21" as const, name: "Steuerfrei nach § 4 Nr. 21 UStG" },
];

export const SUPPLIER_CATEGORY_CHOICES = [
  { id: "trainer" as const, name: "Trainer / Dienstleister" },
  { id: "raum" as const, name: "Raumvermieter" },
  { id: "technik" as const, name: "Technik / Ausstattung" },
  { id: "druck" as const, name: "Druck / Material" },
  { id: "software" as const, name: "Software / Lizenzen" },
  { id: "catering" as const, name: "Catering / Verpflegung" },
  { id: "sonstiges" as const, name: "Sonstiges" },
];

export const SUPPLIER_STATUS_CHOICES = [
  { id: "aktiv" as const, name: "Aktiv" },
  { id: "archiviert" as const, name: "Archiviert" },
];

export const OFFER_TEMPLATE_CHOICES = [
  { id: "positionsangebot" as const, name: "Positionsangebot" },
  { id: "konzeptangebot" as const, name: "Konzeptangebot" },
];

export const OFFER_STATUS_CHOICES = [
  { id: "entwurf" as const, name: "Entwurf" },
  { id: "versendet" as const, name: "Versendet" },
  { id: "angenommen" as const, name: "Angenommen" },
  { id: "abgelehnt" as const, name: "Abgelehnt" },
];

export const CDS_SYNC_STATUS_LABELS: Record<CdsSyncStatus, string> = {
  pending: "Offen",
  ready: "Bereit für CDS",
  synced: "An CDS übergeben",
  error: "Fehler bei Übergabe",
};

export const RECHNUNGSTRAEGER_DETAILS: Record<
  Rechnungstraeger,
  { name: string; brand: string; footer: string }
> = {
  ewu_gmbh: {
    name: "EWU GmbH",
    brand: "EWU Unternehmensberatung",
    footer: "EWU GmbH | Leipzig | www.ewu-unternehmensberatung.de",
  },
  ewu_dr_wallberg_partner_gmbh: {
    name: "EWU Dr. Wallberg & Partner GmbH",
    brand: "Karriere.Haus",
    footer:
      "EWU Dr. Wallberg & Partner GmbH | Karriere.Haus | Leipzig | www.karriere.haus",
  },
};

export const findChoiceLabel = (
  choices: Array<{ id: string; name: string }>,
  value?: string | null,
): string => {
  if (!value) return "-";
  return choices.find((c) => c.id === value)?.name ?? value;
};

export const CONSULTANT_STATUS_CHOICES = [
  { id: "aktiv" as const, name: "Aktiv" },
  { id: "inaktiv" as const, name: "Inaktiv" },
];

export const formatConsultantScopes = (consultant: {
  does_avgs?: boolean | null;
  does_selbstzahler?: boolean | null;
  does_b2b?: boolean | null;
}): string => {
  const scopes: string[] = [];
  if (consultant.does_avgs) scopes.push("AVGS");
  if (consultant.does_selbstzahler) scopes.push("Selbstzahler");
  if (consultant.does_b2b) scopes.push("B2B");
  return scopes.join(", ");
};

export const formatConsultantLabel = (consultant: {
  full_name: string;
  short_code?: string | null;
  does_avgs?: boolean | null;
  does_selbstzahler?: boolean | null;
  does_b2b?: boolean | null;
}): string => {
  const base = consultant.short_code
    ? `${consultant.full_name} (${consultant.short_code})`
    : consultant.full_name;
  const scopes = formatConsultantScopes(consultant);
  if (scopes && !consultant.does_avgs) {
    return `${base} [${scopes}]`;
  }
  return base;
};
