import { afterNextRender, ChangeDetectionStrategy, Component, effect, ElementRef, inject, input, OnDestroy, output, viewChild } from '@angular/core';
import { I18nService } from '../core/i18n/i18n.service';
import { ThemeService } from '../core/theme.service';
import { BarChart, GaugeChart, HeatmapChart, LineChart, PieChart } from 'echarts/charts';
import { AriaComponent, DatasetComponent, GridComponent, LegendComponent, MarkAreaComponent, MarkLineComponent, TooltipComponent, VisualMapComponent } from 'echarts/components';
import * as echarts from 'echarts/core';
import { CanvasRenderer } from 'echarts/renderers';
import langEN from 'echarts/i18n/langEN-obj.js';
import { DOP_CHART_COLORS } from '../data/dop-palette';

echarts.use([BarChart, LineChart, PieChart, HeatmapChart, GaugeChart, GridComponent, TooltipComponent, LegendComponent, VisualMapComponent, DatasetComponent, MarkLineComponent, MarkAreaComponent, AriaComponent, CanvasRenderer]);

export type ChartOption = echarts.EChartsCoreOption;

/** The text a screen reader reads for a chart, in Hindi. The rest of the language pack stays as it is. */
echarts.registerLocale('HI', {
  ...langEN,
  series: {
    ...(langEN as { series: object }).series,
    typeNames: { pie: 'पाई चार्ट', bar: 'बार चार्ट', line: 'रेखा चार्ट', heatmap: 'हीट-मैप', gauge: 'गेज चार्ट', scatter: 'बिंदु चार्ट' },
  },
  aria: {
    general: { withTitle: 'यह चार्ट "{title}" के बारे में है', withoutTitle: 'यह एक चार्ट है' },
    series: {
      single: { prefix: '', withName: ', प्रकार {seriesType}, नाम {seriesName}।', withoutName: ', प्रकार {seriesType}।' },
      multiple: {
        prefix: '। इसमें {seriesCount} श्रृंखलाएँ हैं।',
        withName: ' {seriesId} श्रृंखला {seriesType} है, जो {seriesName} दिखाती है।',
        withoutName: ' {seriesId} श्रृंखला {seriesType} है।',
        separator: { middle: '', end: '' },
      },
    },
    data: {
      allData: 'डेटा इस प्रकार है: ',
      partialData: 'पहले {displayCnt} आइटम ये हैं: ',
      withName: '{name} का डेटा {value} है',
      withoutName: '{value}',
      separator: { middle: ', ', end: '। ' },
    },
  },
} as never);

/** Only these keys of a chart option hold text a person reads (names, titles, category labels). */
const TEXT_KEYS = new Set(['name', 'text', 'subtext', 'data']);

/** Base look shared by every chart: brand colours, quiet grid, Plex font. Merged under your option. */
const BASE: ChartOption = {
  color: [...DOP_CHART_COLORS],
  textStyle: { fontFamily: '"IBM Plex Sans", system-ui, sans-serif', color: '#3D4452' },
  grid: { left: 8, right: 16, top: 52, bottom: 8, containLabel: true },
  legend: { top: 0, icon: 'roundRect', itemWidth: 10, itemHeight: 10, textStyle: { color: '#3D4452' } },
  tooltip: { backgroundColor: '#fff', borderColor: '#E1E4EA', textStyle: { color: '#1C1F26' }, extraCssText: 'box-shadow:0 8px 24px rgba(28,31,38,.14);border-radius:8px' },
  aria: { enabled: true },
};

/** Light colours used in chart options and the night colour that replaces each of them. */
const NIGHT: Record<string, string> = {
  '#1C1F26': '#E8EBF0', '#3D4452': '#C5CBD6', '#5D6676': '#9AA3B2', '#667085': '#8E98A8', '#8A93A3': '#7C8696',
  '#E1E4EA': '#2B323D', '#EEF0F4': '#222831', '#EEF1F6': '#222831', '#F7F8FA': '#1D222A', '#FFFFFF': '#171B22', '#FFF': '#171B22',
  '#17744A': '#4CC38A', '#A35200': '#F0A24B', '#C4162A': '#FF6B78', '#1D57A8': '#6AA6F2', '#A91D22': '#E5484D', '#2F9E6B': '#4CC38A', '#7A6FBF': '#A99CF2',
};

/** Copies an option and swaps the light colours for night ones. Heat-map cells keep their own colours (their text is chosen per cell). */
function toNight(v: unknown, keep = false): unknown {
  if (typeof v === 'string') return NIGHT[v.toUpperCase()] ?? v;
  if (Array.isArray(v)) return v.map(x => toNight(x, keep));
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(o)) {
      out[k] = k === 'series' && Array.isArray(o[k])
        ? (o[k] as Record<string, unknown>[]).map(se => (se['type'] === 'heatmap' ? se : toNight(se, keep)))
        : toNight(o[k], keep);
    }
    return out;
  }
  return v;
}

/** Draws an ECharts option. Resizes with its box. Pass a full ECharts option; the base look is added. */
@Component({
  selector: 'ui-chart',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `<div #host class="w-full" [style.height]="height()"></div>`,
})
export class ChartComponent implements OnDestroy {
  readonly option = input.required<ChartOption>();
  readonly height = input('280px');
  readonly pointClick = output<{ name: string; seriesName?: string; value: unknown }>();

  private readonly host = viewChild.required<ElementRef<HTMLDivElement>>('host');
  private readonly theme = inject(ThemeService);
  private readonly i18n = inject(I18nService);
  private chart?: echarts.ECharts;
  private ro?: ResizeObserver;

  private lang = '';

  constructor() {
    afterNextRender(() => {
      this.ro = new ResizeObserver(() => this.chart?.resize());
      this.ro.observe(this.host().nativeElement);
      this.mount();
      this.apply();
    });
    effect(() => {
      this.option();
      this.theme.isDark();
      this.i18n.lang();
      this.i18n.ready();
      this.apply();
    });
  }

  /** (Re)creates the chart for the current language: its screen-reader texts come from the language pack. */
  private mount(): void {
    const el = this.host().nativeElement;
    this.chart?.dispose();
    this.lang = this.i18n.lang();
    this.chart = echarts.init(el, undefined, { renderer: 'canvas', locale: this.i18n.isHindi() ? 'HI' : 'EN' });
    this.chart.on('click', (p: unknown) => {
      const e = p as { name: string; seriesName?: string; value: unknown };
      this.pointClick.emit({ name: e.name, seriesName: e.seriesName, value: e.value });
    });
  }

  private apply(): void {
    if (!this.chart) return;
    if (this.lang !== this.i18n.lang()) this.mount();
    const merged = this.i18n.isHindi() ? (this.words({ ...BASE, ...this.option() }) as ChartOption) : { ...BASE, ...this.option() };
    this.chart.setOption((this.theme.isDark() ? toNight(merged) : merged) as ChartOption, { notMerge: true });
  }

  /** Chart texts (series, legend, axis names) in Hindi; numbers and names the dictionary does not know stay as they are. */
  private words(v: unknown, key = ''): unknown {
    if (typeof v === 'string') return TEXT_KEYS.has(key) ? this.i18n.translate(v) : v;
    if (Array.isArray(v)) return v.map(x => this.words(x, key));
    if (v && typeof v === 'object') {
      const o = v as Record<string, unknown>;
      const out: Record<string, unknown> = {};
      for (const k of Object.keys(o)) out[k] = this.words(o[k], k);
      return out;
    }
    return v;
  }

  ngOnDestroy(): void {
    this.ro?.disconnect();
    this.chart?.dispose();
  }
}
