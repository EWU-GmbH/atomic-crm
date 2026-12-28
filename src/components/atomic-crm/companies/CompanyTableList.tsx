import { useRecordContext, useTranslate } from "ra-core";
import { DataTable } from "@/components/admin/data-table";

import { useConfigurationContext } from "../root/ConfigurationContext";
import type { Company } from "../types";
import { CompanyAvatar } from "./CompanyAvatar";
import { getTranslatedCompanySizeLabel } from "./getTranslatedCompanySizeLabel";
import { sizes } from "./sizes";

const CompanyNameCell = () => {
  const record = useRecordContext<Company>();
  if (!record) return null;
  return (
    <div className="flex items-center gap-2.5 min-w-[180px]">
      <CompanyAvatar width={20} height={20} />
      <span className="font-medium truncate">{record.name}</span>
    </div>
  );
};

const CompanySectorCell = () => {
  const record = useRecordContext<Company>();
  const { companySectors } = useConfigurationContext();
  if (!record?.sector) return null;
  const sector = companySectors.find((s) => s.value === record.sector);
  return <span>{sector?.label ?? record.sector}</span>;
};

const CompanySizeCell = () => {
  const record = useRecordContext<Company>();
  const translate = useTranslate();
  if (!record?.size) return null;
  const size = sizes.find((s) => s.id === record.size);
  if (!size) return <span>{record.size}</span>;
  return <span>{getTranslatedCompanySizeLabel(size, translate)}</span>;
};

export const CompanyTableList = () => {
  const translate = useTranslate();

  return (
    <DataTable<Company>
      storeKey="companies.datatable"
      rowClick="show"
      bulkActionButtons={false}
      className="bg-background"
    >
      <DataTable.Col
        source="name"
        label={translate("resources.companies.fields.name", {
          _: "Unternehmensname",
        })}
      >
        <CompanyNameCell />
      </DataTable.Col>
      <DataTable.Col
        source="sector"
        label={translate("resources.companies.fields.sector", {
          _: "Branche",
        })}
      >
        <CompanySectorCell />
      </DataTable.Col>
      <DataTable.Col
        source="size"
        label={translate("resources.companies.fields.size", {
          _: "Größe",
        })}
      >
        <CompanySizeCell />
      </DataTable.Col>
      <DataTable.Col
        source="city"
        label={translate("resources.companies.fields.city", {
          _: "Ort",
        })}
      />
      <DataTable.NumberCol
        source="nb_contacts"
        label={translate("resources.contacts.name", {
          smart_count: 2,
          _: "Kontakte",
        })}
      />
      <DataTable.NumberCol
        source="nb_deals"
        label={translate("resources.deals.name", {
          smart_count: 2,
          _: "Vorgänge",
        })}
      />
    </DataTable>
  );
};
