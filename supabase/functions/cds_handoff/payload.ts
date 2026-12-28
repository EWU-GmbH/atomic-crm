export type Geschaeftstyp = "selbstzahler" | "b2b";
export type Durchfuehrungsform = "einzel" | "gruppe_workshop" | "mischform";
export type CdsDeliveryFormat =
  | "einzelcoaching"
  | "gruppe_workshop"
  | "mischform";
export type LeadQuelle = "eigenakquise" | "ewu";
export type Rechnungstraeger = "ewu_gmbh" | "ewu_dr_wallberg_partner_gmbh";
export type ConsultantFeeMode = "fixed_unit_rate" | "flat_fee" | "revenue_share";
export type CustomerVatTreatment = "taxable_19" | "exempt_4_21";
export type CdsLineItemType =
  | "einzelcoaching"
  | "gruppe_workshop"
  | "pauschale";
export type CdsLineItemUnit = "ue" | "hour" | "day" | "flat";

export interface CdsLineItem {
  item_type: CdsLineItemType;
  description: string;
  unit: CdsLineItemUnit;
  quantity: number;
  customer_unit_net_eur: number;
  customer_vat_rate_percent: number;
  /** Optionaler positionsbezogener Netto-Beratersatz (z. B. bei Mischformen mit verschiedenen Einheiten). */
  consultant_unit_net_eur?: number | null;
}

export interface OfferLineItemSource {
  description: string;
  unit: "UE" | "Tag" | "Std" | "Pauschale" | string;
  quantity: number;
  unit_price: number;
}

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
  sourced_by_consultant_id?: string | null;
  service_from?: string | null;
  service_to?: string | null;
  consultant_fee_mode?: string | null;
  consultant_net_rate_eur?: number | null;
  consultant_share_percent?: number | null;
  acquisition_bonus_net_eur?: number | null;
  customer_vat_treatment?: string | null;
  cds_line_items?: CdsLineItem[] | null;
  cds_project_id: string | null;
  company_name?: string | null;
  primary_contact?: {
    first_name?: string | null;
    last_name?: string | null;
    email?: string | null;
    phone?: string | null;
  } | null;
  latest_offer_pdf_path?: string | null;
  latest_offer_line_items?: OfferLineItemSource[] | null;
  latest_offer_vat_rate?: number | null;
}

export interface CdsHandoffPayload {
  crm_deal_id: string;
  atomic_crm_deal_id: number;
  deal_title: string;
  business_line: Geschaeftstyp;
  delivery_format: CdsDeliveryFormat;
  lead_source: LeadQuelle;
  billing_entity: Rechnungstraeger;
  consultant_id: string;
  sourced_by_consultant_id: string | null;
  service_from: string;
  service_to: string;
  line_items: CdsLineItem[];
  consultant_fee_mode: ConsultantFeeMode;
  consultant_net_rate_eur: number | null;
  consultant_share_percent: number | null;
  acquisition_bonus_net_eur: number | null;
  customer_vat_treatment: CustomerVatTreatment;
  consultant_vat_policy: {
    avgs_4_21_b_bb_applies: false;
  };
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
  "ewu_dr_wallberg_partner_gmbh",
]);
const VALID_FEE_MODES = new Set<ConsultantFeeMode>([
  "fixed_unit_rate",
  "flat_fee",
  "revenue_share",
]);
const VALID_VAT_TREATMENTS = new Set<CustomerVatTreatment>([
  "taxable_19",
  "exempt_4_21",
]);
const VALID_ITEM_TYPES = new Set<CdsLineItemType>([
  "einzelcoaching",
  "gruppe_workshop",
  "pauschale",
]);
const VALID_UNITS = new Set<CdsLineItemUnit>(["ue", "hour", "day", "flat"]);
const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export function mapDeliveryFormatToCds(
  format: Durchfuehrungsform,
): CdsDeliveryFormat {
  return format === "einzel" ? "einzelcoaching" : format;
}

export function mapOfferUnitToCdsUnit(unit: string): CdsLineItemUnit {
  switch (unit.trim().toLowerCase()) {
    case "ue":
      return "ue";
    case "std":
    case "hour":
      return "hour";
    case "tag":
    case "day":
      return "day";
    default:
      return "flat";
  }
}

export function resolveCdsLineItems(deal: DealHandoffSource): CdsLineItem[] {
  if (Array.isArray(deal.cds_line_items) && deal.cds_line_items.length > 0) {
    return deal.cds_line_items;
  }

  const defaultVatRate =
    deal.customer_vat_treatment === "exempt_4_21"
      ? 0
      : (deal.latest_offer_vat_rate ?? 19);

  const defaultItemType: CdsLineItemType =
    deal.durchfuehrungsform === "gruppe_workshop"
      ? "gruppe_workshop"
      : deal.durchfuehrungsform === "einzel"
        ? "einzelcoaching"
        : "pauschale";

  if (
    Array.isArray(deal.latest_offer_line_items) &&
    deal.latest_offer_line_items.length > 0
  ) {
    return deal.latest_offer_line_items.map((item) => ({
      item_type: defaultItemType,
      description: item.description,
      unit: mapOfferUnitToCdsUnit(item.unit),
      quantity: Number(item.quantity) || 0,
      customer_unit_net_eur: Number(item.unit_price) || 0,
      customer_vat_rate_percent: defaultVatRate,
    }));
  }

  if (deal.durchfuehrungsform === "einzel" && (deal.amount ?? 0) > 0) {
    return [
      {
        item_type: "einzelcoaching",
        description: deal.name,
        unit: "flat",
        quantity: 1,
        customer_unit_net_eur: deal.amount ?? 0,
        customer_vat_rate_percent: defaultVatRate,
      },
    ];
  }

  return [];
}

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
      "Pflichtfeld Rechnungsträger (ewu_gmbh/ewu_dr_wallberg_partner_gmbh) fehlt oder ist ungültig.",
    );
  }

  if (!deal.consultant_id || !UUID_REGEX.test(deal.consultant_id)) {
    errors.push(
      "Pflichtfeld Dozent (gültige CDS public.profiles.id UUID) fehlt.",
    );
  }

  if (
    deal.sourced_by_consultant_id &&
    !UUID_REGEX.test(deal.sourced_by_consultant_id)
  ) {
    errors.push(
      "Feld Akquise-Berater (sourced_by_consultant_id) muss eine gültige UUID sein.",
    );
  }

  if (deal.acquisition_bonus_net_eur != null) {
    if (deal.acquisition_bonus_net_eur < 0) {
      errors.push("Akquisebonus (acquisition_bonus_net_eur) darf nicht negativ sein.");
    } else if (deal.acquisition_bonus_net_eur > 0) {
      if (deal.lead_quelle !== "eigenakquise") {
        errors.push(
          "Akquisebonus (acquisition_bonus_net_eur) ist nur bei lead_source 'eigenakquise' zulässig.",
        );
      }
      if (
        !deal.sourced_by_consultant_id ||
        !UUID_REGEX.test(deal.sourced_by_consultant_id)
      ) {
        errors.push(
          "Bei Akquisebonus > 0 ist ein gültiger Akquise-Berater (sourced_by_consultant_id) erforderlich.",
        );
      }
    }
  }

  if (!deal.service_from || !ISO_DATE_REGEX.test(deal.service_from)) {
    errors.push(
      "Pflichtfeld Leistungszeitraum Beginn (service_from, YYYY-MM-DD, § 14 UStG) fehlt.",
    );
  }

  if (!deal.service_to || !ISO_DATE_REGEX.test(deal.service_to)) {
    errors.push(
      "Pflichtfeld Leistungszeitraum Ende (service_to, YYYY-MM-DD, § 14 UStG) fehlt.",
    );
  }

  if (
    deal.service_from &&
    deal.service_to &&
    ISO_DATE_REGEX.test(deal.service_from) &&
    ISO_DATE_REGEX.test(deal.service_to) &&
    deal.service_to < deal.service_from
  ) {
    errors.push(
      "Leistungszeitraum Ende (service_to) darf nicht vor Beginn (service_from) liegen.",
    );
  }

  const resolvedItems = resolveCdsLineItems(deal);
  const allItemsHaveConsultantRate =
    resolvedItems.length > 0 &&
    resolvedItems.every(
      (item) =>
        item.consultant_unit_net_eur != null &&
        item.consultant_unit_net_eur >= 0,
    );

  const feeMode = (deal.consultant_fee_mode ?? "fixed_unit_rate") as string;
  if (!VALID_FEE_MODES.has(feeMode as ConsultantFeeMode)) {
    errors.push(
      "Honorarmodell (fixed_unit_rate/flat_fee/revenue_share) ist ungültig.",
    );
  } else if (feeMode === "revenue_share") {
    if (
      deal.consultant_share_percent == null ||
      deal.consultant_share_percent < 0 ||
      deal.consultant_share_percent > 100
    ) {
      errors.push(
        "Bei Umsatzbeteiligung (revenue_share) ist ein gültiger Prozentsatz (0 bis 100) erforderlich.",
      );
    }
  } else if (
    feeMode === "fixed_unit_rate" &&
    resolvedItems.length > 0 &&
    new Set(resolvedItems.map((item) => item.unit)).size > 1 &&
    !allItemsHaveConsultantRate
  ) {
    errors.push(
      "Bei fixed_unit_rate mit gemischten Einheiten in line_items muss jede Position ein eigenes consultant_unit_net_eur >= 0 enthalten.",
    );
  } else if (
    !(feeMode === "fixed_unit_rate" && allItemsHaveConsultantRate) &&
    (deal.consultant_net_rate_eur == null || deal.consultant_net_rate_eur < 0)
  ) {
    errors.push(
      "Für fixed_unit_rate/flat_fee ist ein gültiges Netto-Beraterhonorar (consultant_net_rate_eur) erforderlich.",
    );
  }

  const vatTreatment = (deal.customer_vat_treatment ?? "taxable_19") as string;
  if (!VALID_VAT_TREATMENTS.has(vatTreatment as CustomerVatTreatment)) {
    errors.push(
      "Kunden-USt-Behandlung (taxable_19/exempt_4_21) ist ungültig.",
    );
  }

  if (resolvedItems.length === 0) {
    errors.push(
      "Mindestens eine Leistungsposition (line_items) ist erforderlich (insbesondere bei Gruppe/Workshop oder Mischform).",
    );
  } else {
    resolvedItems.forEach((item, index) => {
      if (!VALID_ITEM_TYPES.has(item.item_type)) {
        errors.push(`Position ${index + 1}: Ungültiger item_type.`);
      }
      if (!VALID_UNITS.has(item.unit)) {
        errors.push(`Position ${index + 1}: Ungültige Einheit (unit).`);
      }
      if (!item.description?.trim()) {
        errors.push(`Position ${index + 1}: Beschreibung fehlt.`);
      }
      if (!(item.quantity > 0)) {
        errors.push(`Position ${index + 1}: Menge muss > 0 sein.`);
      }
      if (item.customer_unit_net_eur < 0) {
        errors.push(`Position ${index + 1}: Netto-Einzelpreis darf nicht negativ sein.`);
      }
      if (
        item.consultant_unit_net_eur != null &&
        item.consultant_unit_net_eur < 0
      ) {
        errors.push(
          `Position ${index + 1}: Netto-Beratersatz darf nicht negativ sein.`,
        );
      }
    });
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

  const feeMode = (deal.consultant_fee_mode ??
    "fixed_unit_rate") as ConsultantFeeMode;
  const vatTreatment = (deal.customer_vat_treatment ??
    "taxable_19") as CustomerVatTreatment;

  return {
    crm_deal_id: `atomic-crm-deal-${deal.id}`,
    atomic_crm_deal_id: deal.id,
    deal_title: deal.name,
    business_line: deal.geschaeftstyp as Geschaeftstyp,
    delivery_format: mapDeliveryFormatToCds(
      deal.durchfuehrungsform as Durchfuehrungsform,
    ),
    lead_source: deal.lead_quelle as LeadQuelle,
    billing_entity: deal.rechnungstraeger as Rechnungstraeger,
    consultant_id: deal.consultant_id!,
    sourced_by_consultant_id: deal.sourced_by_consultant_id ?? null,
    service_from: deal.service_from!,
    service_to: deal.service_to!,
    line_items: resolveCdsLineItems(deal),
    consultant_fee_mode: feeMode,
    consultant_net_rate_eur: deal.consultant_net_rate_eur ?? null,
    consultant_share_percent: deal.consultant_share_percent ?? null,
    acquisition_bonus_net_eur: deal.acquisition_bonus_net_eur ?? null,
    customer_vat_treatment: vatTreatment,
    consultant_vat_policy: {
      avgs_4_21_b_bb_applies: false,
    },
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
