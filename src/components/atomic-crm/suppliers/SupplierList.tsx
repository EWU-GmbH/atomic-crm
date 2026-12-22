import { useListContext, useTranslate } from "ra-core";
import { Link } from "react-router";
import { CreateButton } from "@/components/admin/create-button";
import { List } from "@/components/admin/list";
import { SearchInput } from "@/components/admin/search-input";
import { SelectInput } from "@/components/admin/select-input";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { TopToolbar } from "../layout/TopToolbar";
import {
  findChoiceLabel,
  SUPPLIER_CATEGORY_CHOICES,
  SUPPLIER_STATUS_CHOICES,
} from "../ewu/ewuOptions";
import type { Supplier } from "../types";

const supplierFilters = [
  <SearchInput
    key="q"
    source="name@ilike"
    alwaysOn
    placeholder="Lieferant suchen..."
  />,
  <SelectInput
    key="category"
    source="category"
    choices={SUPPLIER_CATEGORY_CHOICES}
    alwaysOn
    helperText={false}
  />,
  <SelectInput
    key="status"
    source="status"
    choices={SUPPLIER_STATUS_CHOICES}
    alwaysOn
    helperText={false}
  />,
];

export const SupplierList = () => (
  <List
    title={false}
    perPage={25}
    sort={{ field: "name", order: "ASC" }}
    filters={supplierFilters}
    actions={
      <TopToolbar>
        <CreateButton label="resources.suppliers.action.new" />
      </TopToolbar>
    }
  >
    <SupplierListContent />
  </List>
);

const SupplierListContent = () => {
  const { data, isPending } = useListContext<Supplier>();
  const translate = useTranslate();

  if (isPending) return null;
  if (!data?.length) {
    return (
      <Card className="p-8 text-center text-muted-foreground">
        {translate("ra.navigation.no_results", { name: "Lieferanten" })}
      </Card>
    );
  }

  return (
    <Card className="divide-y">
      {data.map((supplier) => (
        <Link
          key={supplier.id}
          to={`/suppliers/${supplier.id}/show`}
          className="flex flex-col md:flex-row md:items-center justify-between gap-2 p-4 hover:bg-muted/50 transition-colors no-underline text-foreground"
        >
          <div className="flex flex-col gap-1">
            <div className="flex items-center gap-2">
              <span className="font-medium">{supplier.name}</span>
              <Badge variant="secondary">
                {findChoiceLabel(SUPPLIER_CATEGORY_CHOICES, supplier.category)}
              </Badge>
              {supplier.status === "archiviert" ? (
                <Badge variant="outline">Archiviert</Badge>
              ) : null}
            </div>
            <div className="text-xs text-muted-foreground flex flex-wrap gap-3">
              {supplier.contact_name ? (
                <span>{supplier.contact_name}</span>
              ) : null}
              {supplier.email ? <span>{supplier.email}</span> : null}
              {supplier.phone ? <span>{supplier.phone}</span> : null}
              {supplier.city ? <span>{supplier.city}</span> : null}
            </div>
          </div>
          {supplier.terms ? (
            <span className="text-xs text-muted-foreground max-w-md truncate">
              {supplier.terms}
            </span>
          ) : null}
        </Link>
      ))}
    </Card>
  );
};
