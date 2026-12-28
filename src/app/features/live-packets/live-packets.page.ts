import { ChangeDetectionStrategy, Component, DestroyRef, NgZone, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { LucideAngularModule, Pause, Play, Radio, Search, Trash2 } from 'lucide-angular';
import { catchError, EMPTY } from 'rxjs';
import { environment } from '../../../environments/environment';
import { BosonTrackingService } from '../../data/boson-tracking.service';
import { DopFeed } from '../../data/dop-feed';
import { STATUS_LABEL, VehicleStatus } from '../../data/dop.models';
import { BadgeComponent, CardComponent, EmptyStateComponent } from '../../ui';
import { MAX_PACKETS, PacketBuffer, PacketRow } from './packet-buffer';

/** The list on screen is refreshed this often, however many packets arrived in between. */
const REFRESH_MS = 3_000;

const LIVE_STATUS_TONE: Record<string, 'good' | 'warn' | 'neutral'> = { running: 'good', idle: 'warn', halted: 'neutral' };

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
  imports: [LucideAngularModule, BadgeComponent, CardComponent, EmptyStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './live-packets.page.html',
})
export class LivePacketsPage {
  private readonly boson = inject(BosonTrackingService);
  private readonly feed = inject(DopFeed);
  private readonly zone = inject(NgZone);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly icons = { search: Search, pause: Pause, play: Play, clear: Trash2, live: Radio };
  protected readonly max = MAX_PACKETS;
  /** False in the sample (demo) build: there is no live connection to show packets from. */
  protected readonly hasLive = !!environment.bosonWsUrl && !this.feed.isSample;

  protected readonly live = toSignal(this.boson.liveOpen$, { initialValue: false });
  protected readonly rows = signal<PacketRow[]>([]);
  protected readonly search = signal('');
  protected readonly paused = signal(false);
  /** Packets kept while paused, not yet shown. */
  protected readonly waiting = signal(0);
  /** Packets that arrived since this screen opened (before the search filter). */
  protected readonly received = signal(0);
  protected readonly openId = signal<number | null>(null);
  protected readonly hasRows = computed(() => this.rows().length > 0);

  private readonly buffer = new PacketBuffer(MAX_PACKETS);
  private incoming: { imei: string; fields: Record<string, unknown> }[] = [];
  private receivedCount = 0;
  private names = new Map<string, string>();
  private vehicleCount = -1;
  private needle = '';

  constructor() {
    if (!this.hasLive) return;

    // Subscribing to the fleet stream is what opens the live connection (as on the Control Room), and gives the
    // vehicle number for each IMEI. The names are rebuilt only when the number of vehicles changes.
    this.feed.fleet$
      .pipe(catchError(() => EMPTY), takeUntilDestroyed(this.destroyRef))
      .subscribe(state => {
        if (state.vehicles.length === this.vehicleCount) return;
        this.vehicleCount = state.vehicles.length;
        this.names = new Map(state.vehicles.filter(v => v.deviceImei).map(v => [v.deviceImei, v.regNo]));
      });

    this.zone.runOutsideAngular(() => {
      this.boson.packets$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(p => {
        this.receivedCount++;
        if (!this.matches(p.imei)) return;
        this.incoming.push(p);
        // A hidden tab does not refresh: never let the backlog grow past what could be shown.
        if (this.incoming.length > MAX_PACKETS * 2) this.incoming.splice(0, this.incoming.length - MAX_PACKETS);
      });
      const timer = setInterval(() => this.refresh(), REFRESH_MS);
      this.destroyRef.onDestroy(() => clearInterval(timer));
    });
  }

  protected vehicleOf(imei: string): string {
    return this.names.get(imei) ?? '';
  }

  protected setSearch(event: Event): void {
    this.search.set((event.target as HTMLInputElement).value);
    this.needle = this.search().trim().toLowerCase();
    // The search applies to packets from now on, so the list starts clean.
    this.incoming = [];
    this.buffer.clear();
    this.waiting.set(0);
    this.rows.set([]);
  }

  protected clear(): void {
    this.incoming = [];
    this.buffer.clear();
    this.waiting.set(0);
    this.openId.set(null);
    this.rows.set([]);
  }

  protected togglePause(): void {
    const pausing = !this.paused();
    this.paused.set(pausing);
    if (!pausing) {
      this.refresh();
      this.rows.set(this.buffer.snapshot());
      this.waiting.set(0);
    }
  }

  protected toggle(id: number): void {
    this.openId.set(this.openId() === id ? null : id);
  }

  protected time(epoch: number): string {
    return new Date(epoch).toLocaleTimeString('en-GB', { hour12: false });
  }

  protected deviceTime(row: PacketRow): string {
    const ts = row.fields['ts'];
    const t = typeof ts === 'string' ? Date.parse(ts) : NaN;
    return Number.isNaN(t) ? '–' : this.time(t);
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

  private matches(imei: string): boolean {
    if (!this.needle) return true;
    return imei.includes(this.needle) || (this.names.get(imei) ?? '').toLowerCase().includes(this.needle);
  }

  /** Every 3 seconds: move what arrived into the kept list, and show it unless paused. */
  private refresh(): void {
    if (document.hidden) return;
    const batch = this.incoming;
    this.incoming = [];
    const added = this.buffer.add(batch, Date.now());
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
