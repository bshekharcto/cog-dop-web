import { DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, input, NgZone, output, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { LucideAngularModule, Phone, X } from 'lucide-angular';
import { map, merge, of, Subject, switchMap, tap, withLatestFrom } from 'rxjs';
import { AuthService } from '../../core/auth.service';
import { MAX_SIGNAL, WEAK_SIGNAL } from '../../data/dop-device-rules';
import { DopFeed } from '../../data/dop-feed';
import { agoText, countdownText, delayText } from '../../data/dop-format';
import { Loadable, loadable } from '../../data/dop-load';
import { ALERT_LABEL, DopAlert, DopTrip, DopVehicle, OFFLINE_REASON_CATEGORIES, OfflineReason, STATUS_LABEL, VehicleStatus } from '../../data/dop.models';
import { BadgeComponent, Tone, ToastService } from '../../ui';
import { StopTimelineComponent } from '../stop-timeline/stop-timeline.component';
import { VehiclePhotosComponent } from '../vehicle-photos/vehicle-photos.component';
import { errText } from '../../data/dop-format';

interface Fact {
  label: string;
  text: string;
  tone: 'bad' | 'warn' | '';
}

type Packet = { field: string; value: string; meaning: string }[];

const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
export const STATUS_TONE: Record<VehicleStatus, Tone> = { running: 'good', idle: 'warn', halted: 'info', offline: 'neutral' };

/**
 * The vehicle panel of the control room: who and where, open alerts (acknowledge here), the driver,
 * the current trip with its stops, what the tracking device reports, and its last raw packet.
 * The trip is fetched only for the open vehicle, and again when it sends a new packet.
 */
/** A numeric reading, or null when it was not reported (null/undefined/NaN, and 0 when 0 is impossible). */
function reading(n: number | null | undefined, zeroMeansMissing = false): number | null {
  return typeof n === 'number' && Number.isFinite(n) && !(zeroMeansMissing && n === 0) ? n : null;
}

/** The trip behind the open vehicle is read again at most this often while the vehicle keeps reporting. */
const TRIP_REFRESH_MS = 5 * 60_000;

@Component({
  selector: 'app-vehicle-detail',
  standalone: true,
  imports: [DecimalPipe, FormsModule, RouterLink, LucideAngularModule, BadgeComponent, StopTimelineComponent, VehiclePhotosComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'flex h-full min-h-0 flex-col bg-surface' },
  templateUrl: './vehicle-detail.component.html',
})
export class VehicleDetailComponent {
  private readonly feed = inject(DopFeed);
  private readonly auth = inject(AuthService);
  private readonly toast = inject(ToastService);
  private readonly zone = inject(NgZone);

  readonly vehicle = input.required<DopVehicle>();
  /** Open alerts of this vehicle. */
  readonly alerts = input<DopAlert[]>([]);
  readonly closed = output<void>();
  /** An alert was acknowledged on the server; the screen can drop it at once. */
  readonly acknowledged = output<string>();

  protected readonly icons = { x: X, phone: Phone };
  protected readonly statusLabel = STATUS_LABEL;
  protected readonly statusTone = STATUS_TONE;
  protected readonly alertLabel = ALERT_LABEL;
  protected readonly reasonCategories = OFFLINE_REASON_CATEGORIES;
  protected readonly canAck = computed(() => this.auth.hasPermission('Alert', 'WRITE'));
  protected readonly canWriteShift = computed(() => this.auth.hasPermission('Shift', 'WRITE'));
  protected readonly busy = signal<ReadonlySet<string>>(new Set());
  protected readonly reasonBusy = signal(false);
  protected readonly reasonCategory = signal<string>(OFFLINE_REASON_CATEGORIES[0]);
  protected readonly reasonText = signal('');
  private readonly savedReasons = signal<Record<string, OfflineReason>>({});

  /** Server time, ticking once a second for the countdowns and the "ago" texts (outside the zone). */
  protected readonly now = signal(this.feed.now());

  private readonly retry$ = new Subject<void>();
  private readonly lastTrip = new Map<string, DopTrip | null>();

  /**
   * Changes when the open vehicle, its trip or the trip's delay changes, and at most once per TRIP_REFRESH_MS while it
   * keeps reporting. It must not follow every packet: the stream updates lastUpdate on each one, and each change used to
   * send a new trip request to Beta. The next stop and ETA are worked out here from the trip's times and the clock.
   */
  private readonly key = computed(() => {
    const v = this.vehicle();
    return `${v.id}|${v.tripId}|${v.delayMin}|${Math.floor(v.lastUpdate / TRIP_REFRESH_MS)}`;
  });

  /**
   * Next stop and ETA, from the trip's stops: Beta's fleet list leaves both empty. The next stop is the first one the
   * vehicle has not reached (the same rule as the stop timeline); the ETA is that stop's expected time (timetable plus the
   * trip's current delay) minus the clock, so it counts down without any request.
   */
  protected readonly nextStop = computed<{ name: string; eta: string } | null>(() => {
    const stops = this.trip().data?.stops ?? [];
    const i = stops.findIndex((s, idx) => (idx === 0 ? s.departedAt === null : s.arrivedAt === null));
    if (i < 0) return null;
    const s = stops[i];
    const at = i === 0 ? s.expectedDeparture : s.expectedArrival;
    if (at === null) return { name: s.name, eta: 'Not available' };
    const mins = Math.round((at - this.now()) / 60_000);
    return { name: s.name, eta: mins >= 0 ? `${mins} min` : `${-mins} min late` };
  });

  protected readonly trip = toSignal(
    merge(
      toObservable(this.key).pipe(map(() => this.vehicle())),
      this.retry$.pipe(
        withLatestFrom(toObservable(this.vehicle)),
        map(([, v]) => v)
      )
    ).pipe(
      switchMap(v =>
        loadable<DopTrip | null>(
          this.feed.trips({ state: 'running', routeId: '', q: v.regNo, page: 0, size: 1 }).pipe(map(l => (l.rows[0]?.vehicleId === v.id ? l.rows[0] : null))),
          this.lastTrip.get(v.id) ?? null
        ).pipe(
          tap(l => {
            if (l.status === 'ready') this.lastTrip.set(v.id, l.data);
          })
        )
      )
    ),
    { initialValue: { status: 'loading', data: null, error: '' } as Loadable<DopTrip | null> }
  );

  protected readonly facts = computed<Fact[]>(() => {
    const v = this.vehicle();
    // lastUpdate 0 = the device never sent a packet: its zeros are placeholders, not readings
    if (!(v.lastUpdate > 0)) {
      const NR = 'Not reported';
      return [
        { label: 'Ignition', text: NR, tone: '' },
        { label: 'Vehicle power', text: NR, tone: '' },
        { label: 'Internal battery', text: NR, tone: '' },
        { label: 'GPS', text: 'No GPS fix', tone: 'bad' },
        { label: 'GSM signal', text: NR, tone: '' },
        { label: 'Firmware', text: v.firmware || NR, tone: '' },
        { label: 'IMEI', text: v.deviceImei || NR, tone: '' },
      ];
    }
    // null/undefined = the device did not report it; 0 internal battery or 0 GSM cannot come from a device that just sent a packet
    const NR = 'Not reported';
    const internal = reading(v.internalBatteryV, true);
    const power = v.powerConnected as boolean | null | undefined;
    const gsm = reading(v.gsmSignal, true);
    const sats = reading(v.satellites);
    const fix = v.gpsFix as boolean | null | undefined;
    const weak = gsm !== null && gsm < WEAK_SIGNAL;
    return [
      { label: 'Ignition', text: v.ignition ? 'On' : 'Off', tone: '' },
      { label: 'Vehicle power', text: power == null ? NR : power ? 'On' : 'Off, on backup battery', tone: power === false ? 'bad' : '' },
      { label: 'Internal battery', text: internal === null ? NR : `${internal.toFixed(2)} V`, tone: '' },
      { label: 'GPS', text: fix == null ? NR : `${fix ? 'Fix' : 'No fix'}${sats === null ? '' : `, ${sats} satellites`}`, tone: fix === false ? 'bad' : '' },
      { label: 'GSM signal', text: gsm === null ? NR : `${gsm} of ${MAX_SIGNAL}${weak ? ' (weak)' : ''}`, tone: weak ? 'warn' : '' },
      { label: 'Firmware', text: v.firmware || 'Not reported', tone: '' },
      { label: 'IMEI', text: v.deviceImei || 'Not reported', tone: '' },
    ];
  });

  protected readonly packetOpen = signal(false);
  protected readonly packet = signal<Loadable<Packet>>({ status: 'loading', data: null, error: '' });

  protected readonly requiresOfflineReason = computed(() => {
    const v = this.vehicle();
    return (v.status === 'offline' && v.lastUpdate === 0) || (v.lastUpdate > 0 && this.now() - v.lastUpdate > 15 * 60_000);
  });
  protected readonly offlineDurationMin = computed(() => {
    const v = this.vehicle();
    return v.lastUpdate > 0 ? Math.max(0, Math.floor((this.now() - v.lastUpdate) / 60_000)) : null;
  });
  protected readonly recordedOfflineReason = computed<OfflineReason | null>(() => {
    const v = this.vehicle();
    if (!this.requiresOfflineReason()) return null;
    return v.offlineReason ?? this.savedReasons()[`${v.id}|${v.lastUpdate}`] ?? null;
  });

  protected saveOfflineReason(): void {
    const v = this.vehicle();
    const text = this.reasonText().trim();
    if (!text || this.reasonBusy() || !this.canWriteShift()) return;
    const category = this.reasonCategory();
    this.reasonBusy.set(true);
    this.feed
      .addLogEntry('offline-reason', v.regNo, text, {
        reasonCategory: category,
        offlineSince: v.lastUpdate || undefined,
      })
      .subscribe({
        next: (entry) => {
          this.reasonBusy.set(false);
          this.reasonText.set('');
          this.savedReasons.update((m) => ({
            ...m,
            [`${v.id}|${v.lastUpdate}`]: {
              category: entry.reasonCategory || category,
              text: entry.text,
              by: entry.by,
              at: entry.at,
            },
          }));
          this.feed.refreshFleet?.();
          this.toast.success(`Offline reason recorded for ${v.regNo}`);
        },
        error: (e: unknown) => {
          this.reasonBusy.set(false);
          this.toast.error(`Offline reason was not saved. ${errText(e) ? errText(e) : 'Try again.'}`);
        },
      });
  }

  constructor() {
    let timer: ReturnType<typeof setInterval> | undefined;
    this.zone.runOutsideAngular(() => {
      timer = setInterval(() => this.now.set(this.feed.now()), 1000);
    });
    inject(DestroyRef).onDestroy(() => clearInterval(timer));

    // The raw packet follows the open vehicle while its section is open.
    merge(toObservable(this.packetOpen), toObservable(this.key))
      .pipe(
        map(() => (this.packetOpen() ? this.vehicle().id : null)),
        switchMap(id => (id ? loadable(this.feed.devicePacket(id), this.packet().data) : of(null))),
        takeUntilDestroyed()
      )
      .subscribe(l => {
        if (l) this.packet.set(l);
      });
  }

  protected retryTrip(): void {
    this.retry$.next();
  }

  protected acknowledge(a: DopAlert): void {
    const done = (): void =>
      this.busy.update(s => {
        const n = new Set(s);
        n.delete(a.id);
        return n;
      });
    this.busy.update(s => new Set(s).add(a.id));
    this.feed.acknowledge(a.id).subscribe({
      next: res => {
        done();
        if (res.alreadyAcknowledged) this.toast.show(`Already acknowledged${res.acknowledgedBy ? ` by ${res.acknowledgedBy}` : ''}`, 'info');
        else this.toast.success('Acknowledged');
        this.acknowledged.emit(a.id);
      },
      error: () => {
        done();
        this.toast.error(`The ${ALERT_LABEL[a.type]} alert of ${a.regNo} was not acknowledged. Try again.`);
      },
    });
  }

  protected ago(epoch: number): string {
    return agoText(epoch, this.now());
  }
  protected countdown(a: DopAlert): string {
    return countdownText(a.ackDeadline, this.now());
  }
  protected overdue(a: DopAlert): boolean {
    return this.now() > a.ackDeadline;
  }
  protected delay(v: DopVehicle): string {
    return delayText(v.delayMin);
  }
  protected direction(heading: number): string {
    return `${COMPASS[Math.round(heading / 45) % 8]} (${Math.round(heading)}°)`;
  }
  protected load(v: DopVehicle): string {
    return v.loadKg != null && v.capacityKg
      ? `${Math.round(v.loadKg)} kg, ${Math.round((v.loadKg / v.capacityKg) * 100)}% of ${Math.round(v.capacityKg)} kg`
      : 'Not received';
  }
}
