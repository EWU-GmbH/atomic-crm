import { useLocaleState, useRecordContext, useTranslate } from "ra-core";
import { DataTable } from "@/components/admin/data-table";
import { ReferenceField } from "@/components/admin/reference-field";
import { TextField } from "@/components/admin/text-field";

import { formatRelativeDate } from "../misc/RelativeDate";
import { Status } from "../misc/Status";
import type { Contact } from "../types";
import { Avatar } from "./Avatar";

const ContactNameCell = () => {
  const record = useRecordContext<Contact>();
  if (!record) return null;
  const fullName = `${record.first_name ?? ""} ${record.last_name ?? ""}`.trim();
  return (
    <div className="flex items-center gap-2.5 min-w-[180px]">
      <Avatar width={25} height={25} />
      <span className="font-medium truncate">{fullName || "-"}</span>
    </div>
  );
};

const ContactEmailCell = () => {
  const record = useRecordContext<Contact>();
  const email = record?.email_jsonb?.[0]?.email;
  if (!email) return null;
  return <span className="truncate block max-w-[220px]">{email}</span>;
};

const ContactPhoneCell = () => {
  const record = useRecordContext<Contact>();
  const phone = record?.phone_jsonb?.[0]?.number;
  if (!phone) return null;
  return <span className="whitespace-nowrap">{phone}</span>;
};

const ContactStatusCell = () => {
  const record = useRecordContext<Contact>();
  if (!record?.status) return null;
  return <Status status={record.status} />;
};

const ContactLastSeenCell = () => {
  const record = useRecordContext<Contact>();
  const [locale = "de"] = useLocaleState();
  if (!record?.last_seen) return null;
  return (
    <span className="whitespace-nowrap text-muted-foreground">
      {formatRelativeDate(record.last_seen, locale)}
    </span>
  );
};

export const ContactTableList = () => {
  const translate = useTranslate();

  return (
    <DataTable<Contact>
      storeKey="contacts.datatable"
      rowClick="show"
      bulkActionsToolbar={<></>}
      className="bg-background"
    >
      <DataTable.Col
        source="last_name"
        label={translate("resources.contacts.name", {
          smart_count: 1,
          _: "Kontakt",
        })}
      >
        <ContactNameCell />
      </DataTable.Col>
      <DataTable.Col
        source="title"
        label={translate("resources.contacts.fields.title", {
          _: "Position",
        })}
      />
      <DataTable.Col
        source="company_id"
        label={translate("resources.contacts.fields.company_id", {
          _: "Unternehmen",
        })}
      >
        <ReferenceField source="company_id" reference="companies" link={false}>
          <TextField source="name" />
        </ReferenceField>
      </DataTable.Col>
      <DataTable.Col
        source="email_fts"
        disableSort
        label={translate("resources.contacts.fields.email", {
          _: "E-Mail",
        })}
      >
        <ContactEmailCell />
      </DataTable.Col>
      <DataTable.Col
        source="phone_fts"
        disableSort
        label={translate("resources.contacts.fields.phone_number", {
          _: "Telefon",
        })}
      >
        <ContactPhoneCell />
      </DataTable.Col>
      <DataTable.Col
        source="status"
        label={translate("resources.contacts.fields.status", {
          _: "Status",
        })}
      >
        <ContactStatusCell />
      </DataTable.Col>
      <DataTable.Col
        source="last_seen"
        label={translate("resources.contacts.fields.last_seen", {
          _: "Letzter Kontakt",
        })}
      >
        <ContactLastSeenCell />
      </DataTable.Col>
    </DataTable>
  );
};
