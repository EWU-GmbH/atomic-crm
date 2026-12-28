import type { Identifier, RaRecord } from "ra-core";
import type { ComponentType } from "react";

import type {
  COMPANY_CREATED,
  CONTACT_CREATED,
  CONTACT_NOTE_CREATED,
  DEAL_CREATED,
  DEAL_NOTE_CREATED,
} from "./consts";
import type {
  CdsSyncStatus,
  ConsultantFeeMode,
  CustomerVatTreatment,
  Durchfuehrungsform,
  Geschaeftstyp,
  LeadQuelle,
  OfferStatus,
  OfferTemplateType,
  Rechnungstraeger,
  SupplierCategory,
  ConsultantStatus,
  SupplierStatus,
} from "./ewu/ewuOptions";

export type SignUpData = {
  email: string;
  password: string;
  first_name: string;
  last_name: string;
};

export type SalesFormData = {
  avatar?: string;
  email: string;
  secondary_emails?: string[];
  password?: string;
  first_name: string;
  last_name: string;
  administrator: boolean;
  disabled: boolean;
};

export type Sale = {
  first_name: string;
  last_name: string;
  administrator: boolean;
  avatar?: RAFile;
  disabled?: boolean;
  user_id: string;
  cds_profile_id?: string | null;

  /**
   * This is a copy of the user's email, to make it easier to handle by react admin
   * DO NOT UPDATE this field directly, it should be updated by the backend
   */
  email: string;

  secondary_emails?: string[];

  /**
   * This is used by the fake rest provider to store the password
   * DO NOT USE this field in your code besides the fake rest provider
   * @deprecated
   */
  password?: string;
} & Pick<RaRecord, "id">;

export type Company = {
  name: string;
  logo: RAFile;
  sector: string;
  size: 1 | 10 | 50 | 250 | 500;
  linkedin_url: string;
  website: string;
  phone_number: string;
  address: string;
  zipcode: string;
  city: string;
  state_abbr: string;
  sales_id?: Identifier;
  created_at: string;
  description: string;
  revenue: string;
  tax_identifier: string;
  country: string;
  context_links?: string[];
  nb_contacts?: number;
  nb_deals?: number;
} & Pick<RaRecord, "id">;

export type EmailAndType = {
  email: string;
  type: "Work" | "Home" | "Other";
};

export type PhoneNumberAndType = {
  number: string;
  type: "Work" | "Home" | "Other";
};

export type Contact = {
  first_name: string;
  last_name: string;
  title: string;
  company_id?: Identifier | null;
  email_jsonb: EmailAndType[];
  avatar?: Partial<RAFile>;
  linkedin_url?: string | null;
  first_seen: string;
  last_seen: string;
  has_newsletter: boolean;
  tags: number[];
  gender: string;
  sales_id?: Identifier;
  status: string;
  background: string;
  phone_jsonb: PhoneNumberAndType[];
  nb_tasks?: number;
  company_name?: string;
  lead_quelle?: LeadQuelle;
  linkedin_import_message?: string | null;
  linkedin_imported_at?: string | null;
} & Pick<RaRecord, "id">;

export type ContactNote = {
  contact_id: Identifier;
  text: string;
  date: string;
  sales_id: Identifier;
  status: string;
  attachments?: AttachmentNote[];
} & Pick<RaRecord, "id">;

export type Deal = {
  name: string;
  company_id: Identifier;
  contact_ids: Identifier[];
  categories: string[];
  stage: string;
  description: string;
  amount: number;
  created_at: string;
  updated_at: string;
  archived_at?: string;
  expected_closing_date: string | null;
  sales_id: Identifier;
  index: number;
  geschaeftstyp?: Geschaeftstyp;
  durchfuehrungsform?: Durchfuehrungsform;
  lead_quelle?: LeadQuelle;
  rechnungstraeger?: Rechnungstraeger;
  consultant_id?: string | null;
  sourced_by_consultant_id?: string | null;
  service_from?: string | null;
  service_to?: string | null;
  consultant_fee_mode?: ConsultantFeeMode;
  consultant_net_rate_eur?: number | null;
  consultant_share_percent?: number | null;
  acquisition_bonus_net_eur?: number | null;
  customer_vat_treatment?: CustomerVatTreatment;
  cds_line_items?: Array<{
    item_type: "einzelcoaching" | "gruppe_workshop" | "pauschale";
    description: string;
    unit: "ue" | "hour" | "day" | "flat";
    quantity: number;
    customer_unit_net_eur: number;
    customer_vat_rate_percent: number;
  }>;
  cds_project_id?: string | null;
  cds_synced_at?: string | null;
  cds_sync_status?: CdsSyncStatus;
  cds_sync_error?: string | null;
} & Pick<RaRecord, "id">;

export type DealNote = {
  deal_id: Identifier;
  text: string;
  date: string;
  sales_id: Identifier;
  attachments?: AttachmentNote[];

  // This is defined for compatibility with `ContactNote`
  status?: undefined;
} & Pick<RaRecord, "id">;

export type CdsConsultant = {
  id: string;
  created_at?: string;
  updated_at?: string;
  full_name: string;
  short_code?: string | null;
  email?: string | null;
  cds_profile_id?: string | null;
  does_avgs: boolean;
  does_selbstzahler: boolean;
  does_b2b: boolean;
  status: ConsultantStatus;
  notes?: string | null;
};

export type Supplier = {
  created_at?: string;
  updated_at?: string;
  name: string;
  category: SupplierCategory;
  contact_name?: string | null;
  email?: string | null;
  phone?: string | null;
  website?: string | null;
  address?: string | null;
  zipcode?: string | null;
  city?: string | null;
  country?: string | null;
  terms?: string | null;
  status: SupplierStatus;
  notes?: string | null;
  documents?: AttachmentNote[];
  sales_id?: Identifier;
} & Pick<RaRecord, "id">;

export type OfferLineItem = {
  description: string;
  unit: "UE" | "Tag" | "Std" | "Pauschale";
  quantity: number;
  unit_price: number;
};

export type OfferConceptSections = {
  anschreiben?: string;
  ziele?: string;
  module?: string;
  methodik?: string;
  tagesablauf?: string;
  kurzprofil?: string;
};

export type Offer = {
  created_at?: string;
  updated_at?: string;
  deal_id: Identifier;
  sales_id?: Identifier;
  offer_number: string;
  version: number;
  template_type: OfferTemplateType;
  rechnungstraeger: Rechnungstraeger;
  status: OfferStatus;
  title: string;
  valid_until?: string | null;
  line_items: OfferLineItem[];
  concept_sections: OfferConceptSections;
  net_total: number;
  vat_rate: number;
  gross_total: number;
  pdf_attachment?: Partial<RAFile> | null;
} & Pick<RaRecord, "id">;

export type Tag = {
  id: number;
  name: string;
  color: string;
};

export type Task = {
  contact_id: Identifier;
  type: string;
  text: string;
  due_date: string;
  done_date?: string | null;
  sales_id?: Identifier;
  created_at?: string;
} & Pick<RaRecord, "id">;

export type ActivityCompanyCreated = {
  type: typeof COMPANY_CREATED;
  company_id: Identifier;
  company: Company;
  sales_id: Identifier;
  date: string;
} & Pick<RaRecord, "id">;

export type ActivityContactCreated = {
  type: typeof CONTACT_CREATED;
  company_id: Identifier;
  sales_id?: Identifier;
  contact: Contact;
  date: string;
} & Pick<RaRecord, "id">;

export type ActivityContactNoteCreated = {
  type: typeof CONTACT_NOTE_CREATED;
  sales_id?: Identifier;
  contactNote: ContactNote;
  date: string;
} & Pick<RaRecord, "id">;

export type ActivityDealCreated = {
  type: typeof DEAL_CREATED;
  company_id: Identifier;
  sales_id?: Identifier;
  deal: Deal;
  date: string;
};

export type ActivityDealNoteCreated = {
  type: typeof DEAL_NOTE_CREATED;
  sales_id?: Identifier;
  dealNote: DealNote;
  date: string;
};

export type Activity = RaRecord &
  (
    | ActivityCompanyCreated
    | ActivityContactCreated
    | ActivityContactNoteCreated
    | ActivityDealCreated
    | ActivityDealNoteCreated
  );

export interface RAFile {
  src: string;
  title: string;
  path?: string;
  rawFile: File;
  type?: string;
}

export type AttachmentNote = RAFile;

export interface LabeledValue {
  value: string;
  label: string;
}

export type DealStage = LabeledValue;

export interface NoteStatus extends LabeledValue {
  color: string;
}

export interface ContactGender {
  value: string;
  label: string;
  icon: ComponentType<{ className?: string }>;
}

export type SearchResourceName =
  "companies" | "contacts" | "deals" | "tasks" | "contact_notes" | "deal_notes";

export type SearchResult = {
  resource: SearchResourceName;
  record_id: Identifier;
  title: string | null;
  subtitle: string | null;
  contact_id: Identifier | null;
  deal_id: Identifier | null;
  date: string | null;
  /** The searched fields, to show and highlight where the query matched. */
  content: string | null;
};

export type MailboxRecord = {
  id: number;
  created_at: string;
  updated_at: string;
  email_address: string;
  display_name: string | null;
  provider: "imap" | "m365_graph";
  sync_runtime: "railway_imap" | "edge_graph";
  status: "active" | "paused" | "error";
  is_shared: boolean;
  owner_sales_id: number | null;
  imap_host: string;
  imap_port: number;
  initial_lookback_days: number;
  sync_cursor: Record<string, unknown>;
  last_sync_at: string | null;
  last_success_at: string | null;
  last_error_at: string | null;
  last_error_kind: string | null;
  sync_error: string | null;
  consecutive_sync_failures: number;
};

export type EmailMessageRecord = {
  id: number;
  created_at: string;
  updated_at: string;
  mailbox_id: number | null;
  mailbox: string;
  provider_message_id: string;
  internet_message_id: string | null;
  folder_name: string;
  direction: "inbound" | "outbound";
  from_email: string;
  to_emails: string[];
  cc_emails: string[];
  subject: string;
  body_text: string;
  body_preview: string;
  received_at: string;
  matched_contact_id: number | null;
  matched_deal_id: number | null;
  contact_note_id: number | null;
  sales_id: number | null;
  match_status: "matched" | "unmatched" | "blocked";
  matched_by: string | null;
  manual_override: boolean;
  has_attachments: boolean;
};
