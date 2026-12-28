import { useListContext, useTranslate } from "ra-core";
import { Link } from "react-router";
import { CreateButton } from "@/components/admin/create-button";
import { List } from "@/components/admin/list";
import { SearchInput } from "@/components/admin/search-input";
import { SelectInput } from "@/components/admin/select-input";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { TopToolbar } from "../layout/TopToolbar";
import { CONSULTANT_STATUS_CHOICES } from "../ewu/ewuOptions";
import type { CdsConsultant } from "../types";

const consultantFilters = [
  <SearchInput
    key="q"
    source="full_name@ilike"
    alwaysOn
    placeholder="Berater suchen..."
  />,
  <SelectInput
    key="status"
    source="status"
    choices={CONSULTANT_STATUS_CHOICES}
    alwaysOn
    helperText={false}
  />,
];

export const ConsultantList = () => (
  <List
    title={false}
    perPage={50}
    sort={{ field: "full_name", order: "ASC" }}
    filters={consultantFilters}
    actions={
      <TopToolbar>
        <CreateButton label="resources.cds_consultants.action.new" />
      </TopToolbar>
    }
  >
    <ConsultantListContent />
  </List>
);

const ConsultantListContent = () => {
  const { data, isPending } = useListContext<CdsConsultant>();
  const translate = useTranslate();

  if (isPending) return null;
  if (!data?.length) {
    return (
      <Card className="p-8 text-center text-muted-foreground">
        {translate("ra.navigation.no_results", { name: "Berater" })}
      </Card>
    );
  }

  return (
    <Card className="divide-y">
      {data.map((consultant) => (
        <Link
          key={consultant.id}
          to={`/cds_consultants/${consultant.id}/show`}
          className="flex flex-col md:flex-row md:items-center justify-between gap-2 p-4 hover:bg-muted/50 transition-colors no-underline text-foreground"
        >
          <div className="flex flex-col gap-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium">
                {consultant.full_name}
                {consultant.short_code ? ` (${consultant.short_code})` : ""}
              </span>
              {consultant.does_avgs ? (
                <Badge variant="default">AVGS</Badge>
              ) : null}
              {consultant.does_selbstzahler ? (
                <Badge variant="secondary">Selbstzahler</Badge>
              ) : null}
              {consultant.does_b2b ? (
                <Badge variant="secondary">B2B</Badge>
              ) : null}
              {consultant.status === "inaktiv" ? (
                <Badge variant="outline">Inaktiv</Badge>
              ) : null}
            </div>
            <div className="text-xs text-muted-foreground flex flex-wrap gap-3">
              {consultant.email ? <span>{consultant.email}</span> : null}
              <span>
                {consultant.cds_profile_id ? "CDS verknüpft" : "Kein CDS-Konto"}
              </span>
            </div>
          </div>
        </Link>
      ))}
    </Card>
  );
};
