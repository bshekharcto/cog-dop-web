import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { ReportDef, ReportResult } from './report-defs';

/** Files made from a report: CSV (opens in Excel) and PDF. */

function stamp(): string {
  return new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
}

function fileName(def: ReportDef, ext: string): string {
  return `dop-${def.id}-${stamp()}.${ext}`;
}

function save(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

export function csvText(res: ReportResult): string {
  const cell = (v: string | number): string => {
    const s = String(v);
    // text that starts with = + - or @ would run as a formula in a spreadsheet
    const safe = /^[=+\-@]/.test(s) && Number.isNaN(Number(s)) ? `'${s}` : s;
    return `"${safe.replace(/"/g, '""')}"`;
  };
  const header = res.columns.map(c => cell(c.label)).join(',');
  const lines = res.rows.map(r => res.columns.map(c => cell(r[c.key] ?? '')).join(','));
  return [header, ...lines].join('\r\n');
}

export function exportCsv(def: ReportDef, res: ReportResult): void {
  save(new Blob(['﻿' + csvText(res)], { type: 'text/csv;charset=utf-8' }), fileName(def, 'csv'));
}

export function exportPdf(
  def: ReportDef,
  res: ReportResult,
  period: string,
  scope: string
): void {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
  const w = doc.internal.pageSize.getWidth();
  doc.setFontSize(16);
  doc.text(def.title, 40, 44);
  doc.setFontSize(10);
  doc.setTextColor(100);
  doc.text(`Department of Posts, GPS telematics  |  ${period}  |  ${scope}`, 40, 62);
  doc.text(`Made on ${new Date().toLocaleString('en-IN', { hour12: false })}`, w - 40, 62, {
    align: 'right',
  });
  doc.setTextColor(0);

  // KPI line
  let y = 86;
  const colW = (w - 80) / Math.max(1, res.kpis.length);
  res.kpis.forEach((k, i) => {
    doc.setFontSize(15);
    doc.text(k.value, 40 + i * colW, y);
    doc.setFontSize(8.5);
    doc.setTextColor(100);
    doc.text(k.label, 40 + i * colW, y + 13, { maxWidth: colW - 10 });
    doc.setTextColor(0);
  });
  y += 40;

  autoTable(doc, {
    startY: y,
    head: [res.columns.map(c => c.label)],
    body: res.rows.map(r => res.columns.map(c => String(r[c.key] ?? ''))),
    styles: { fontSize: 8.5, cellPadding: 4 },
    headStyles: { fillColor: [31, 96, 192] },
    columnStyles: Object.fromEntries(
      res.columns.map((c, i) => [i, { halign: c.align === 'right' ? 'right' : 'left' }])
    ),
    didDrawPage: () => {
      doc.setFontSize(8);
      doc.setTextColor(120);
      doc.text(`Page ${doc.getNumberOfPages()}`, w - 40, doc.internal.pageSize.getHeight() - 20, {
        align: 'right',
      });
      doc.setTextColor(0);
    },
  });
  if (res.note) {
    const last = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable;
    doc.setFontSize(9);
    doc.setTextColor(100);
    doc.text(res.note, 40, (last?.finalY ?? y) + 18);
  }
  doc.save(fileName(def, 'pdf'));
}
