import type { ConfigurationContextValue } from "./ConfigurationContext";
// Import the logos as module assets so Vite resolves their URL relative to the
// JS chunk (import.meta.url), not the current route. A plain "./logos/..." path
// breaks on nested routes like /oauth/consent and under a deployment sub-path.
import darkModeLogo from "./logos/logo_atomic_crm_dark.svg";
import lightModeLogo from "./logos/logo_atomic_crm_light.svg";

export const defaultDarkModeLogo = darkModeLogo;
export const defaultLightModeLogo = lightModeLogo;

export const defaultCurrency = "EUR";

export const defaultTitle = "EWU AtomicCRM";

export const defaultCompanySectors = [
  { value: "beratung-dienstleistung", label: "Beratung & Dienstleistung" },
  { value: "bildung-oeffentlich", label: "Bildung & Öffentlicher Sektor" },
  { value: "gesundheit-soziales", label: "Gesundheit & Sozialwesen" },
  { value: "handel-konsum", label: "Handel & Konsum" },
  { value: "industrie-produktion", label: "Industrie & Produktion" },
  { value: "it-software", label: "IT & Software" },
  { value: "medien-kommunikation", label: "Medien & Kommunikation" },
  { value: "finanzen-versicherung", label: "Finanzen & Versicherung" },
  { value: "sonstiges", label: "Sonstiges" },
];

export const defaultDealStages = [
  { value: "opportunity", label: "Anfrage / Erstkontakt" },
  { value: "proposal-sent", label: "Angebot gesendet" },
  { value: "in-negociation", label: "In Verhandlung" },
  { value: "won", label: "Gewonnen" },
  { value: "lost", label: "Verloren" },
  { value: "delayed", label: "Zurückgestellt" },
];

export const defaultDealPipelineStatuses = ["won"];

export const defaultDealCategories = [
  { value: "einzelcoaching", label: "Einzelcoaching" },
  { value: "b2b-schulung", label: "B2B-Schulung" },
  { value: "workshop-gruppe", label: "Workshop / Gruppe" },
  { value: "outplacement", label: "Outplacement" },
  { value: "fuehrungskraefte", label: "Führungskräfteentwicklung" },
  { value: "other", label: "Sonstiges" },
];

export const defaultNoteStatuses = [
  { value: "cold", label: "Kalt", color: "#7dbde8" },
  { value: "warm", label: "Warm", color: "#e8cb7d" },
  { value: "hot", label: "Heiß", color: "#e88b7d" },
  { value: "in-contract", label: "Im Vertrag", color: "#a4e87d" },
];

export const defaultTaskTypes = [
  { value: "call", label: "Telefonat" },
  { value: "email", label: "E-Mail" },
  { value: "meeting", label: "Termin / Meeting" },
  { value: "follow-up", label: "Nachfassen" },
  { value: "demo", label: "Angebot / Konzept" },
  { value: "none", label: "Sonstiges" },
];

export const defaultConfiguration: ConfigurationContextValue = {
  companySectors: defaultCompanySectors,
  currency: defaultCurrency,
  dealCategories: defaultDealCategories,
  dealPipelineStatuses: defaultDealPipelineStatuses,
  dealStages: defaultDealStages,
  noteStatuses: defaultNoteStatuses,
  taskTypes: defaultTaskTypes,
  title: defaultTitle,
  darkModeLogo: defaultDarkModeLogo,
  lightModeLogo: defaultLightModeLogo,
};
