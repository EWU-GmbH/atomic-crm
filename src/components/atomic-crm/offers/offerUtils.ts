import {
  RECHNUNGSTRAEGER_DETAILS,
  type OfferTemplateType,
  type Rechnungstraeger,
} from "../ewu/ewuOptions";
import type { OfferConceptSections, OfferLineItem } from "../types";

export function calculateOfferTotals(
  lineItems: OfferLineItem[],
  vatRate: number,
): { netTotal: number; vatAmount: number; grossTotal: number } {
  const netTotal =
    Math.round(
      lineItems.reduce(
        (sum, item) =>
          sum + (Number(item.quantity) || 0) * (Number(item.unit_price) || 0),
        0,
      ) * 100,
    ) / 100;
  const vatAmount =
    Math.round(netTotal * ((Number(vatRate) || 0) / 100) * 100) / 100;
  const grossTotal = Math.round((netTotal + vatAmount) * 100) / 100;
  return { netTotal, vatAmount, grossTotal };
}

export function formatEur(value: number): string {
  return value.toLocaleString("de-DE", {
    style: "currency",
    currency: "EUR",
  });
}

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function renderOfferPrintHtml(params: {
  offerNumber: string;
  version: number;
  templateType: OfferTemplateType;
  rechnungstraeger: Rechnungstraeger;
  title: string;
  customerName: string;
  validUntil?: string;
  lineItems: OfferLineItem[];
  conceptSections: OfferConceptSections;
  vatRate: number;
}): string {
  const entity = RECHNUNGSTRAEGER_DETAILS[params.rechnungstraeger];
  const { netTotal, vatAmount, grossTotal } = calculateOfferTotals(
    params.lineItems,
    params.vatRate,
  );
  const today = new Date().toLocaleDateString("de-DE");

  const positionsHtml = params.lineItems
    .map(
      (item, idx) => `
      <tr>
        <td>${idx + 1}</td>
        <td>${escapeHtml(item.description)}</td>
        <td style="text-align:right">${item.quantity} ${escapeHtml(item.unit)}</td>
        <td style="text-align:right">${formatEur(item.unit_price)}</td>
        <td style="text-align:right">${formatEur(item.quantity * item.unit_price)}</td>
      </tr>`,
    )
    .join("");

  const conceptBlock =
    params.templateType === "konzeptangebot"
      ? `
      <section class="concept">
        ${params.conceptSections.anschreiben ? `<h2>Anschreiben</h2><p>${escapeHtml(params.conceptSections.anschreiben).replaceAll("\n", "<br/>")}</p>` : ""}
        ${params.conceptSections.ziele ? `<h2>Ziele & Zielgruppe</h2><p>${escapeHtml(params.conceptSections.ziele).replaceAll("\n", "<br/>")}</p>` : ""}
        ${params.conceptSections.module ? `<h2>Module & Inhalte</h2><p>${escapeHtml(params.conceptSections.module).replaceAll("\n", "<br/>")}</p>` : ""}
        ${params.conceptSections.methodik ? `<h2>Methodik</h2><p>${escapeHtml(params.conceptSections.methodik).replaceAll("\n", "<br/>")}</p>` : ""}
        ${params.conceptSections.tagesablauf ? `<h2>Zeitplan / Tagesablauf</h2><p>${escapeHtml(params.conceptSections.tagesablauf).replaceAll("\n", "<br/>")}</p>` : ""}
        ${params.conceptSections.kurzprofil ? `<h2>Berater-Kurzprofil</h2><p>${escapeHtml(params.conceptSections.kurzprofil).replaceAll("\n", "<br/>")}</p>` : ""}
      </section>`
      : "";

  return `<!doctype html>
<html lang="de">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(params.offerNumber)} - ${escapeHtml(params.title)}</title>
  <style>
    body { font-family: Arial, sans-serif; color: #111827; margin: 40px; line-height: 1.5; }
    .header { display: flex; justify-content: space-between; border-bottom: 2px solid #1e3a8a; padding-bottom: 12px; margin-bottom: 24px; }
    .brand { font-size: 20px; font-weight: 700; color: #1e3a8a; }
    .meta { text-align: right; font-size: 12px; color: #4b5563; }
    h1 { font-size: 22px; margin: 0 0 8px; }
    h2 { font-size: 15px; color: #1e3a8a; margin-top: 20px; margin-bottom: 6px; }
    table { width: 100%; border-collapse: collapse; margin-top: 16px; font-size: 13px; }
    th, td { border-bottom: 1px solid #e5e7eb; padding: 8px; text-align: left; }
    th { background: #f3f4f6; }
    .totals { margin-top: 16px; width: 320px; margin-left: auto; font-size: 13px; }
    .totals tr.gross td { font-weight: 700; font-size: 15px; border-top: 2px solid #111827; }
    .footer { margin-top: 48px; padding-top: 12px; border-top: 1px solid #d1d5db; font-size: 11px; color: #6b7280; text-align: center; }
    @media print { body { margin: 20px; } }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <div class="brand">${escapeHtml(entity.brand)}</div>
      <div style="font-size:12px;color:#4b5563">${escapeHtml(entity.name)}</div>
    </div>
    <div class="meta">
      <div><strong>Angebots-Nr.:</strong> ${escapeHtml(params.offerNumber)} (v${params.version})</div>
      <div><strong>Datum:</strong> ${today}</div>
      ${params.validUntil ? `<div><strong>Gültig bis:</strong> ${escapeHtml(params.validUntil)}</div>` : ""}
    </div>
  </div>
  <p style="font-size:13px;color:#374151"><strong>Auftraggeber:</strong> ${escapeHtml(params.customerName)}</p>
  <h1>${escapeHtml(params.title)}</h1>
  ${conceptBlock}
  <h2>Preisübersicht</h2>
  <table>
    <thead>
      <tr>
        <th style="width:40px">Pos.</th>
        <th>Leistung</th>
        <th style="text-align:right">Menge</th>
        <th style="text-align:right">Einzelpreis</th>
        <th style="text-align:right">Gesamt (netto)</th>
      </tr>
    </thead>
    <tbody>${positionsHtml}</tbody>
  </table>
  <table class="totals">
    <tr><td>Summe netto</td><td style="text-align:right">${formatEur(netTotal)}</td></tr>
    <tr><td>zzgl. ${params.vatRate}% USt.</td><td style="text-align:right">${formatEur(vatAmount)}</td></tr>
    <tr class="gross"><td>Gesamtbetrag brutto</td><td style="text-align:right">${formatEur(grossTotal)}</td></tr>
  </table>
  <div class="footer">${escapeHtml(entity.footer)}</div>
</body>
</html>`;
}
