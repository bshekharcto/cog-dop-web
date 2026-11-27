import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { RouterOutlet } from '@angular/router';
import { DopFeed } from '../../data/dop-feed';
import { DopScopeService } from '../../data/dop-scope.service';
import { Opt, SelectComponent, TabItem, TabsComponent } from '../../ui';

/** The tab bar of the Dashboard (Overview, Heat-maps, Zones) and the circle filter all three share. */
@Component({
  selector: 'app-dashboard-layout',
  standalone: true,
  imports: [RouterOutlet, TabsComponent, SelectComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-line pb-2 mb-1">
        <ui-tabs class="min-w-0 flex-1 basis-72" [items]="tabs" />
        <div class="w-52">
          <ui-select [options]="circleOptions()" [value]="circle()" (valueChange)="scope.set($event)" />
        </div>
      </div>
      <router-outlet />
    </div>
  `,
})
export class DashboardLayoutComponent {
  protected readonly scope = inject(DopScopeService);
  /** Injected so the sample feed exists and has filled the list of circles. */
  private readonly feed = inject(DopFeed);
  protected readonly circle = toSignal(this.scope.circle$, { initialValue: this.scope.circle });
  protected readonly circleOptions = computed<Opt[]>(() => [
    ...(this.scope.canSeeAll ? [{ value: 'all', label: 'All circles' }] : []),
    ...this.scope.circles.map(c => ({ value: c, label: c })),
  ]);
  protected readonly tabs: TabItem[] = [
    { id: 'overview', label: 'Overview', link: '/dashboard' },
    { id: 'heatmaps', label: 'Heat-maps', link: '/dashboard/heatmaps' },
    { id: 'zones', label: 'Zones', link: '/dashboard/zones' },
  ];
}
