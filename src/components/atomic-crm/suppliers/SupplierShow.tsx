import { ShowBase, useRecordContext } from "ra-core";
import { DeleteButton } from "@/components/admin/delete-button";
import { EditButton } from "@/components/admin/edit-button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import {
  findChoiceLabel,
  SUPPLIER_CATEGORY_CHOICES,
  SUPPLIER_STATUS_CHOICES,
} from "../ewu/ewuOptions";
import type { Supplier } from "../types";

export const SupplierShow = () => (
  <ShowBase>
    <SupplierShowContent />
  </ShowBase>
);

const SupplierShowContent = () => {
  const record = useRecordContext<Supplier>();
  if (!record) return null;

  return (
    <Card className="mt-2 max-w-4xl">
      <CardContent className="pt-6 space-y-6">
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <h2 className="text-xl font-semibold">{record.name}</h2>
              <Badge variant="secondary">
                {findChoiceLabel(SUPPLIER_CATEGORY_CHOICES, record.category)}
              </Badge>
              <Badge
                variant={record.status === "aktiv" ? "default" : "outline"}
              >
                {findChoiceLabel(SUPPLIER_STATUS_CHOICES, record.status)}
              </Badge>
            </div>
            {record.contact_name ? (
              <p className="text-sm text-muted-foreground">
                Ansprechpartner: {record.contact_name}
              </p>
            ) : null}
          </div>
          <div className="flex gap-2">
            <EditButton />
            <DeleteButton />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
          <div>
            <span className="text-xs text-muted-foreground block">E-Mail</span>
            <span>{record.email || "—"}</span>
          </div>
          <div>
            <span className="text-xs text-muted-foreground block">Telefon</span>
            <span>{record.phone || "—"}</span>
          </div>
          <div>
            <span className="text-xs text-muted-foreground block">Website</span>
            <span>{record.website || "—"}</span>
          </div>
          <div>
            <span className="text-xs text-muted-foreground block">Adresse</span>
            <span>
              {[
                record.address,
                [record.zipcode, record.city].filter(Boolean).join(" "),
              ]
                .filter(Boolean)
                .join(", ") || "—"}
            </span>
          </div>
        </div>

        {record.terms ? (
          <div>
            <span className="text-xs text-muted-foreground block">
              Konditionen / Rahmenvertrag
            </span>
            <p className="text-sm whitespace-pre-line mt-1">{record.terms}</p>
          </div>
        ) : null}

        {record.notes ? (
          <div>
            <span className="text-xs text-muted-foreground block">Notizen</span>
            <p className="text-sm whitespace-pre-line mt-1">{record.notes}</p>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
};
