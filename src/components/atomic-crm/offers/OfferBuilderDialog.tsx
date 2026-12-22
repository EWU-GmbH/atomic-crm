import { FileText, Plus, Printer, Trash2 } from "lucide-react";
import { useCreate, useGetList, useNotify } from "ra-core";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  OFFER_TEMPLATE_CHOICES,
  RECHNUNGSTRAEGER_CHOICES,
  type OfferTemplateType,
  type Rechnungstraeger,
} from "../ewu/ewuOptions";
import type {
  Deal,
  Offer,
  OfferConceptSections,
  OfferLineItem,
} from "../types";
import {
  calculateOfferTotals,
  formatEur,
  renderOfferPrintHtml,
} from "./offerUtils";

export const OfferBuilderDialog = ({
  deal,
  companyName,
}: {
  deal: Deal;
  companyName?: string;
}) => {
  const [open, setOpen] = useState(false);
  const [templateType, setTemplateType] =
    useState<OfferTemplateType>("positionsangebot");
  const [rechnungstraeger, setRechnungstraeger] = useState<Rechnungstraeger>(
    deal.rechnungstraeger ?? "ewu_dr_wallberg_partner_gmbh",
  );
  const [title, setTitle] = useState(deal.name);
  const [validUntil, setValidUntil] = useState("");
  const [vatRate, setVatRate] = useState(19);
  const [lineItems, setLineItems] = useState<OfferLineItem[]>([
    {
      description: deal.name,
      unit: "Tag",
      quantity: 1,
      unit_price: deal.amount ?? 0,
    },
  ]);
  const [conceptSections, setConceptSections] = useState<OfferConceptSections>({
    anschreiben: "",
    ziele: "",
    module: "",
    methodik: "",
    tagesablauf: "",
    kurzprofil: "",
  });

  const notify = useNotify();
  const [create, { isPending }] = useCreate();
  const { data: existingOffers, refetch } = useGetList<Offer>(
    "offers",
    {
      filter: { deal_id: deal.id },
      sort: { field: "version", order: "DESC" },
      pagination: { page: 1, perPage: 20 },
    },
    { enabled: open },
  );

  const nextVersion = useMemo(() => {
    const maxVersion = (existingOffers ?? []).reduce(
      (max, o) => Math.max(max, o.version ?? 0),
      0,
    );
    return maxVersion + 1;
  }, [existingOffers]);

  const offerNumber = `ANG-${new Date().getFullYear()}-${String(deal.id).padStart(4, "0")}`;
  const totals = calculateOfferTotals(lineItems, vatRate);

  const handleSave = async () => {
    try {
      await create(
        "offers",
        {
          data: {
            deal_id: deal.id,
            offer_number: offerNumber,
            version: nextVersion,
            template_type: templateType,
            rechnungstraeger,
            status: "entwurf",
            title,
            valid_until: validUntil || null,
            line_items: lineItems,
            concept_sections:
              templateType === "konzeptangebot" ? conceptSections : {},
            net_total: totals.netTotal,
            vat_rate: vatRate,
            gross_total: totals.grossTotal,
          },
        },
        { returnPromise: true },
      );
      notify(`Angebot ${offerNumber} (v${nextVersion}) gespeichert`, {
        type: "success",
      });
      refetch();
    } catch {
      notify("Angebot konnte nicht gespeichert werden", { type: "error" });
    }
  };

  const handlePrintPdf = () => {
    const html = renderOfferPrintHtml({
      offerNumber,
      version: nextVersion,
      templateType,
      rechnungstraeger,
      title,
      customerName: companyName || "Auftraggeber",
      validUntil,
      lineItems,
      conceptSections,
      vatRate,
    });
    const printWindow = window.open("", "_blank", "noopener,noreferrer");
    if (!printWindow) {
      notify("Pop-up für Druckansicht wurde blockiert", { type: "warning" });
      return;
    }
    printWindow.document.open();
    printWindow.document.write(html);
    printWindow.document.close();
    printWindow.focus();
    printWindow.print();
  };

  return (
    <>
      <Button
        size="sm"
        variant="outline"
        onClick={() => setOpen(true)}
        className="flex items-center gap-2 h-9"
      >
        <FileText className="w-4 h-4" />
        Angebot
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="lg:max-w-3xl max-h-9/10 overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              Angebot erstellen ({offerNumber} · Version {nextVersion})
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-1">
                <Label htmlFor="offer-template">Vorlagentyp</Label>
                <select
                  id="offer-template"
                  className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm"
                  value={templateType}
                  onChange={(e) =>
                    setTemplateType(e.target.value as OfferTemplateType)
                  }
                >
                  {OFFER_TEMPLATE_CHOICES.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="offer-entity">Rechnungsträger</Label>
                <select
                  id="offer-entity"
                  className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm"
                  value={rechnungstraeger}
                  onChange={(e) =>
                    setRechnungstraeger(e.target.value as Rechnungstraeger)
                  }
                >
                  {RECHNUNGSTRAEGER_CHOICES.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="offer-title">Angebotstitel</Label>
                <Input
                  id="offer-title"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <Label htmlFor="offer-valid">Gültig bis</Label>
                  <Input
                    id="offer-valid"
                    type="date"
                    value={validUntil}
                    onChange={(e) => setValidUntil(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="offer-vat">USt. (%)</Label>
                  <Input
                    id="offer-vat"
                    type="number"
                    min={0}
                    max={30}
                    value={vatRate}
                    onChange={(e) => setVatRate(Number(e.target.value))}
                  />
                </div>
              </div>
            </div>

            {templateType === "konzeptangebot" ? (
              <div className="space-y-3 border rounded-md p-3">
                <p className="text-sm font-medium">
                  Konzept-Bausteine (nach EWU-Vorlagen)
                </p>
                {(
                  [
                    ["anschreiben", "Anschreiben"],
                    ["ziele", "Ziele & Zielgruppe"],
                    ["module", "Module & Inhalte"],
                    ["methodik", "Methodik"],
                    ["tagesablauf", "Zeitplan / Tagesablauf"],
                    ["kurzprofil", "Berater-Kurzprofil"],
                  ] as const
                ).map(([key, label]) => (
                  <div key={key} className="space-y-1">
                    <Label htmlFor={`concept-${key}`}>{label}</Label>
                    <Textarea
                      id={`concept-${key}`}
                      rows={2}
                      value={conceptSections[key] ?? ""}
                      onChange={(e) =>
                        setConceptSections((prev) => ({
                          ...prev,
                          [key]: e.target.value,
                        }))
                      }
                    />
                  </div>
                ))}
              </div>
            ) : null}

            <div className="space-y-2 border rounded-md p-3">
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium">Positionen</span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    setLineItems((prev) => [
                      ...prev,
                      {
                        description: "",
                        unit: "UE",
                        quantity: 1,
                        unit_price: 0,
                      },
                    ])
                  }
                >
                  <Plus className="w-4 h-4 mr-1" />
                  Position
                </Button>
              </div>
              {lineItems.map((item, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                  <Input
                    className="col-span-5"
                    placeholder="Leistungsbeschreibung"
                    value={item.description}
                    onChange={(e) =>
                      setLineItems((prev) =>
                        prev.map((row, i) =>
                          i === idx
                            ? { ...row, description: e.target.value }
                            : row,
                        ),
                      )
                    }
                  />
                  <select
                    className="col-span-2 h-9 rounded-md border border-input bg-background px-2 text-sm"
                    value={item.unit}
                    onChange={(e) =>
                      setLineItems((prev) =>
                        prev.map((row, i) =>
                          i === idx
                            ? {
                                ...row,
                                unit: e.target.value as OfferLineItem["unit"],
                              }
                            : row,
                        ),
                      )
                    }
                  >
                    <option value="UE">UE</option>
                    <option value="Tag">Tag</option>
                    <option value="Std">Std</option>
                    <option value="Pauschale">Pauschale</option>
                  </select>
                  <Input
                    className="col-span-2"
                    type="number"
                    min={0}
                    step="0.5"
                    value={item.quantity}
                    onChange={(e) =>
                      setLineItems((prev) =>
                        prev.map((row, i) =>
                          i === idx
                            ? { ...row, quantity: Number(e.target.value) }
                            : row,
                        ),
                      )
                    }
                  />
                  <Input
                    className="col-span-2"
                    type="number"
                    min={0}
                    step="10"
                    value={item.unit_price}
                    onChange={(e) =>
                      setLineItems((prev) =>
                        prev.map((row, i) =>
                          i === idx
                            ? { ...row, unit_price: Number(e.target.value) }
                            : row,
                        ),
                      )
                    }
                  />
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    className="col-span-1"
                    disabled={lineItems.length === 1}
                    onClick={() =>
                      setLineItems((prev) => prev.filter((_, i) => i !== idx))
                    }
                  >
                    <Trash2 className="w-4 h-4" />
                  </Button>
                </div>
              ))}
              <div className="pt-2 text-right text-sm space-y-0.5">
                <div>Netto: {formatEur(totals.netTotal)}</div>
                <div>
                  USt. ({vatRate}%): {formatEur(totals.vatAmount)}
                </div>
                <div className="font-semibold">
                  Brutto: {formatEur(totals.grossTotal)}
                </div>
              </div>
            </div>

            {existingOffers?.length ? (
              <div className="text-xs text-muted-foreground space-y-1">
                <span className="font-medium">Gespeicherte Versionen:</span>
                {existingOffers.map((o) => (
                  <div key={o.id}>
                    {o.offer_number} v{o.version} ({o.template_type},{" "}
                    {formatEur(Number(o.gross_total) || 0)})
                  </div>
                ))}
              </div>
            ) : null}

            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={handlePrintPdf}>
                <Printer className="w-4 h-4 mr-2" />
                Drucken / PDF
              </Button>
              <Button
                type="button"
                disabled={isPending || !title.trim()}
                onClick={handleSave}
              >
                Version {nextVersion} speichern
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
};
