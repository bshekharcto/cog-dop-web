import { ChangeDetectionStrategy, Component, DestroyRef, NgZone, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { LucideAngularModule, MapPin, Pause, Play, Radio, Search, Trash2 } from 'lucide-angular';
import { catchError, EMPTY } from 'rxjs';
import { environment } from '../../../environments/environment';
import { BosonTrackingService } from '../../data/boson-tracking.service';
import { DopFeed } from '../../data/dop-feed';
import { DopScopeService } from '../../data/dop-scope.service';
import { STATUS_LABEL, VehicleStatus } from '../../data/dop.models';
import { BadgeComponent, CardComponent, EmptyStateComponent, Opt, SelectComponent } from '../../ui';
import { MAX_PACKETS, PacketBuffer, PacketRow } from './packet-buffer';

/** The list on screen is refreshed this often, however many packets arrived in between. */
const REFRESH_MS = 3_000;

const LIVE_STATUS_TONE: Record<string, 'good' | 'warn' | 'neutral'> = { running: 'good', idle: 'warn', halted: 'neutral' };

type StatusFilter = 'all' | 'running' | 'idle' | 'halted';
const STATUS_CHIPS: { id: StatusFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'running', label: 'Running' },
  { id: 'idle', label: 'Idle' },
  { id: 'halted', label: 'Halted' },
];

/** A vehicle as the fleet picture knows it, looked up by the packet's IMEI. */
interface VehicleInfo {
  id: string;
  regNo: string;
  circle: string;
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/**
 * Live packets: every device packet that reaches the browser, from the moment this screen opens. It uses the
 * same live connection as the Control Room map (nothing new is opened) and keeps only the newest
 * {@link MAX_PACKETS}. Packets are collected outside Angular and shown once every 3 seconds, so a busy fleet costs
 * one screen update every 3 seconds, not one per packet.
 */
@Component({
  selector: 'dop-live-packets-page',
  standalone: true,
  imports: [LucideAngularModule, RouterLink, BadgeComponent, CardComponent, EmptyStateComponent, SelectComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './live-packets.page.html',
})
export class LivePacketsPage {
  private readonly boson = inject(BosonTrackingService);
  private readonly feed = inject(DopFeed);
  private readonly zone = inject(NgZone);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly scope = inject(DopScopeService);

  protected readonly icons = { map: MapPin, search: Search, pause: Pause, play: Play, clear: Trash2, live: Radio };
  protected readonly max = MAX_PACKETS;
  /** False in the sample (demo) build: there is no live connection to show packets from. */
  protected readonly hasLive = !!environment.bosonWsUrl && !this.feed.isSample;

  protected readonly live = toSignal(this.boson.liveOpen$, { initialValue: false });
  protected readonly rows = signal<PacketRow[]>([]);
  protected readonly search = signal('');
  protected readonly statusFilter = signal<StatusFilter>('all');
  protected readonly noFixOnly = signal(false);
  protected readonly circle = toSignal(this.scope.circle$, { initialValue: this.scope.circle });
  protected readonly circles = signal<string[]>([]);
  protected readonly circleOptions = computed<Opt[]>(() => [
    ...(this.scope.canSeeAll ? [{ value: 'all', label: 'All circles' }] : []),
    ...this.circles().map(c => ({ value: c, label: c })),
  ]);
  protected readonly chips = STATUS_CHIPS;
  protected readonly paused = signal(false);
  /** Packets kept while paused, not yet shown. */
  protected readonly waiting = signal(0);
  /** Packets that arrived since this screen opened (before the search filter). */
  protected readonly received = signal(0);
  protected readonly openId = signal<number | null>(null);
  /** The kept packets that pass the filters. Changing a filter re-filters what is already on the list. */
  protected readonly shown = computed(() => this.rows().filter(r => this.passes(r.imei, r.fields)));
  protected readonly hasRows = computed(() => this.rows().length > 0);
  protected readonly filtered = computed(() => !!this.search().trim() || this.statusFilter() !== 'all' || this.noFixOnly() || this.circle() !== 'all');

  private readonly buffer = new PacketBuffer(MAX_PACKETS);
  private incoming: { imei: string; fields: Record<string, unknown>; at: number }[] = [];
  /** The list was paused by opening a packet (not by the Pause button): closing the packet lets it run again. */
  private autoPaused = false;
  private receivedCount = 0;
  private vehicles = new Map<string, VehicleInfo>();
  private vehicleCount = -1;

  constructor() {
    if (!this.hasLive) return;

    // Subscribing to the fleet stream is what opens the live connection (as on the Control Room), and gives the
    // vehicle number for each IMEI. The names are rebuilt only when the number of vehicles changes.
    this.feed.fleet$
      .pipe(catchError(() => EMPTY), takeUntilDestroyed(this.destroyRef))
      .subscribe(state => {
        if (state.vehicles.length === this.vehicleCount) return;
        this.vehicleCount = state.vehicles.length;
        this.vehicles = new Map(state.vehicles.filter(v => v.deviceImei).map(v => [v.deviceImei, { id: v.id, regNo: v.regNo, circle: v.circle }]));
        this.circles.set([...new Set(state.vehicles.map(v => v.circle).filter(Boolean))].sort());
      });

    this.zone.runOutsideAngular(() => {
      this.boson.packets$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(p => {
        this.receivedCount++;
        if (!this.passes(p.imei, p.fields)) return;
        this.incoming.push({ imei: p.imei, fields: p.fields, at: this.feed.now() });
        // A hidden tab does not refresh: never let the backlog grow past what could be shown.
        if (this.incoming.length > MAX_PACKETS * 2) this.incoming.splice(0, this.incoming.length - MAX_PACKETS);
      });
      const timer = setInterval(() => this.refresh(), REFRESH_MS);
      this.destroyRef.onDestroy(() => clearInterval(timer));
    });
  }

  protected vehicleOf(imei: string): string {
    return this.vehicles.get(imei)?.regNo ?? '';
  }

  /** The Control Room link for this packet's vehicle, or null when the IMEI is not in the fleet picture. */
  protected mapLink(imei: string): { vehicle: string } | null {
    const v = this.vehicles.get(imei);
    return v ? { vehicle: v.id } : null;
  }

  protected setSearch(event: Event): void {
    this.search.set((event.target as HTMLInputElement).value);
  }

  protected setStatus(s: StatusFilter): void {
    this.statusFilter.set(s);
  }

  protected toggleNoFix(): void {
    this.noFixOnly.update(v => !v);
  }

  protected setCircle(circle: string): void {
    this.scope.set(circle);
  }

  protected clearFilters(): void {
    this.search.set('');
    this.statusFilter.set('all');
    this.noFixOnly.set(false);
    this.scope.set('all');
  }

  protected clear(): void {
    this.incoming = [];
    this.buffer.clear();
    this.waiting.set(0);
    this.openId.set(null);
    this.autoPaused = false;
    this.rows.set([]);
  }

  protected togglePause(): void {
    this.autoPaused = false;
    this.setPaused(!this.paused());
  }

  /** Opening a packet freezes the list so it does not slide away while it is read; closing it lets the list run again. */
  protected toggle(id: number): void {
    if (this.openId() === id) {
      this.openId.set(null);
      if (this.autoPaused) {
        this.autoPaused = false;
        this.setPaused(false);
      }
      return;
    }
    this.openId.set(id);
    if (!this.paused()) {
      this.autoPaused = true;
      this.setPaused(true);
    }
  }

  private setPaused(pausing: boolean): void {
    this.paused.set(pausing);
    if (!pausing) {
      this.refresh();
      this.rows.set(this.buffer.snapshot());
      this.waiting.set(0);
    }
  }

  protected time(epoch: number): string {
    return new Date(epoch).toLocaleTimeString('en-GB', { hour12: false });
  }

  protected deviceTime(row: PacketRow): string {
    const ts = row.fields['ts'];
    const t = typeof ts === 'string' ? Date.parse(ts) : NaN;
    return Number.isNaN(t) ? '–' : this.time(t);
  }

  /** How long the packet took from the device's clock to this screen. Empty when the device sent no usable time. */
  protected lag(row: PacketRow): string {
    const ts = row.fields['ts'];
    const t = typeof ts === 'string' ? Date.parse(ts) : NaN;
    if (Number.isNaN(t)) return '–';
    const sec = Math.max(0, Math.round((row.at - t) / 1000));
    return sec < 60 ? `${sec} s` : sec < 3600 ? `${Math.floor(sec / 60)} min` : `${Math.floor(sec / 3600)} h`;
  }

  protected lagClass(row: PacketRow): string {
    const ts = row.fields['ts'];
    const t = typeof ts === 'string' ? Date.parse(ts) : NaN;
    const sec = Number.isNaN(t) ? 0 : (row.at - t) / 1000;
    return sec >= 300 ? 'text-bad font-semibold' : sec >= 60 ? 'text-warn font-semibold' : '';
  }

  protected speed(row: PacketRow): string {
    const v = num(row.fields['speed']);
    return v === null ? '–' : `${Math.round(v)} km/h`;
  }

  protected heading(row: PacketRow): string {
    const v = num(row.fields['heading']);
    return v === null ? '–' : `${Math.round(v)}°`;
  }

  protected position(row: PacketRow): string {
    const lat = num(row.fields['lat']);
    const lon = num(row.fields['lon']);
    return lat === null || lon === null ? '' : `${lat.toFixed(5)}, ${lon.toFixed(5)}`;
  }

  protected ignition(row: PacketRow): string {
    return row.fields['ignition'] === undefined ? '–' : row.fields['ignition'] ? 'On' : 'Off';
  }

  protected status(row: PacketRow): { label: string; tone: 'good' | 'warn' | 'neutral' } | null {
    const s = row.fields['status'];
    return typeof s === 'string' && s in LIVE_STATUS_TONE
      ? { label: STATUS_LABEL[s as VehicleStatus], tone: LIVE_STATUS_TONE[s] }
      : null;
  }

  protected json(row: PacketRow): string {
    return JSON.stringify(row.fields, null, 2);
  }

  /** The search, status, "no GPS fix" and circle filters. Used for packets as they arrive and for the list on screen. */
  private passes(imei: string, fields: Record<string, unknown>): boolean {
    const needle = this.search().trim().toLowerCase();
    const v = this.vehicles.get(imei);
    if (needle && !imei.includes(needle) && !(v?.regNo ?? '').toLowerCase().includes(needle)) return false;
    const status = this.statusFilter();
    if (status !== 'all' && fields['status'] !== status) return false;
    if (this.noFixOnly() && (num(fields['lat']) !== null && num(fields['lon']) !== null)) return false;
    const circle = this.circle();
    if (circle !== 'all' && v?.circle !== circle) return false;
    return true;
  }

  /** Every 3 seconds: move what arrived into the kept list, and show it unless paused. */
  private refresh(): void {
    if (document.hidden) return;
    const batch = this.incoming;
    this.incoming = [];
    const added = this.buffer.add(batch);
    const received = this.receivedCount;
    this.zone.run(() => {
      if (received !== this.received()) this.received.set(received);
      if (this.paused()) {
        if (added > 0) this.waiting.update(n => n + added);
      } else if (added > 0) {
        this.rows.set(this.buffer.snapshot());
      }
    });
  }
}
