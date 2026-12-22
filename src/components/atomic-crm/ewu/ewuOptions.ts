export type Geschaeftstyp = "selbstzahler" | "b2b";
export type Durchfuehrungsform = "einzel" | "gruppe_workshop" | "mischform";
export type LeadQuelle = "eigenakquise" | "ewu";
export type Rechnungstraeger = "ewu_gmbh" | "ewu_partner_gmbh";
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
    id: "ewu_partner_gmbh" as const,
    name: "EWU Dr. Wallberg & Partner GmbH / Karriere.Haus",
  },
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
  ewu_partner_gmbh: {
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
  if (!value) return "—";
  return choices.find((c) => c.id === value)?.name ?? value;
};
