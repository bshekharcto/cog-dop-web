import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { ColDef, ICellRendererParams } from 'ag-grid-community';
import { Package, Truck, TriangleAlert, LucideAngularModule } from 'lucide-angular';
import { catchError, of, scan, switchMap } from 'rxjs';
import { AuthService } from '../../core/auth.service';
import { DopFeed } from '../../data/dop-feed';
import { Loadable, loadable } from '../../data/dop-load';
import { AvailableList, AvailableStatus, AvailableVehicle, ShareRequest } from '../../data/available.models';
import { DopRoute } from '../../data/dop.models';
import { CardComponent, DataGridComponent, EmptyStateComponent, KpiComponent, Opt, PagerComponent, SelectComponent, TONE_CLASS, Tone } from '../../ui';
import { RequestFormComponent } from './request-form.component';
import { SHARE_TEXT, SHARE_TONE, ShareDetailComponent } from './share-detail.component';
import { dayTime, esc } from './trip-ui';

const PAGE_SIZE = 25;
const STATUS_TEXT: Record<AvailableStatus, string> = { available: 'Available', requested: 'Requested', booked: 'Booked' };
const STATUS_TONE: Record<AvailableStatus, Tone> = { available: 'good', requested: 'warn', booked: 'info' };
const MIN_FREE: Opt[] = [
  { value: '0', label: 'Any free capacity' },
  { value: '500', label: 'At least 500 kg free' },
  { value: '1000', label: 'At least 1,000 kg free' },
  { value: '2000', label: 'At least 2,000 kg free' },
  { value: '5000', label: 'At least 5,000 kg free' },
];

type VList = Loadable<AvailableList>;
type RList = Loadable<ShareRequest[]>;

const pill = (tone: Tone, text: string): string =>
  `<span class="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${TONE_CLASS[tone]}"><span class="h-1.5 w-1.5 rounded-full bg-current"></span>${esc(text)}</span>`;
const two = (top: string, sub: string): string =>
  `<div class="flex h-full flex-col justify-center leading-tight"><span class="truncate font-medium text-ink">${esc(top)}</span><span class="truncate text-xs text-ink-muted">${esc(sub)}</span></div>`;
const kg = (n: number): string => `${n.toLocaleString('en-IN')} kg`;

/**
 * Available vehicles: empty or under-used vehicles that can carry a third party's load on a leg,
 * and the share requests with approve / book / reject history.
 */
@Component({
  selector: 'app-available-page',
  standalone: true,
  imports: [LucideAngularModule, CardComponent, DataGridComponent, EmptyStateComponent, KpiComponent, PagerComponent, SelectComponent, RequestFormComponent, ShareDetailComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="space-y-4">
      <div class="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <ui-kpi label="Vehicles available" [value]="counts()?.vehicles ?? '–'" [icon]="icons.truck" tone="good" />
        <ui-kpi label="Free capacity, tonnes" [value]="tonnes()" hint="on the available vehicles" [icon]="icons.pkg" />
        <ui-kpi label="Open requests" [value]="counts()?.openRequests ?? '–'" hint="requested or approved" [tone]="(counts()?.openRequests ?? 0) > 0 ? 'warn' : 'neutral'" />
      </div>

      <ui-card title="Empty or under-used vehicles" subtitle="Legs where a vehicle has room for a customer's load" [flush]="true">
        <div class="flex flex-wrap items-end gap-3 border-b border-line-soft px-4 py-3">
          <div class="w-64 max-w-full">
            <span class="label">Route</span>
            <ui-select label="Route" [options]="routeOptions()" [value]="routeId()" (valueChange)="setFilter({ routeId: $event })" placeholder="All routes" [clearable]="true" />
          </div>
          <div class="w-56 max-w-full">
            <span class="label">Free capacity</span>
            <ui-select label="Least free capacity" [options]="minFreeOptions" [value]="minFree()" (valueChange)="setFilter({ minFree: $event || '0' })" />
          </div>
        </div>
        @if (vState().status === 'error') {
          <ui-empty title="The vehicles could not be loaded" [text]="vState().error.startsWith('You do not have permission') ? vState().error : 'The list could not reach the data source. Check the connection and try again.'" [icon]="icons.alert">
            <button type="button" class="btn btn-primary" (click)="reloadVehicles()">Try again</button>
          </ui-empty>
        } @else if (!vList()) {
          <div class="space-y-2 p-4" aria-busy="true">@for (i of [1, 2, 3, 4]; track i) { <div class="h-10 animate-pulse rounded bg-line-soft"></div> }</div>
        } @else if (vList()!.rows.length === 0) {
          <ui-empty title="No vehicle matches" text="No leg has that much room. Lower the capacity or choose all routes." />
        } @else {
          <div [class.opacity-60]="vState().status === 'loading'" class="transition-opacity">
            <ui-grid [rows]="vList()!.rows" [columns]="vehicleColumns" paging="none" [autoHeight]="true" [rowId]="vehicleId" (rowClicked)="request($event.data)" />
          </div>
          <ui-pager [page]="page() + 1" [pageSize]="size" [total]="vList()!.total" (pageChange)="setPage($event - 1)" />
        }
      </ui-card>

      <ui-card title="Share requests" subtitle="Select a request to approve, book, reject or add a note" [flush]="true">
        @if (rState().status === 'error') {
          <ui-empty title="The requests could not be loaded" [text]="rState().error.startsWith('You do not have permission') ? rState().error : 'The list could not reach the data source. Check the connection and try again.'" [icon]="icons.alert">
            <button type="button" class="btn btn-primary" (click)="reloadRequests()">Try again</button>
          </ui-empty>
        } @else if (!requests()) {
          <div class="space-y-2 p-4" aria-busy="true">@for (i of [1, 2, 3]; track i) { <div class="h-10 animate-pulse rounded bg-line-soft"></div> }</div>
        } @else if (requests()!.length === 0) {
          <ui-empty title="No share requests yet" text="Choose Request on a vehicle above. The request appears here." />
        } @else {
          <ui-grid [rows]="requests()!" [columns]="requestColumns" paging="none" [autoHeight]="true" [rowId]="requestId" (rowClicked)="select($event.data)" />
        }
      </ui-card>
      <p class="text-xs text-ink-muted">The load is the bag weight sent at departure. MMS in-charge phone numbers are added at go-live. @if (isDemo()) { Demo mode: requests are kept in this browser only; nothing is sent to the customer. } @else { Share requests are saved on the server and visible to your team; nothing is sent to the customer from here. }</p>
    </div>

    <app-request-form [vehicle]="formVehicle()" [(open)]="formOpen" (created)="onCreated($event)" />
    <app-share-detail [request]="selected()" [(open)]="detailOpen" (changed)="onChanged($event)" />
  `,
})
export class AvailablePage {
  private readonly auth = inject(AuthService);
  protected readonly canWrite = computed(() => this.auth.hasPermission('Fleet', 'WRITE'));
  protected readonly isDemo = this.auth.isDemoSession;
  private readonly feed = inject(DopFeed);

  protected readonly icons = { truck: Truck, pkg: Package, alert: TriangleAlert };
  protected readonly size = PAGE_SIZE;
  protected readonly minFreeOptions = MIN_FREE;

  protected readonly routeId = signal('');
  protected readonly minFree = signal('0');
  protected readonly page = signal(0);
  private readonly vBump = signal(0);
  private readonly rBump = signal(0);

  private readonly routes = toSignal(this.feed.routes().pipe(catchError(() => of([] as DopRoute[]))), { initialValue: [] as DopRoute[] });
  protected readonly routeOptions = computed<Opt[]>(() => this.routes().map(r => ({ value: r.id, label: r.name })));

  protected readonly vState = toSignal(
    toObservable(computed(() => ({ r: this.routeId(), m: Number(this.minFree()), p: this.page(), n: this.vBump() }))).pipe(
      switchMap(f => loadable(this.feed.availableVehicles({ page: f.p, size: PAGE_SIZE, routeId: f.r, circle: '', minFreeKg: f.m }))),
      scan((prev: VList, r: VList): VList => ({ ...r, data: r.data ?? prev.data }), { status: 'loading', data: null, error: '' } as VList)
    ),
    { initialValue: { status: 'loading', data: null, error: '' } as VList }
  );
  protected readonly vList = computed(() => this.vState().data);
  protected readonly counts = computed(() => this.vList()?.counts ?? null);
  protected readonly tonnes = computed(() => {
    const c = this.counts();
    return c ? (c.freeKg / 1000).toLocaleString('en-IN', { maximumFractionDigits: 1 }) : '–';
  });
  protected readonly vHeight = computed(() => `${Math.min(this.vList()?.rows.length ?? 0, PAGE_SIZE) * 48 + 46}px`);

  protected readonly rState = toSignal(
    toObservable(this.rBump).pipe(
      switchMap(() => loadable(this.feed.shareRequests())),
      scan((prev: RList, r: RList): RList => ({ ...r, data: r.data ?? prev.data }), { status: 'loading', data: null, error: '' } as RList)
    ),
    { initialValue: { status: 'loading', data: null, error: '' } as RList }
  );
  protected readonly requests = computed(() => this.rState().data);
  protected readonly rHeight = computed(() => `${Math.min(this.requests()?.length ?? 0, 8) * 48 + 46}px`);

  protected readonly formVehicle = signal<AvailableVehicle | null>(null);
  protected readonly formOpen = signal(false);
  private readonly selectedId = signal<string | null>(null);
  protected readonly detailOpen = signal(false);
  private readonly fresh = signal<ShareRequest | null>(null);
  protected readonly selected = computed(() => this.requests()?.find(r => r.id === this.selectedId()) ?? (this.fresh()?.id === this.selectedId() ? this.fresh() : null));

  protected readonly vehicleId = (p: { data: AvailableVehicle }): string => p.data.tripId;
  protected readonly requestId = (p: { data: ShareRequest }): string => p.data.id;

  protected readonly vehicleColumns: ColDef<AvailableVehicle>[] = [
    { headerName: 'Vehicle', field: 'regNo', minWidth: 120, cellRenderer: (p: ICellRendererParams<AvailableVehicle>) => (p.data ? two(p.data.regNo, p.data.vehicleType) : '') },
    { headerName: 'Route and leg', field: 'routeName', minWidth: 170, flex: 2, cellRenderer: (p: ICellRendererParams<AvailableVehicle>) => (p.data ? two(p.data.routeName, `${p.data.from} → ${p.data.to}`) : '') },
    { headerName: 'Capacity', field: 'capacityKg', minWidth: 100, type: 'rightAligned', valueFormatter: p => kg(p.value as number) },
    { headerName: 'Load', field: 'loadKg', minWidth: 100, type: 'rightAligned', valueFormatter: p => ((p.value as number | null) === null ? 'Not loaded yet' : kg(p.value as number)) },
    { headerName: 'Free', field: 'freeKg', minWidth: 100, type: 'rightAligned', cellRenderer: (p: ICellRendererParams<AvailableVehicle>) => (p.data ? `<strong class="text-ink">${kg(p.data.freeKg)}</strong>` : '') },
    { headerName: 'Free from / until', field: 'freeFrom', minWidth: 140, cellRenderer: (p: ICellRendererParams<AvailableVehicle>) => (p.data ? two(dayTime(p.data.freeFrom), 'until ' + dayTime(p.data.freeUntil)) : '') },
    { headerName: 'Circle and contact', field: 'circle', minWidth: 130, cellRenderer: (p: ICellRendererParams<AvailableVehicle>) => (p.data ? two(p.data.circle, p.data.mmsContact) : '') },
    { headerName: 'Status', field: 'status', minWidth: 100, cellRenderer: (p: ICellRendererParams<AvailableVehicle>) => (p.data ? pill(STATUS_TONE[p.data.status], STATUS_TEXT[p.data.status]) : '') },
    {
      headerName: '', colId: 'act', sortable: false, minWidth: 100, maxWidth: 120,
      cellRenderer: (p: ICellRendererParams<AvailableVehicle>) =>
        p.data && p.data.status !== 'booked' && p.data.freeKg >= 1
          ? `<span class="inline-flex h-8 items-center rounded-lg border border-line-strong px-3 text-sm font-medium text-ink">Request</span>`
          : '',
    },
  ];

  protected readonly requestColumns: ColDef<ShareRequest>[] = [
    { headerName: 'Request', field: 'code', minWidth: 130, cellRenderer: (p: ICellRendererParams<ShareRequest>) => (p.data ? two(p.data.code, dayTime(p.data.requestedAt)) : '') },
    { headerName: 'Vehicle and leg', field: 'regNo', minWidth: 220, flex: 1, cellRenderer: (p: ICellRendererParams<ShareRequest>) => (p.data ? two(p.data.regNo, `${p.data.from} → ${p.data.to}`) : '') },
    { headerName: 'Customer', field: 'customer', minWidth: 200, flex: 1, cellRenderer: (p: ICellRendererParams<ShareRequest>) => (p.data ? two(p.data.customer, p.data.contactPerson) : '') },
    { headerName: 'Load', field: 'loadKg', minWidth: 110, type: 'rightAligned', valueFormatter: p => kg(p.value as number) },
    { headerName: 'Needed by', field: 'needBy', minWidth: 150, valueFormatter: p => dayTime(new Date(p.value as string).getTime()) },
    { headerName: 'Status', field: 'status', minWidth: 130, cellRenderer: (p: ICellRendererParams<ShareRequest>) => (p.data ? pill(SHARE_TONE[p.data.status], SHARE_TEXT[p.data.status]) : '') },
  ];

  protected setFilter(c: { routeId?: string; minFree?: string }): void {
    if (c.routeId !== undefined) this.routeId.set(c.routeId);
    if (c.minFree !== undefined) this.minFree.set(c.minFree);
    this.page.set(0);
  }
  protected setPage(p: number): void {
    this.page.set(p);
  }
  protected reloadVehicles(): void {
    this.vBump.update(n => n + 1);
  }
  protected reloadRequests(): void {
    this.rBump.update(n => n + 1);
  }

  protected request(v: AvailableVehicle | undefined): void {
    if (!v || v.status === 'booked' || v.freeKg < 1 || !this.canWrite()) return;
    this.formVehicle.set(v);
    this.formOpen.set(true);
  }
  protected select(r: ShareRequest | undefined): void {
    if (!r) return;
    this.fresh.set(r);
    this.selectedId.set(r.id);
    this.detailOpen.set(true);
  }

  protected onCreated(r: ShareRequest): void {
    this.reloadVehicles();
    this.reloadRequests();
    this.select(r);
  }
  protected onChanged(r: ShareRequest): void {
    this.fresh.set(r);
    this.selectedId.set(r.id);
    this.reloadVehicles();
    this.reloadRequests();
  }
}
