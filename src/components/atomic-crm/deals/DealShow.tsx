import { useMutation } from "@tanstack/react-query";
import { Archive, ArchiveRestore, Send } from "lucide-react";
import {
  InfiniteListBase,
  ShowBase,
  useDataProvider,
  useGetOne,
  useNotify,
  useRecordContext,
  useRedirect,
  useRefresh,
  useTranslate,
  useUpdate,
} from "ra-core";
import { DeleteButton } from "@/components/admin/delete-button";
import { EditButton } from "@/components/admin/edit-button";
import { ReferenceArrayField } from "@/components/admin/reference-array-field";
import { ReferenceField } from "@/components/admin/reference-field";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Separator } from "@/components/ui/separator";

import { CompanyAvatar } from "../companies/CompanyAvatar";
import {
  CDS_SYNC_STATUS_LABELS,
  CONSULTANT_FEE_MODE_CHOICES,
  CUSTOMER_VAT_TREATMENT_CHOICES,
  DURCHFUEHRUNGSFORM_CHOICES,
  findChoiceLabel,
  formatConsultantLabel,
  GESCHAEFTSTYP_CHOICES,
  LEAD_QUELLE_CHOICES,
  RECHNUNGSTRAEGER_CHOICES,
} from "../ewu/ewuOptions";
import { NoteCreate } from "../notes/NoteCreate";
import { NotesIterator } from "../notes/NotesIterator";
import { OfferBuilderDialog } from "../offers/OfferBuilderDialog";
import type { CrmDataProvider } from "../providers/types";
import { useConfigurationContext } from "../root/ConfigurationContext";
import type { Company, Deal } from "../types";
import { ContactList } from "./ContactList";
import {
  findDealLabel,
  formatDealCategories,
  formatISODateString,
  isPastISODateString,
} from "./dealUtils";

export const DealShow = ({ open, id }: { open: boolean; id?: string }) => {
  const redirect = useRedirect();
  const handleClose = () => {
    redirect("list", "deals");
  };

  return (
    <Dialog open={open} onOpenChange={(open) => !open && handleClose()}>
      <DialogContent className="lg:max-w-4xl p-4 overflow-y-auto max-h-9/10 top-1/20 translate-y-0">
        {id ? (
          <ShowBase id={id}>
            <DealShowContent />
          </ShowBase>
        ) : null}
      </DialogContent>
    </Dialog>
  );
};

const DealShowContent = () => {
  const translate = useTranslate();
  const { dealStages, dealCategories, currency } = useConfigurationContext();
  const record = useRecordContext<Deal>();
  const { data: company } = useGetOne<Company>(
    "companies",
    { id: record?.company_id ?? "" },
    { enabled: record?.company_id != null },
  );

  if (!record) return null;
  const closingDate = record.expected_closing_date;
  const syncStatus = record.cds_sync_status ?? "pending";

  return (
    <>
      <div className="space-y-2">
        {record.archived_at ? <ArchivedTitle /> : null}
        <div className="flex-1">
          <div className="flex justify-between items-start mb-6 gap-4">
            <div className="flex items-center gap-4">
              <ReferenceField
                source="company_id"
                reference="companies"
                link="show"
              >
                <CompanyAvatar />
              </ReferenceField>
              <h2 className="text-xl font-semibold">{record.name}</h2>
            </div>
            <div
              className={`flex flex-wrap gap-2 ${record.archived_at ? "" : "pr-12"}`}
            >
              {record.archived_at ? (
                <>
                  <UnarchiveButton record={record} />
                  <DeleteButton />
                </>
              ) : (
                <>
                  <OfferBuilderDialog
                    deal={record}
                    companyName={company?.name}
                  />
                  {record.stage === "won" ? (
                    <CdsHandoffButton record={record} />
                  ) : null}
                  <ArchiveButton record={record} />
                  <EditButton />
                </>
              )}
            </div>
          </div>

          <div className="flex flex-wrap gap-8 m-4">
            <div className="flex flex-col mr-6">
              <span className="text-xs text-muted-foreground tracking-wide">
                {translate("resources.deals.fields.expected_closing_date")}
              </span>
              <div className="flex items-center gap-2">
                <span className="text-sm">
                  {closingDate == null
                    ? translate("resources.deals.no_closing_date")
                    : (formatISODateString(closingDate) ??
                      translate("resources.deals.invalid_date"))}
                </span>
                {isPastISODateString(closingDate) ? (
                  <Badge variant="destructive">
                    {translate("crm.common.past")}
                  </Badge>
                ) : null}
              </div>
            </div>

            {record.amount != null && (
              <div className="flex flex-col mr-6">
                <span className="text-xs text-muted-foreground tracking-wide">
                  {translate("resources.deals.fields.amount")}
                </span>
                <span className="text-sm">
                  {record.amount.toLocaleString("de-DE", {
                    style: "currency",
                    currency,
                  })}
                </span>
              </div>
            )}

            {!!record.categories?.length && (
              <div className="flex flex-col mr-6">
                <span className="text-xs text-muted-foreground tracking-wide">
                  {translate("resources.deals.fields.categories")}
                </span>
                <span className="text-sm">
                  {formatDealCategories(dealCategories, record.categories)}
                </span>
              </div>
            )}

            <div className="flex flex-col mr-6">
              <span className="text-xs text-muted-foreground tracking-wide">
                {translate("resources.deals.fields.stage")}
              </span>
              <span className="text-sm">
                {findDealLabel(dealStages, record.stage)}
              </span>
            </div>
          </div>

          <div className="m-4 p-3 rounded-md border bg-muted/30">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                EWU-Auftragsdaten & CDS-Übergabe
              </span>
              <Badge
                variant={
                  syncStatus === "synced"
                    ? "default"
                    : syncStatus === "error"
                      ? "destructive"
                      : "secondary"
                }
              >
                {CDS_SYNC_STATUS_LABELS[syncStatus]}
              </Badge>
            </div>
            <div className="grid grid-cols-2 md:grid-cols-5 gap-3 text-xs">
              <div>
                <span className="text-muted-foreground block">
                  Geschäftstyp
                </span>
                <span className="font-medium">
                  {findChoiceLabel(GESCHAEFTSTYP_CHOICES, record.geschaeftstyp)}
                </span>
              </div>
              <div>
                <span className="text-muted-foreground block">
                  Durchführung
                </span>
                <span className="font-medium">
                  {findChoiceLabel(
                    DURCHFUEHRUNGSFORM_CHOICES,
                    record.durchfuehrungsform,
                  )}
                </span>
              </div>
              <div>
                <span className="text-muted-foreground block">Lead-Quelle</span>
                <span className="font-medium">
                  {findChoiceLabel(LEAD_QUELLE_CHOICES, record.lead_quelle)}
                </span>
              </div>
              <div>
                <span className="text-muted-foreground block">
                  Rechnungsträger
                </span>
                <span className="font-medium">
                  {findChoiceLabel(
                    RECHNUNGSTRAEGER_CHOICES,
                    record.rechnungstraeger,
                  )}
                </span>
              </div>
              <div>
                <span className="text-muted-foreground block">
                  Dozent / Berater
                </span>
                {record.consultant_id ? (
                  <ReferenceField
                    source="consultant_id"
                    reference="cds_consultants"
                    link={false}
                  >
                    <ConsultantLabelText />
                  </ReferenceField>
                ) : (
                  <span className="font-medium">Nicht zugewiesen</span>
                )}
              </div>
              <div>
                <span className="text-muted-foreground block">
                  Leistungszeitraum
                </span>
                <span className="font-medium">
                  {record.service_from && record.service_to
                    ? `${record.service_from} bis ${record.service_to}`
                    : "Offen"}
                </span>
              </div>
              <div>
                <span className="text-muted-foreground block">
                  Honorarmodell
                </span>
                <span className="font-medium">
                  {findChoiceLabel(
                    CONSULTANT_FEE_MODE_CHOICES,
                    record.consultant_fee_mode ?? "fixed_unit_rate",
                  )}
                </span>
              </div>
              <div>
                <span className="text-muted-foreground block">Kunden-USt</span>
                <span className="font-medium">
                  {findChoiceLabel(
                    CUSTOMER_VAT_TREATMENT_CHOICES,
                    record.customer_vat_treatment ?? "taxable_19",
                  )}
                </span>
              </div>
            </div>
            {record.cds_sync_error ? (
              <p className="text-xs text-destructive mt-2">
                CDS-Fehler: {record.cds_sync_error}
              </p>
            ) : null}
          </div>

          {!!record.contact_ids?.length && (
            <div className="m-4">
              <div className="flex flex-col min-h-12 mr-10">
                <span className="text-xs text-muted-foreground tracking-wide">
                  {translate("resources.deals.fields.contact_ids")}
                </span>
                <ReferenceArrayField
                  source="contact_ids"
                  reference="contacts_summary"
                >
                  <ContactList />
                </ReferenceArrayField>
              </div>
            </div>
          )}

          {record.description && (
            <div className="m-4 whitespace-pre-line">
              <span className="text-xs text-muted-foreground tracking-wide">
                {translate("resources.deals.fields.description")}
              </span>
              <p className="text-sm leading-6">{record.description}</p>
            </div>
          )}

          <div className="m-4">
            <Separator className="mb-4" />
            <InfiniteListBase
              resource="deal_notes"
              filter={{ deal_id: record.id }}
              sort={{ field: "date", order: "DESC" }}
              perPage={25}
              disableSyncWithLocation
              storeKey={false}
              empty={<NoteCreate reference={"deals"} />}
            >
              <NotesIterator reference="deals" />
            </InfiniteListBase>
          </div>
        </div>
      </div>
    </>
  );
};

const CdsHandoffButton = ({ record }: { record: Deal }) => {
  const dataProvider = useDataProvider<CrmDataProvider>();
  const notify = useNotify();
  const refresh = useRefresh();

  const { mutate, isPending } = useMutation({
    mutationFn: () => dataProvider.cdsHandoff(record.id, false),
    onSuccess: (res: any) => {
      if (res?.status === "already_synced") {
        notify("Auftrag wurde bereits an das CDS übergeben", { type: "info" });
      } else if (res?.status === "ready") {
        notify(
          "Pflichtfelder geprüft: Bereit für CDS (Webhook noch nicht aktiv)",
          {
            type: "info",
          },
        );
      } else {
        notify("Auftrag erfolgreich an das CDS übergeben", { type: "success" });
      }
      refresh();
    },
    onError: (err: Error) => {
      notify(err.message || "CDS-Übergabe fehlgeschlagen", { type: "error" });
    },
  });

  return (
    <Button
      onClick={() => mutate()}
      disabled={isPending || record.cds_sync_status === "synced"}
      size="sm"
      variant="default"
      className="flex items-center gap-2 h-9"
    >
      <Send className="w-4 h-4" />
      {record.cds_sync_status === "synced" ? "Im CDS" : "An CDS"}
    </Button>
  );
};

const ArchivedTitle = () => {
  const translate = useTranslate();
  return (
    <div className="bg-orange-500 px-6 py-4">
      <h3 className="text-lg font-bold text-white">
        {translate("resources.deals.archived.title")}
      </h3>
    </div>
  );
};

const ArchiveButton = ({ record }: { record: Deal }) => {
  const translate = useTranslate();
  const [update] = useUpdate();
  const redirect = useRedirect();
  const notify = useNotify();
  const refresh = useRefresh();
  const handleClick = () => {
    update(
      "deals",
      {
        id: record.id,
        data: { archived_at: new Date().toISOString() },
        previousData: record,
      },
      {
        onSuccess: () => {
          redirect("list", "deals");
          notify("resources.deals.archived.success", {
            type: "info",
            undoable: false,
          });
          refresh();
        },
        onError: () => {
          notify("resources.deals.archived.error", {
            type: "error",
          });
        },
      },
    );
  };

  return (
    <Button
      onClick={handleClick}
      size="sm"
      variant="outline"
      className="flex items-center gap-2 h-9"
    >
      <Archive className="w-4 h-4" />
      {translate("resources.deals.archived.action")}
    </Button>
  );
};

const UnarchiveButton = ({ record }: { record: Deal }) => {
  const translate = useTranslate();
  const dataProvider = useDataProvider();
  const redirect = useRedirect();
  const notify = useNotify();
  const refresh = useRefresh();

  const { mutate } = useMutation({
    mutationFn: () => dataProvider.unarchiveDeal(record),
    onSuccess: () => {
      redirect("list", "deals");
      notify("resources.deals.unarchived.success", {
        type: "info",
        undoable: false,
      });
      refresh();
    },
    onError: () => {
      notify("resources.deals.unarchived.error", {
        type: "error",
      });
    },
  });

  return (
    <Button
      onClick={() => mutate()}
      size="sm"
      variant="outline"
      className="flex items-center gap-2 h-9"
    >
      <ArchiveRestore className="w-4 h-4" />
      {translate("resources.deals.unarchived.action")}
    </Button>
  );
};

const ConsultantLabelText = () => {
  const consultant = useRecordContext<any>();
  if (!consultant) return <span className="font-medium">Nicht zugewiesen</span>;
  return (
    <span className="font-medium">{formatConsultantLabel(consultant)}</span>
  );
};
