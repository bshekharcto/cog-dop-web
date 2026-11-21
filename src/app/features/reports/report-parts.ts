import { CdkConnectedOverlay, CdkOverlayOrigin } from '@angular/cdk/overlay';
import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { ChevronDown, Download, FileSpreadsheet, FileText, LucideAngularModule, Table2 } from 'lucide-angular';
import { ReportResult } from '../../data/report-defs';
import { BadgeComponent, CardComponent, ChartComponent, DataGridComponent, EmptyStateComponent, TabItem, TabsComponent } from '../../ui';
import { chartOption, gridColumns } from './report-util';

/** The four tabs shared by Reports, Archive, Schedules and MIS builder. */
@Component({
  selector: 'app-report-tabs',
  standalone: true,
  imports: [TabsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<ui-tabs [items]="items" />`,
})
export class ReportTabsComponent {
  protected readonly items: TabItem[] = [
    { id: 'reports', label: 'Reports', link: '/reports' },
    { id: 'archive', label: 'Archive', link: '/reports/archive' },
    { id: 'schedules', label: 'Schedules', link: '/reports/schedules' },
    { id: 'mis', label: 'MIS builder', link: '/reports/mis-builder' },
  ];
}

export type DownloadKind = 'csv' | 'excel' | 'pdf';

/** Download menu: CSV, Excel, PDF. */
@Component({
  selector: 'app-download-menu',
  standalone: true,
  imports: [CdkConnectedOverlay, CdkOverlayOrigin, LucideAngularModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button type="button" class="btn btn-secondary" cdkOverlayOrigin #origin="cdkOverlayOrigin" [disabled]="disabled()"
      aria-haspopup="menu" [attr.aria-expanded]="open()" (click)="open.set(!open())">
      <lucide-icon [img]="icons.download" class="h-4 w-4" aria-hidden="true"></lucide-icon>
      Download
      <lucide-icon [img]="icons.down" class="h-4 w-4" aria-hidden="true"></lucide-icon>
    </button>
    <ng-template cdkConnectedOverlay [cdkConnectedOverlayOrigin]="origin" [cdkConnectedOverlayOpen]="open()"
      [cdkConnectedOverlayPositions]="positions" cdkConnectedOverlayHasBackdrop
      cdkConnectedOverlayBackdropClass="cdk-overlay-transparent-backdrop" (backdropClick)="open.set(false)" (detach)="open.set(false)">
      <div role="menu" class="mt-1 min-w-44 overflow-hidden rounded-lg border border-line bg-surface py-1 shadow-pop" (keydown.escape)="open.set(false)">
        @for (o of options; track o.kind) {
          <button type="button" role="menuitem" class="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-ink hover:bg-line-soft" (click)="pick(o.kind)">
            <lucide-icon [img]="o.icon" class="h-4 w-4 text-ink-muted" aria-hidden="true"></lucide-icon>
            {{ o.label }}
          </button>
        }
      </div>
    </ng-template>
  `,
})
export class DownloadMenuComponent {
  readonly disabled = input(false);
  readonly chosen = output<DownloadKind>();
  protected readonly open = signal(false);
  protected readonly icons = { download: Download, down: ChevronDown };
  protected readonly options = [
    { kind: 'csv' as const, label: 'CSV file', icon: Table2 },
    { kind: 'excel' as const, label: 'Excel file', icon: FileSpreadsheet },
    { kind: 'pdf' as const, label: 'PDF file', icon: FileText },
  ];
  protected readonly positions = [
    { originX: 'end', originY: 'bottom', overlayX: 'end', overlayY: 'top' },
    { originX: 'end', originY: 'top', overlayX: 'end', overlayY: 'bottom' },
  ] as never;

  protected pick(k: DownloadKind): void {
    this.open.set(false);
    this.chosen.emit(k);
  }
}

/** Key figures, chart and table of one report result. Used by the report view and the MIS builder. */
@Component({
  selector: 'app-report-body',
  standalone: true,
  imports: [BadgeComponent, CardComponent, ChartComponent, DataGridComponent, EmptyStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="space-y-4" [class.opacity-60]="busy()" [attr.aria-busy]="busy()">
      @if (result().truncated) {
        <p class="rounded-lg border border-warn/30 bg-warn-wash px-3 py-2 text-sm text-warn" role="status">
          Only the first 500 rows are shown. Pick a shorter period or one route to see the rest.
        </p>
      }
      @if (result().kpis.length) {
        <div class="grid overflow-hidden rounded-xl border border-line bg-surface shadow-card" [style.grid-template-columns]="'repeat(auto-fit, minmax(11rem, 1fr))'" role="list" aria-label="Key figures">
          @for (k of result().kpis; track k.label) {
            <div role="listitem" class="border-b border-r border-line-soft px-4 py-3">
              <p class="text-xs text-ink-muted">{{ k.label }}</p>
              <p class="mt-0.5 text-xl font-semibold leading-tight text-ink">{{ k.value }}</p>
              @if (k.tone) {
                <ui-badge [tone]="k.tone" class="mt-1 inline-block">{{ toneWord[k.tone] }}</ui-badge>
              }
            </div>
          }
        </div>
      }
      @if (result().rows.length === 0) {
        <ui-card>
          <ui-empty title="Nothing to show" [text]="result().note || 'No data for this period and filters. Pick another period or clear a filter.'" />
        </ui-card>
      } @else {
        @if (chart(); as c) {
          <ui-card title="Chart">
            <ui-chart [option]="c" height="300px" />
          </ui-card>
        }
        <ui-card title="Table" [subtitle]="result().rows.length + (result().rows.length === 1 ? ' row' : ' rows')" flush>
          <ui-grid [rows]="result().rows" [columns]="columns()" paging="client" [pageSize]="25" [autoHeight]="true" />
        </ui-card>
        @if (result().note) {
          <p class="text-sm text-ink-muted">{{ result().note }}</p>
        }
      }
    </div>
  `,
})
export class ReportBodyComponent {
  readonly result = input.required<ReportResult>();
  readonly busy = input(false);
  protected readonly toneWord = { good: 'Good', warn: 'Watch', bad: 'Critical' };
  protected readonly columns = computed(() => gridColumns(this.result().columns));
  protected readonly chart = computed(() => {
    const c = this.result().chart;
    return c && c.categories.length ? chartOption(c) : null;
  });
}
