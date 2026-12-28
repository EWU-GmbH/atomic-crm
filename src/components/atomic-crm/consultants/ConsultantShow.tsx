import { useRecordContext } from "ra-core";
import { EditButton } from "@/components/admin/edit-button";
import { Show } from "@/components/admin/show";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { CdsConsultant } from "../types";

export const ConsultantShow = () => (
  <Show title="Berater" actions={<EditButton />}>
    <ConsultantShowContent />
  </Show>
);

const ConsultantShowContent = () => {
  const record = useRecordContext<CdsConsultant>();
  if (!record) return null;

  return (
    <Card className="max-w-3xl">
      <CardHeader>
        <div className="flex flex-wrap items-center gap-2">
          <CardTitle>
            {record.full_name}
            {record.short_code ? ` (${record.short_code})` : ""}
          </CardTitle>
          {record.does_avgs ? <Badge variant="default">AVGS</Badge> : null}
          {record.does_selbstzahler ? (
            <Badge variant="secondary">Selbstzahler</Badge>
          ) : null}
          {record.does_b2b ? <Badge variant="secondary">B2B</Badge> : null}
          {record.status === "inaktiv" ? (
            <Badge variant="outline">Inaktiv</Badge>
          ) : null}
        </div>
      </CardHeader>
      <CardContent className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
        <div>
          <span className="text-muted-foreground block text-xs">E-Mail</span>
          <span>{record.email || "Nicht hinterlegt"}</span>
        </div>
        <div>
          <span className="text-muted-foreground block text-xs">
            CDS-Profil-UUID
          </span>
          <span className="font-mono text-xs">
            {record.cds_profile_id ||
              "Nicht verknüpft (reiner Selbstzahler-/B2B-Berater möglich)"}
          </span>
        </div>
        {record.notes ? (
          <div className="md:col-span-2">
            <span className="text-muted-foreground block text-xs">Notizen</span>
            <p className="whitespace-pre-line">{record.notes}</p>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
};
