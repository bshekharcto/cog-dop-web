import { ChartOption } from '../../../ui';
import { DashSeriesPoint } from '../../../data/dashboard.models';
import { DOP_CHART_COLORS, DOP_STATUS_COLORS } from '../../../data/dop-palette';

const AXIS = '#5D6676';
const GRID = '#EEF0F4';

/** A quiet area-line for a trend over the period. `max` fixes the top of the scale (100 for percentages). */
export function trendOption(points: DashSeriesPoint[], name: string, unit: string, color: string, max?: number, dark = false): ChartOption {
  const axis = dark ? '#9AA3B2' : AXIS;
  const grid = dark ? '#222831' : GRID;
  const axisLine = dark ? '#2B323D' : '#E1E4EA';
  const tipBg = dark ? 'rgba(20, 24, 33, 0.98)' : 'rgba(255, 255, 255, 0.98)';
  const tipBorder = dark ? '#2E3646' : '#E1E4EA';
  const tipFg = dark ? '#F1F5F9' : '#1C1F26';

  return {
    legend: { show: false },
    grid: { left: 8, right: 26, top: 16, bottom: 8, containLabel: true },
    tooltip: {
      trigger: 'axis',
      backgroundColor: tipBg,
      borderColor: tipBorder,
      borderWidth: 1,
      textStyle: { color: tipFg, fontSize: 13, fontFamily: '"IBM Plex Sans", sans-serif' },
      extraCssText: dark
        ? 'box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45); border-radius: 8px;'
        : 'box-shadow: 0 4px 16px rgba(28, 31, 38, 0.08); border-radius: 8px;',
      valueFormatter: (v: unknown) => `${v}${unit}`,
    },
    xAxis: {
      type: 'category',
      data: points.map(p => p.label),
      boundaryGap: false,
      axisTick: { show: false },
      axisLine: { lineStyle: { color: axisLine } },
      axisLabel: { color: axis, hideOverlap: true, fontSize: 11 },
    },
    yAxis: {
      type: 'value',
      min: 0,
      max,
      splitNumber: 4,
      splitLine: { lineStyle: { color: grid, type: 'dashed' } },
      axisLabel: { color: axis, fontSize: 11, formatter: `{value}${unit}` },
    },
    series: [
      {
        name,
        type: 'line',
        data: points.map(p => p.value),
        smooth: 0.3,
        symbol: 'circle',
        symbolSize: 6,
        showSymbol: points.length <= 14,
        lineStyle: { width: 2.5, color },
        itemStyle: { color },
        areaStyle: {
          color: {
            type: 'linear',
            x: 0,
            y: 0,
            x2: 0,
            y2: 1,
            colorStops: [
              { offset: 0, color },
              { offset: 1, color: 'transparent' },
            ],
          },
          opacity: dark ? 0.22 : 0.16,
        },
      },
    ],
  };
}

const ALERT_COLORS = [DOP_CHART_COLORS[0], DOP_CHART_COLORS[3], DOP_CHART_COLORS[2], DOP_CHART_COLORS[4], DOP_CHART_COLORS[6], DOP_CHART_COLORS[7]];

/** Alerts by type as a ring; the legend names every slice with its count so colour is not alone. */
export function alertRingOption(points: DashSeriesPoint[], dark = false): ChartOption {
  return {
    color: ALERT_COLORS,
    tooltip: {
      trigger: 'item',
      backgroundColor: dark ? 'rgba(20, 24, 33, 0.98)' : 'rgba(255, 255, 255, 0.98)',
      borderColor: dark ? '#2E3646' : '#E1E4EA',
      borderWidth: 1,
      textStyle: { color: dark ? '#F1F5F9' : '#1C1F26', fontSize: 13, fontFamily: '"IBM Plex Sans", sans-serif' },
      extraCssText: dark
        ? 'box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45); border-radius: 8px;'
        : 'box-shadow: 0 4px 16px rgba(28, 31, 38, 0.08); border-radius: 8px;',
      formatter: '{b}: <b>{c}</b> ({d}%)',
    },
    legend: { show: false },
    series: [
      {
        name: 'Alerts',
        type: 'pie',
        radius: ['60%', '82%'],
        center: ['50%', '50%'],
        padAngle: 2,
        avoidLabelOverlap: true,
        label: { show: false },
        itemStyle: { borderRadius: 3 },
        data: points.map(p => ({ name: p.label, value: p.value })),
      },
    ],
  };
}

export function alertColor(i: number): string {
  return ALERT_COLORS[i % ALERT_COLORS.length];
}

export const TREND_COLORS = { onTime: DOP_STATUS_COLORS.good.solid, delay: DOP_CHART_COLORS[3] };
