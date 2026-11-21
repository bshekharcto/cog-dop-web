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
  fontSize?: number;
}

export const HEAT_ROW_PX = 32;

export function heatHeight(rows: number): string {
  return `${Math.max(160, rows * HEAT_ROW_PX + 76)}px`;
}

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** An ECharts heat-map in the India Post ramp (gold to maroon, more is worse) with the number in every cell. */
export function heatOption(spec: HeatSpec): ChartOption {
  const fmt = spec.fmt ?? ((c: HeatCell) => String(c.value));
  const data = spec.cells.map(c => {
    const step = c.fixed ?? dopHeatStep(c.shade ?? c.value, 0, spec.max);
    const empty = !c.fixed && c.value === 0;
    return {
      value: [c.x, c.y, c.value],
      itemStyle: { color: empty ? '#F7F8FA' : step.bg, borderColor: '#fff', borderWidth: 2, borderRadius: 4 },
      label: { show: true, formatter: fmt(c), color: empty ? '#8A93A3' : step.fg, fontSize: spec.fontSize ?? 12, fontWeight: c.fixed ? 600 : 500 },
      emphasis: { itemStyle: { borderColor: '#1C1F26', borderWidth: 2 } },
    };
  });
  return {
    legend: { show: false },
    grid: { left: 4, right: 8, top: 52, bottom: 4, containLabel: true },
    tooltip: {
      position: 'top',
      backgroundColor: '#fff',
      borderColor: '#E1E4EA',
      textStyle: { color: '#1C1F26' },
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
      axisLabel: { color: '#3D4452', interval: 0, width: spec.xLabelWidth ?? 70, overflow: 'break', fontSize: 12, lineHeight: 14 },
    },
    yAxis: {
      type: 'category',
      data: spec.ys,
      inverse: true,
      axisTick: { show: false },
      axisLine: { show: false },
      axisLabel: { color: '#1C1F26', width: 190, overflow: 'truncate', fontSize: 12 },
    },
    // ECharts needs a visualMap for a heatmap; cells carry their own colours, so this one is hidden
    visualMap: { show: false, type: 'continuous', min: 0, max: 1, inRange: { color: ['#FFF6D6', '#6E1015'] } },
    series: [{ type: 'heatmap', data, progressive: 0 }],
  };
}

/** The seven steps of the scale, lightest first, for the legend. */
export const HEAT_LEGEND = DOP_HEAT_RAMP;
