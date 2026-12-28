import type {
  Company,
  Contact,
  ContactNote,
  Deal,
  DealNote,
  Offer,
  Sale,
  CdsConsultant,
  Supplier,
  Tag,
  Task,
} from "../../../types";
import type { ConfigurationContextValue } from "../../../root/ConfigurationContext";

export interface Db {
  companies: Company[];
  contacts: Contact[];
  contact_notes: ContactNote[];
  deals: Deal[];
  deal_notes: DealNote[];
  cds_consultants: CdsConsultant[];
  suppliers: Supplier[];
  offers: Offer[];
  sales: Sale[];
  tags: Tag[];
  tasks: Task[];
  configuration: Array<{ id: number; config: ConfigurationContextValue }>;
}
