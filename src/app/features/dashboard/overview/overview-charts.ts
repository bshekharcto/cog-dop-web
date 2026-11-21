import { ChartOption } from '../../../ui';
import { DashSeriesPoint } from '../../../data/dashboard.models';
import { DOP_CHART_COLORS, DOP_STATUS_COLORS } from '../../../data/dop-palette';

const AXIS = '#5D6676';
const GRID = '#EEF0F4';

/** A quiet area-line for a trend over the period. `max` fixes the top of the scale (100 for percentages). */
export function trendOption(points: DashSeriesPoint[], name: string, unit: string, color: string, max?: number): ChartOption {
  return {
    legend: { show: false },
    grid: { left: 4, right: 12, top: 12, bottom: 4, containLabel: true },
    tooltip: { trigger: 'axis', backgroundColor: '#fff', borderColor: '#E1E4EA', textStyle: { color: '#1C1F26' }, valueFormatter: (v: unknown) => `${v}${unit}` },
    xAxis: {
      type: 'category',
      data: points.map(p => p.label),
      boundaryGap: false,
      axisTick: { show: false },
      axisLine: { lineStyle: { color: '#E1E4EA' } },
      axisLabel: { color: AXIS, hideOverlap: true },
    },
    yAxis: {
      type: 'value',
      min: 0,
      max,
      splitNumber: 4,
      splitLine: { lineStyle: { color: GRID } },
      axisLabel: { color: AXIS, formatter: `{value}${unit}` },
    },
    series: [
      {
        name,
        type: 'line',
        data: points.map(p => p.value),
        smooth: 0.25,
        symbol: 'circle',
        symbolSize: 7,
        showSymbol: points.length <= 14,
        lineStyle: { width: 2.5, color },
        itemStyle: { color },
        areaStyle: { color, opacity: 0.09 },
      },
    ],
  };
}

const ALERT_COLORS = [DOP_CHART_COLORS[0], DOP_CHART_COLORS[3], DOP_CHART_COLORS[2], DOP_CHART_COLORS[4], DOP_CHART_COLORS[6], DOP_CHART_COLORS[7]];

/** Alerts by type as a ring; the legend names every slice with its count so colour is not alone. */
export function alertRingOption(points: DashSeriesPoint[]): ChartOption {
  return {
    color: ALERT_COLORS,
    tooltip: { trigger: 'item', backgroundColor: '#fff', borderColor: '#E1E4EA', textStyle: { color: '#1C1F26' }, formatter: '{b}: {c} ({d}%)' },
    legend: { show: false },
    series: [
      {
        name: 'Alerts',
        type: 'pie',
        radius: ['58%', '82%'],
        center: ['50%', '50%'],
        avoidLabelOverlap: true,
        label: { show: false },
        itemStyle: { borderColor: '#fff', borderWidth: 2 },
        data: points.map(p => ({ name: p.label, value: p.value })),
      },
    ],
  };
}

export function alertColor(i: number): string {
  return ALERT_COLORS[i % ALERT_COLORS.length];
}

export const TREND_COLORS = { onTime: DOP_STATUS_COLORS.good.solid, delay: DOP_CHART_COLORS[3] };
