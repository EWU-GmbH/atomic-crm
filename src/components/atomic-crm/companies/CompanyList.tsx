import {
  CanAccess,
  useGetIdentity,
  useListContext,
  useStore,
  useTranslate,
} from "ra-core";
import { CreateButton } from "@/components/admin/create-button";
import { ExportButton } from "@/components/admin/export-button";
import { List } from "@/components/admin/list";
import { ListPagination } from "@/components/admin/list-pagination";
import { SortButton } from "@/components/admin/sort-button";

import { DataImportButton } from "../dataImport/DataImportButton";
import { TopToolbar } from "../layout/TopToolbar";
import { ListViewToggle, type ListViewMode } from "../misc/ListViewToggle";
import { CompanyEmpty } from "./CompanyEmpty";
import { CompanyListFilter } from "./CompanyListFilter";
import { CompanyTableList } from "./CompanyTableList";
import { ImageList } from "./GridList";

export const CompanyList = () => {
  const { identity } = useGetIdentity();
  if (!identity) return null;
  return (
    <List
      title={false}
      perPage={25}
      sort={{ field: "name", order: "ASC" }}
      actions={<CompanyListActions />}
      pagination={<ListPagination rowsPerPageOptions={[10, 25, 50, 100]} />}
    >
      <CompanyListLayout />
    </List>
  );
};

const CompanyListLayout = () => {
  const { data, isPending, filterValues } = useListContext();
  const [viewMode] = useStore<ListViewMode>("companies.viewMode", "grid");
  const hasFilters = filterValues && Object.keys(filterValues).length > 0;

  if (isPending) return null;
  if (!data?.length && !hasFilters) return <CompanyEmpty />;

  return (
    <div className="w-full flex flex-row gap-8">
      <CompanyListFilter />
      <div className="flex flex-col flex-1 gap-4 min-w-0">
        {viewMode === "list" ? <CompanyTableList /> : <ImageList />}
      </div>
    </div>
  );
};

const CompanyListActions = () => {
  const translate = useTranslate();
  const [viewMode, setViewMode] = useStore<ListViewMode>(
    "companies.viewMode",
    "grid",
  );
  return (
    <TopToolbar>
      <ListViewToggle
        mode={viewMode}
        onChange={setViewMode}
        gridLabel="Kachelansicht"
        listLabel="Listenansicht"
      />
      <SortButton fields={["name", "created_at", "nb_contacts", "nb_deals"]} />
      <DataImportButton resource="companies" />
      <CanAccess resource="companies" action="export">
        <ExportButton />
      </CanAccess>
      <CreateButton
        label={translate("resources.companies.action.new", {
          _: "New Company",
        })}
      />
    </TopToolbar>
  );
};
