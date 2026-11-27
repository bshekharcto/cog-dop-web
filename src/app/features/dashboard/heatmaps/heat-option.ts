import { ChartOption } from '../../../ui';
import { DOP_HEAT_RAMP, dopHeatStep } from '../../../data/dop-palette';

export interface HeatCell {
  x: number;
  y: number;
  /** The number printed in the cell. */
  value: number;
  /** The value that decides the colour. Defaults to `value`. */
  shade?: number;
  /** Fixed colour (for a total column); skips the ramp. */
  fixed?: { bg: string; fg: string };
  /** Tooltip body (HTML-safe text lines). */
  tip: string[];
}

export interface HeatSpec {
  xs: string[];
  ys: string[];
  cells: HeatCell[];
  /** Colour scale top; 0 = lightest. */
  max: number;
  /** Text printed for a value (e.g. "40" or "–"). */
  fmt?: (c: HeatCell) => string;
  xLabelWidth?: number;
  yLabelWidth?: number;
  fontSize?: number;
  dark?: boolean;
}

export const HEAT_ROW_PX = 34;

export function heatHeight(rows: number): string {
  return `${Math.max(168, rows * HEAT_ROW_PX + 76)}px`;
}

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** An ECharts heat-map in the India Post ramp (gold to maroon, more is worse) with the number in every cell. */
export function heatOption(spec: HeatSpec): ChartOption {
  const dark = spec.dark ?? false;
  const emptyBg = dark ? '#1C212B' : '#F7F8FA';
  const emptyFg = dark ? '#64748B' : '#9CA3AF';
  const border = dark ? '#12161F' : '#FFFFFF';
  const axisX = dark ? '#CBD5E1' : '#3D4452';
  const axisY = dark ? '#F1F5F9' : '#1C1F26';
  const tipBg = dark ? 'rgba(20, 24, 33, 0.98)' : 'rgba(255, 255, 255, 0.98)';
  const tipBorder = dark ? '#2E3646' : '#E1E4EA';
  const tipFg = dark ? '#F1F5F9' : '#1C1F26';
  const emphasisBorder = dark ? '#F87171' : '#A91D22';

  const fmt = spec.fmt ?? ((c: HeatCell) => String(c.value));
  const data = spec.cells.map(c => {
    const step = c.fixed ?? dopHeatStep(c.shade ?? c.value, 0, spec.max);
    const empty = !c.fixed && c.value === 0;
    return {
      value: [c.x, c.y, c.value],
      itemStyle: { color: empty ? emptyBg : step.bg, borderColor: border, borderWidth: 2, borderRadius: 6 },
      label: {
        show: true,
        formatter: empty ? '·' : fmt(c),
        color: empty ? emptyFg : step.fg,
        fontSize: spec.fontSize ?? 12,
        fontWeight: empty ? 500 : 600,
        fontFamily: '"IBM Plex Sans", system-ui, sans-serif',
      },
      emphasis: { itemStyle: { borderColor: emphasisBorder, borderWidth: 2, shadowBlur: 8, shadowColor: 'rgba(169, 29, 34, 0.3)' } },
    };
  });
  return {
    legend: { show: false },
    grid: { left: 8, right: 8, top: 54, bottom: 4, containLabel: true },
    tooltip: {
      position: 'top',
      backgroundColor: tipBg,
      borderColor: tipBorder,
      borderWidth: 1,
      textStyle: { color: tipFg, fontSize: 13, fontFamily: '"IBM Plex Sans", sans-serif' },
      extraCssText: dark
        ? 'box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45); border-radius: 8px;'
        : 'box-shadow: 0 4px 16px rgba(28, 31, 38, 0.08); border-radius: 8px;',
      formatter: (p: { dataIndex: number }) => {
        const c = spec.cells[p.dataIndex];
        if (!c) return '';
        const [head, ...rest] = c.tip;
        return `<strong>${esc(head)}</strong>${rest.map(l => `<br/>${esc(l)}`).join('')}`;
      },
    },
    xAxis: {
      type: 'category',
      data: spec.xs,
      position: 'top',
      splitArea: { show: false },
      axisTick: { show: false },
      axisLine: { show: false },
      axisLabel: { color: axisX, interval: 0, width: spec.xLabelWidth ?? 70, overflow: 'break', fontSize: 12, lineHeight: 14 },
    },
    yAxis: {
      type: 'category',
      data: spec.ys,
      inverse: true,
      axisTick: { show: false },
      axisLine: { show: false },
      axisLabel: { color: axisY, width: spec.yLabelWidth ?? 220, overflow: 'truncate', fontSize: 12 },
    },
    // ECharts needs a visualMap for a heatmap; cells carry their own colours, so this one is hidden
    visualMap: { show: false, type: 'continuous', min: 0, max: 1, inRange: { color: ['#FFF6D6', '#6E1015'] } },
    series: [{ type: 'heatmap', data, progressive: 0 }],
  };
}

/** The seven steps of the scale, lightest first, for the legend. */
export const HEAT_LEGEND = DOP_HEAT_RAMP;
