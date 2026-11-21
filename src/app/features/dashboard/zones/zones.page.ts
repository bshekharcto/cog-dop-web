import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { ColDef, RowClickedEvent } from 'ag-grid-community';
import { combineLatest, map, switchMap } from 'rxjs';
import { LucideAngularModule, TriangleAlert, X } from 'lucide-angular';
import { SkippedCheckpoint, TouchpointRow, ZoneEvent, ZoneInfo, ZoneMonitor } from '../../../data/dashboard.models';
import { DopFeed } from '../../../data/dop-feed';
import { Loadable, loadable } from '../../../data/dop-load';
import { DopScopeService } from '../../../data/dop-scope.service';
import { BadgeComponent, CardComponent, DataGridComponent, Opt, SelectComponent } from '../../../ui';
import { DashStateComponent } from '../state.component';
import { ZonesMapComponent } from './zones-map.component';
import {
  badgeHtml,
  clock,
  dayTime,
  EVENT_KIND_LABEL,
  EVENT_KIND_TONE,
  minutes,
  SEVERITY_LABEL,
  SEVERITY_TONE,
  ZONE_COLOR,
  ZONE_TYPE_LABEL,
  ZONE_TYPE_TONE,
} from './zone-format';

const SEVERITY_OPTS: Opt[] = [
  { value: 'all', label: 'All severities' },
  { value: 'critical', label: 'Critical' },
  { value: 'warning', label: 'Warning' },
  { value: 'info', label: 'Information' },
];
const KIND_OPTS: Opt[] = [
  { value: 'all', label: 'All events' },
  { value: 'entered', label: 'Entered' },
  { value: 'left', label: 'Left' },
  { value: 'delayed', label: 'Delayed in zone' },
  { value: 'unauthorised', label: 'Unauthorised entry' },
];

/**
 * Dashboard, Zones (tender 2.5 A.7): the operational zones with the vehicles inside now, the zone
 * events of the last 24 hours, skipped checkpoints, and adherence at toll plazas and checkpoints.
 * Zones are drawn and edited in the Map module; this screen only shows them.
 */
@Component({
  selector: 'app-dashboard-zones',
  standalone: true,
  imports: [RouterLink, LucideAngularModule, BadgeComponent, CardComponent, DataGridComponent, SelectComponent, DashStateComponent, ZonesMapComponent],
  templateUrl: './zones.page.html',
  host: { class: 'block space-y-5' },
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ZonesPage {
  private readonly feed = inject(DopFeed);
  private readonly scope = inject(DopScopeService);
  private readonly router = inject(Router);

  protected readonly icons = { alert: TriangleAlert, x: X };
  protected readonly typeLabel = ZONE_TYPE_LABEL;
  protected readonly typeTone = ZONE_TYPE_TONE;
  protected readonly typeColor = ZONE_COLOR;
  protected readonly types = (Object.keys(ZONE_TYPE_LABEL) as (keyof typeof ZONE_TYPE_LABEL)[]).map(t => ({ id: t, label: ZONE_TYPE_LABEL[t], color: ZONE_COLOR[t] }));
  protected readonly severityOpts = SEVERITY_OPTS;
  protected readonly kindOpts = KIND_OPTS;

  protected readonly selectedId = signal<string | null>(null);
  protected readonly severity = signal('all');
  protected readonly kind = signal('all');
  protected readonly circle = signal('all');
  private readonly retry = signal(0);
  private last: ZoneMonitor | null = null;

  protected readonly state = toSignal(
    combineLatest([this.scope.circle$, toObservable(this.retry)]).pipe(
      switchMap(() => loadable(this.feed.zoneMonitor(), this.last)),
      map(r => {
        if (r.data) this.last = r.data;
        return r;
      })
    ),
    { initialValue: { status: 'loading', data: null, error: '' } as Loadable<ZoneMonitor> }
  );

  protected readonly zones = computed(() => this.state().data?.zones ?? []);
  protected readonly selected = computed(() => this.zones().find(z => z.id === this.selectedId()) ?? null);
  protected readonly circleOpts = computed<Opt[]>(() => [
    { value: 'all', label: 'All circles' },
    ...[...new Set(this.zones().map(z => z.circle))].sort().map(c => ({ value: c, label: c })),
  ]);

  protected readonly events = computed(() => {
    const z = this.state().data;
    if (!z) return [];
    const sev = this.severity();
    const kind = this.kind();
    const circle = this.circle();
    const id = this.selectedId();
    return z.events.filter(e => (sev === 'all' || e.severity === sev) && (kind === 'all' || e.kind === kind) && (circle === 'all' || e.circle === circle) && (!id || e.zoneId === id));
  });

  protected readonly eventCols: ColDef<ZoneEvent>[] = [
    { headerName: 'Time', field: 'at', width: 140, sort: 'desc', valueFormatter: p => dayTime(p.value) },
    { headerName: 'Severity', field: 'severity', width: 130, cellRenderer: (p: { value: string }) => badgeHtml(SEVERITY_TONE[p.value] ?? 'neutral', SEVERITY_LABEL[p.value] ?? p.value) },
    { headerName: 'Event', field: 'kind', width: 190, cellRenderer: (p: { value: ZoneEvent['kind'] }) => badgeHtml(EVENT_KIND_TONE[p.value], EVENT_KIND_LABEL[p.value]) },
    { headerName: 'Zone', field: 'zoneName', flex: 1, minWidth: 200, tooltipField: 'zoneName' },
    { headerName: 'Circle', field: 'circle', width: 150 },
    { headerName: 'Vehicle', field: 'regNo', width: 140 },
    { headerName: 'Authorised', field: 'authorised', width: 150, cellRenderer: (p: { value: boolean }) => (p.value ? badgeHtml('good', 'Authorised') : badgeHtml('bad', 'Unauthorised')) },
    { headerName: 'Stayed', field: 'dwellMin', width: 110, type: 'rightAligned', valueFormatter: p => minutes(p.value) },
    { headerName: 'Planned', field: 'plannedDwellMin', width: 110, type: 'rightAligned', valueFormatter: p => minutes(p.value) },
  ];

  protected readonly skippedCols: ColDef<SkippedCheckpoint>[] = [
    { headerName: 'Vehicle', field: 'regNo', width: 130 },
    { headerName: 'Route', field: 'routeName', flex: 1, minWidth: 160 },
    { headerName: 'Checkpoint', field: 'checkpoint', flex: 1, minWidth: 150 },
    { headerName: 'Planned', field: 'plannedAt', width: 140, sort: 'desc', valueFormatter: p => dayTime(p.value) },
  ];

  protected readonly touchCols: ColDef<TouchpointRow>[] = [
    { headerName: 'Route', field: 'routeName', flex: 1, minWidth: 160 },
    { headerName: 'Touchpoint', field: 'touchpoint', flex: 1, minWidth: 180 },
    { headerName: 'Type', field: 'kind', width: 120, valueFormatter: p => (p.value === 'toll' ? 'Toll plaza' : 'Checkpoint') },
    { headerName: 'Planned', field: 'plannedAt', width: 100, valueFormatter: p => clock(p.value) },
    { headerName: 'Actual', field: 'actualAt', width: 140, valueFormatter: p => (p.value ? clock(p.value) : 'Not reached yet') },
    { headerName: 'On route', field: 'onRoute', width: 120, cellRenderer: (p: { value: boolean }) => (p.value ? badgeHtml('good', 'Yes') : badgeHtml('bad', 'No')) },
  ];

  protected select(z: ZoneInfo): void {
    this.selectedId.update(id => (id === z.id ? null : z.id));
  }

  protected reload(): void {
    this.retry.update(n => n + 1);
  }

  protected openTrip(e: RowClickedEvent<SkippedCheckpoint>): void {
    if (e.data) void this.router.navigate(['/trips/replay', e.data.tripId]);
  }
}
