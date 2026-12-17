/** Formula-safe CSV for the Configurator screens: a cell that starts with = + - @ gets an apostrophe in front. */
export function csvCell(v: unknown): string {
  let s = v === null || v === undefined ? '' : String(v);
  // also catches the prefix after leading whitespace/newlines, which spreadsheets still evaluate
  if (/^\s*[=+\-@]|^[\t\r]/.test(s)) s = "'" + s;
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

export function toCsv(head: string[], rows: unknown[][]): string {
  return [head, ...rows].map(r => r.map(csvCell).join(',')).join('\r\n');
}

export function downloadCsv(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob(['﻿' + text], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}
