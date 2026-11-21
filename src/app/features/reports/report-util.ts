import { ColDef } from 'ag-grid-community';
import { ChartOption } from '../../ui';
import { ReportChart, ReportColumn, dayText } from '../../data/report-defs';

export const DAY = 86_400_000;

export function startOfDay(t: number): number {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export function addDays(t: number, n: number): number {
  const d = new Date(t);
  d.setDate(d.getDate() + n);
  return d.getTime();
}

/** "10 Nov 2026" or "10 Nov to 16 Nov 2026". `to` is the end (exclusive) of the last day. */
export function periodText(from: number, to: number): string {
  const last = to - 1;
  return startOfDay(from) === startOfDay(last)
    ? `${dayText(from)} ${new Date(from).getFullYear()}`
    : `${dayText(from)} to ${dayText(last)} ${new Date(last).getFullYear()}`;
}

/** The `days` days ending today (today included). */
export function lastDays(days: number): { from: number; to: number } {
  const today = startOfDay(Date.now());
  return { from: addDays(today, -(days - 1)), to: addDays(today, 1) };
}

/** The last full day, week (Monday to Sunday) or month, for a schedule. */
export function lastPeriod(frequency: 'daily' | 'weekly' | 'monthly'): { from: number; to: number } {
  const today = startOfDay(Date.now());
  if (frequency === 'daily') return { from: addDays(today, -1), to: today };
  if (frequency === 'weekly') {
    const to = addDays(today, -((new Date(today).getDay() + 6) % 7));
    return { from: addDays(to, -7), to };
  }
  const n = new Date(today);
  return {
    from: new Date(n.getFullYear(), n.getMonth() - 1, 1).getTime(),
    to: new Date(n.getFullYear(), n.getMonth(), 1).getTime(),
  };
}

/** Sorts "63.5%" or "3,70,368" style text by its number, and other text as text. */
function numericAware(a: unknown, b: unknown): number {
  const na = Number(String(a).replace(/[^0-9.-]/g, ''));
  const nb = Number(String(b).replace(/[^0-9.-]/g, ''));
  if (!Number.isNaN(na) && !Number.isNaN(nb) && /\d/.test(String(a)) && /\d/.test(String(b))) return na - nb;
  return String(a).localeCompare(String(b));
}

export function gridColumns(cols: ReportColumn[]): ColDef[] {
  return cols.map(c => ({
    field: c.key,
    headerName: c.label,
    flex: 1,
    minWidth: 120,
    wrapHeaderText: true,
    autoHeaderHeight: true,
    type: c.align === 'right' ? 'rightAligned' : undefined,
    comparator: c.align === 'right' ? numericAware : undefined,
  }));
}

/** Turns the description of a report chart into an ECharts option. */
export function chartOption(c: ReportChart): ChartOption {
  const many = c.categories.length > 12;
  const colour = (s: { color?: string }): Record<string, string> => (s.color ? { color: s.color } : {});
  if (c.type === 'pie') {
    const s = c.series[0];
    return {
      tooltip: { trigger: 'item' },
      legend: { type: 'scroll', orient: 'vertical', right: 8, top: 'middle' },
      series: [
        {
          type: 'pie',
          radius: ['45%', '72%'],
          center: ['35%', '50%'],
          label: { formatter: '{b}: {c}' },
          data: c.categories.map((name, i) => ({ name, value: s?.data[i] ?? 0 })),
        },
      ],
    };
  }
  const horizontal = c.type === 'bar';
  const cat = { type: 'category', data: c.categories, axisLabel: { hideOverlap: true, interval: many ? 'auto' : 0 }, inverse: horizontal };
  const val = { type: 'value', name: c.yTitle, nameTextStyle: { align: horizontal ? 'center' : 'left' }, splitLine: { lineStyle: { color: '#EEF0F4' } } };
  return {
    tooltip: { trigger: 'axis', axisPointer: { type: c.type === 'line' ? 'line' : 'shadow' } },
    legend: c.series.length > 1 ? { top: 0 } : { show: false },
    grid: { left: 8, right: 24, top: c.series.length > 1 ? 44 : 36, bottom: 8, containLabel: true },
    xAxis: horizontal ? val : cat,
    yAxis: horizontal ? cat : val,
    series: c.series.map(s => ({
      name: s.name,
      type: c.type === 'line' ? 'line' : 'bar',
      data: s.data,
      stack: c.stacked ? 'total' : undefined,
      barMaxWidth: 36,
      showSymbol: c.categories.length < 40,
      itemStyle: colour(s),
      ...(c.type === 'line' ? { lineStyle: { width: 2, ...colour(s) } } : {}),
    })),
  };
}
