import { ChangeDetectionStrategy, Component, computed, ElementRef, inject, signal, viewChild } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { ColDef, RowClickedEvent } from 'ag-grid-community';
import { combineLatest, map, switchMap } from 'rxjs';
import { ArrowRight, CheckCircle2, LucideAngularModule, MapPin, Maximize2, Navigation, Search, ShieldAlert, Truck, X } from 'lucide-angular';
import { SkippedCheckpoint, TouchpointRow, ZoneEvent, ZoneEventKind, ZoneInfo, ZoneMonitor, ZoneType } from '../../../data/dashboard.models';
import { DopFeed } from '../../../data/dop-feed';
import { Loadable, loadable } from '../../../data/dop-load';
import { DopScopeService } from '../../../data/dop-scope.service';
import { BadgeComponent, CardComponent, DataGridComponent, TabItem, TabsComponent } from '../../../ui';
import { DashSegComponent, SegOption } from '../seg.component';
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

type OpsTab = 'events' | 'skipped' | 'touchpoints';
type TypeFilter = 'all' | ZoneType;
type SevFilter = 'all' | 'critical' | 'warning' | 'info';
type KindFilter = 'all' | ZoneEventKind;

const TYPE_PILLS: SegOption<TypeFilter>[] = [
  { value: 'all', label: 'All' },
  { value: 'hub', label: 'Hub' },
  { value: 'checkpoint', label: 'Checkpoint' },
  { value: 'toll', label: 'Toll' },
  { value: 'restricted', label: 'Restricted' },
];

const SEVERITY_PILLS: SegOption<SevFilter>[] = [
  { value: 'all', label: 'All severities' },
  { value: 'critical', label: 'Critical' },
  { value: 'warning', label: 'Warning' },
  { value: 'info', label: 'Info' },
];

const KIND_PILLS: SegOption<KindFilter>[] = [
  { value: 'all', label: 'All events' },
  { value: 'unauthorised', label: 'Unauthorised' },
  { value: 'delayed', label: 'Delayed' },
  { value: 'entered', label: 'Entered' },
  { value: 'left', label: 'Left' },
];

/**
 * Dashboard, Zones (tender 2.5 A.7): interactive zone inventory & map, clickable compliance KPIs,
 * and unified tabbed operational logs (24h events, skipped checkpoints, touchpoint adherence).
 */
@Component({
  selector: 'app-dashboard-zones',
  standalone: true,
  imports: [RouterLink, LucideAngularModule, BadgeComponent, CardComponent, DataGridComponent, TabsComponent, DashSegComponent, DashStateComponent, ZonesMapComponent],
  templateUrl: './zones.page.html',
  host: { class: 'block space-y-4' },
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ZonesPage {
  private readonly feed = inject(DopFeed);
  private readonly scope = inject(DopScopeService);
  private readonly router = inject(Router);
  private readonly opsPanel = viewChild<ElementRef<HTMLElement>>('opsPanel');

  protected readonly icons = {
    arrow: ArrowRight,
    alert: ShieldAlert,
    pin: MapPin,
    truck: Truck,
    fit: Maximize2,
    nav: Navigation,
    search: Search,
    check: CheckCircle2,
    x: X,
  };

  protected readonly typeLabel = ZONE_TYPE_LABEL;
  protected readonly typeTone = ZONE_TYPE_TONE;
  protected readonly typeColor = ZONE_COLOR;
  protected readonly types = (Object.keys(ZONE_TYPE_LABEL) as (keyof typeof ZONE_TYPE_LABEL)[]).map(t => ({ id: t, label: ZONE_TYPE_LABEL[t], color: ZONE_COLOR[t] }));
  protected readonly typePills = TYPE_PILLS;
  protected readonly severityPills = SEVERITY_PILLS;
  protected readonly kindPills = KIND_PILLS;

  protected readonly selectedId = signal<string | null>(null);
  protected readonly fitTrigger = signal(0);
  protected readonly zoneQuery = signal('');
  protected readonly typeFilter = signal<TypeFilter>('all');
  protected readonly occupiedOnly = signal(false);

  protected readonly activeTab = signal<OpsTab>('events');
  protected readonly severity = signal<SevFilter>('all');
  protected readonly kind = signal<KindFilter>('all');
  /** Set by the Critical / Unauthorised KPI: its count is critical OR unauthorised, which no single severity + kind pair can express. */
  protected readonly critOrUnauth = signal(false);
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

  protected readonly filteredZones = computed(() => {
    const q = this.zoneQuery().trim().toLowerCase();
    const tf = this.typeFilter();
    const occ = this.occupiedOnly();
    return this.zones().filter(z => {
      if (tf !== 'all' && z.type !== tf) return false;
      if (occ && z.insideNow <= 0) return false;
      if (q && !z.name.toLowerCase().includes(q) && !z.circle.toLowerCase().includes(q)) return false;
      return true;
    });
  });

  protected readonly selected = computed(() => this.zones().find(z => z.id === this.selectedId()) ?? null);

  protected readonly kpiSummary = computed(() => {
    const d = this.state().data;
    if (!d) return null;
    const totalInside = d.zones.reduce((sum, z) => sum + z.insideNow, 0);
    const occupiedZones = d.zones.filter(z => z.insideNow > 0).length;
    const criticalOrUnauth = d.events.filter(e => e.severity === 'critical' || e.kind === 'unauthorised').length;
    return {
      totalZones: d.zones.length,
      totalInside,
      occupiedZones,
      criticalOrUnauth,
      skippedCount: d.skipped.length,
    };
  });

  protected readonly events = computed(() => {
    const z = this.state().data;
    if (!z) return [];
    const sev = this.severity();
    const kind = this.kind();
    const id = this.selectedId();
    if (this.critOrUnauth()) return z.events.filter(e => (e.severity === 'critical' || e.kind === 'unauthorised') && (!id || e.zoneId === id));
    return z.events.filter(e => (sev === 'all' || e.severity === sev) && (kind === 'all' || e.kind === kind) && (!id || e.zoneId === id));
  });

  protected readonly bottomTabs = computed<TabItem[]>(() => {
    const d = this.state().data;
    return [
      { id: 'events', label: 'Zone events (24h)', count: this.events().length },
      { id: 'skipped', label: 'Skipped checkpoints', count: d?.skipped.length ?? 0 },
      { id: 'touchpoints', label: 'Touchpoint adherence', count: d?.touchpoints.length ?? 0 },
    ];
  });

  protected readonly hasZoneListFilter = computed(
    () => Boolean(this.zoneQuery().trim() || this.typeFilter() !== 'all' || this.occupiedOnly() || this.selectedId())
  );

  protected readonly eventCols: ColDef<ZoneEvent>[] = [
    { headerName: 'Time', field: 'at', width: 136, sort: 'desc', valueFormatter: p => dayTime(p.value) },
    { headerName: 'Severity', field: 'severity', width: 112, cellRenderer: (p: { value: string }) => badgeHtml(SEVERITY_TONE[p.value] ?? 'neutral', SEVERITY_LABEL[p.value] ?? p.value) },
    { headerName: 'Event', field: 'kind', width: 148, cellRenderer: (p: { value: ZoneEvent['kind'] }) => badgeHtml(EVENT_KIND_TONE[p.value], EVENT_KIND_LABEL[p.value]) },
    { headerName: 'Zone', field: 'zoneName', flex: 1, minWidth: 130, tooltipField: 'zoneName' },
    { headerName: 'Circle', field: 'circle', width: 136 },
    { headerName: 'Vehicle', field: 'regNo', width: 132 },
    { headerName: 'Authorised', field: 'authorised', width: 134, cellRenderer: (p: { value: boolean }) => (p.value ? badgeHtml('good', 'Authorised') : badgeHtml('bad', 'Unauthorised')) },
    { headerName: 'Stayed', field: 'dwellMin', width: 78, type: 'rightAligned', valueFormatter: p => minutes(p.value) },
    { headerName: 'Planned', field: 'plannedDwellMin', width: 78, type: 'rightAligned', valueFormatter: p => minutes(p.value) },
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

  protected onZoneQuery(e: Event): void {
    this.zoneQuery.set((e.target as HTMLInputElement).value);
  }

  protected resetZoneFilters(): void {
    this.zoneQuery.set('');
    this.typeFilter.set('all');
    this.occupiedOnly.set(false);
    this.selectedId.set(null);
  }

  protected toggleOccupiedOnly(): void {
    this.occupiedOnly.update(v => !v);
  }

  protected focusCriticalEvents(): void {
    this.activeTab.set('events');
    this.kind.set('all');
    this.severity.set('all');
    this.critOrUnauth.set(true);
    this.opsPanel()?.nativeElement.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  protected focusSkipped(): void {
    this.activeTab.set('skipped');
    this.opsPanel()?.nativeElement.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  protected select(z: ZoneInfo): void {
    this.selectedId.update(id => (id === z.id ? null : z.id));
  }

  protected fitMap(): void {
    this.selectedId.set(null);
    this.fitTrigger.update(n => n + 1);
  }

  protected reload(): void {
    this.retry.update(n => n + 1);
  }

  protected openTrip(e: RowClickedEvent<SkippedCheckpoint>): void {
    if (e.data) void this.router.navigate(['/trips/replay', e.data.tripId]);
  }
}
