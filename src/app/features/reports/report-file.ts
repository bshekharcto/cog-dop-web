import { saveAs } from 'file-saver';
import { ReportDef, ReportResult } from '../../data/report-defs';
import { csvText, exportPdf } from '../../data/report-export';

/** What a file says about how the report was made: the period and every filter that was on. */
export interface FileContext {
  period: string;
  /** Filter lines such as "Circle: Odisha" or "Route: Bhubaneswar - Cuttack". */
  filters: string[];
}

function stamp(): string {
  return new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
}

function stem(def: ReportDef): string {
  return `dop-${def.id}-${stamp()}`;
}

function filtersLine(ctx: FileContext): string {
  return ctx.filters.length ? ctx.filters.join('; ') : 'No filters (all circles, routes, vehicles and zones)';
}

function quote(s: string): string {
  return `"${s.replace(/"/g, '""')}"`;
}

export function downloadCsv(def: ReportDef, res: ReportResult, ctx: FileContext): void {
  const head = [quote(def.title), quote('Period: ' + ctx.period), quote('Filters: ' + filtersLine(ctx)), ''].join('\r\n');
  saveAs(new Blob(['﻿' + head + '\r\n' + csvText(res)], { type: 'text/csv;charset=utf-8' }), `${stem(def)}.csv`);
}

function esc(s: string | number): string {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** Excel file (SpreadsheetML): opens in Excel and LibreOffice, no extra library needed. */
export function downloadExcel(def: ReportDef, res: ReportResult, ctx: FileContext): void {
  const cell = (v: string | number, bold = false): string => {
    const type = typeof v === 'number' ? 'Number' : 'String';
    return `<Cell${bold ? ' ss:StyleID="b"' : ''}><Data ss:Type="${type}">${esc(v)}</Data></Cell>`;
  };
  const row = (cells: (string | number)[], bold = false): string => `<Row>${cells.map(c => cell(c, bold)).join('')}</Row>`;
  const rows = [
    row([def.title], true),
    row(['Period: ' + ctx.period]),
    row(['Filters: ' + filtersLine(ctx)]),
    '<Row/>',
    row(
      res.columns.map(c => c.label),
      true
    ),
    ...res.rows.map(r => row(res.columns.map(c => r[c.key] ?? ''))),
  ].join('');
  const sheet = esc(def.title.slice(0, 31).replace(/[^A-Za-z0-9 ()-]/g, ' '));
  const xml =
    '<?xml version="1.0" encoding="UTF-8"?><?mso-application progid="Excel.Sheet"?>' +
    '<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">' +
    '<Styles><Style ss:ID="b"><Font ss:Bold="1"/></Style></Styles>' +
    `<Worksheet ss:Name="${sheet}"><Table>${rows}</Table></Worksheet></Workbook>`;
  saveAs(new Blob([xml], { type: 'application/vnd.ms-excel' }), `${stem(def)}.xls`);
}

export function downloadPdf(def: ReportDef, res: ReportResult, ctx: FileContext): void {
  exportPdf(def, res, ctx.period, filtersLine(ctx));
}
