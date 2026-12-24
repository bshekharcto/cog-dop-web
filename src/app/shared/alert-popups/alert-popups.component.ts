import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { LucideAngularModule, OctagonAlert, TriangleAlert, X } from 'lucide-angular';
import { AuthService } from '../../core/auth.service';
import { DopAlertPopups } from '../../data/dop-alert-popups.service';
import { DopAlertSound } from '../../data/dop-alert-sound.service';
import { LiveAlertEvent } from '../../data/boson-live-frames';
import { DopFeed } from '../../data/dop-feed';
import { agoText } from '../../data/dop-format';
import { ALERT_LABEL, DopAlert, FleetState } from '../../data/dop.models';
import { ToastService } from '../../ui';

interface Popup {
  alert: DopAlert;
  /** Milliseconds left before it goes away, and the total it started with. */
  left: number;
  total: number;
  /** Mouse over it or keyboard focus inside it: the timer waits. */
  paused: boolean;
  /** Set when this card is shown again because nobody acknowledged in time and the alert moved up a level. */
  escalatedLevel?: number;
}

/** Alerts already shown (or already open when the first screen loaded). */
const seen = new Set<string>();
let baselineDone = false;

/** Never more than this many cards on screen; the others wait behind a "+N more" line. */
const MAX_VISIBLE = 2;
/** Waiting ones are kept up to this many; the rest are dropped. */
const MAX_KEPT = 8;
const CRITICAL_MS = 30_000;
const WARNING_MS = 12_000;
/** An alert older than this is not "new" any more. */
const FRESH_MS = 3 * 60_000;
const TICK_MS = 200;
/** A card closed by someone else's acknowledge is remembered this long, to say who did it when their event arrives. */
const CLOSED_MEMORY_MS = 10_000;

/**
 * Pop-ups for new alerts, placed once in the app shell. They come from the unacknowledged alerts
 * on the fleet picture, so this component never polls. Two at most, newest first; a critical one
 * stays 30 seconds, a warning 12, and the timer waits while the mouse or keyboard is on it. A new
 * critical alert beeps when the sound switch is on. The full list is the Alerts screen.
 */
@Component({
  selector: 'app-alert-popups',
  standalone: true,
  imports: [RouterLink, LucideAngularModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (shown().length) {
      <div class="pointer-events-none fixed bottom-4 right-4 z-50 flex w-[min(22rem,calc(100vw-2rem))] flex-col gap-2" role="region" aria-label="Alert notifications">
        @for (p of shown(); track p.alert.id) {
          <div class="pointer-events-auto relative overflow-hidden rounded-lg border bg-surface p-3 pr-9 shadow-pop"
            [class]="p.alert.severity === 'critical' ? 'border-bad' : 'border-warn'"
            [attr.role]="p.alert.severity === 'critical' ? 'alert' : 'status'"
            (mouseenter)="pause(p, true)" (mouseleave)="pause(p, false)" (focusin)="pause(p, true)" (focusout)="pause(p, false)">
            <div class="flex items-center gap-2">
              <lucide-icon [img]="p.alert.severity === 'critical' ? icons.crit : icons.warn" class="h-4 w-4 shrink-0" [class]="p.alert.severity === 'critical' ? 'text-bad' : 'text-warn'" aria-hidden="true"></lucide-icon>
              <span class="text-xs font-semibold uppercase tracking-wide" [class]="p.alert.severity === 'critical' ? 'text-bad' : 'text-warn'">{{ p.alert.severity === 'critical' ? 'Critical' : 'Warning' }}@if (p.escalatedLevel) { · Escalated to level {{ p.escalatedLevel }} }</span>
              <span class="ml-auto text-xs text-ink-muted">{{ ago(p) }}</span>
            </div>
            <p class="mt-1 text-sm font-semibold text-ink">{{ label[p.alert.type] }}</p>
            <p class="truncate text-sm text-ink-2">{{ p.alert.regNo }}@if (p.alert.routeName) { · {{ p.alert.routeName }} }</p>
            <div class="mt-2 flex gap-2">
              @if (canAck()) { <button type="button" class="btn btn-primary !h-8 !px-3" [disabled]="busy().has(p.alert.id)" (click)="acknowledge(p)">{{ busy().has(p.alert.id) ? 'Saving' : 'Acknowledge' }}</button> }
              <a class="btn btn-secondary !h-8 !px-3" routerLink="/control-room" [queryParams]="{ vehicle: p.alert.vehicleId }" (click)="dismiss(p)">View</a>
            </div>
            <button type="button" class="absolute right-2 top-2 rounded p-1 text-ink-muted hover:bg-line-soft hover:text-ink" aria-label="Dismiss notification" (click)="dismiss(p)">
              <lucide-icon [img]="icons.close" class="h-4 w-4" aria-hidden="true"></lucide-icon>
            </button>
            <span class="absolute inset-x-0 bottom-0 h-0.5 bg-line-soft" aria-hidden="true">
              <span class="block h-full" [class]="p.alert.severity === 'critical' ? 'bg-bad' : 'bg-warn'" [style.width.%]="progress(p)"></span>
            </span>
          </div>
        }
        @if (more() > 0) {
          <a class="pointer-events-auto rounded-lg border border-line bg-surface px-3 py-2 text-center text-sm font-medium text-ink shadow-card hover:bg-line-soft" routerLink="/alerts">+{{ more() }} more. Open alerts</a>
        }
      </div>
    }
  `,
})
export class AlertPopupsComponent {
  private readonly auth = inject(AuthService);
  protected readonly canAck = computed(() => this.auth.hasPermission('Alert', 'WRITE'));
  private readonly feed = inject(DopFeed);
  private readonly sound = inject(DopAlertSound);
  private readonly popups = inject(DopAlertPopups);
  private readonly toast = inject(ToastService);

  protected readonly label = ALERT_LABEL;
  protected readonly icons = { crit: OctagonAlert, warn: TriangleAlert, close: X };
  protected readonly items = signal<Popup[]>([]);
  protected readonly busy = signal<ReadonlySet<string>>(new Set());
  private readonly now = signal(this.feed.now());
  /** The newest fleet picture seen, to find the alert an escalation event is about. */
  private lastFleet: FleetState | null = null;
  /** Alerts this browser acknowledged itself: their live "acknowledged" event needs no message. */
  private readonly mine = new Set<string>();
  /** Cards closed because the alert left the unacknowledged list (someone acknowledged it), with when. */
  private readonly closedAt = new Map<string, { alert: DopAlert; at: number }>();

  protected readonly shown = computed(() => this.items().slice(0, MAX_VISIBLE));
  protected readonly more = computed(() => Math.max(0, this.items().length - MAX_VISIBLE));

  constructor() {
    // Passive: reacts to fleet pictures other screens already fetched (the Control Room), never makes a request of its own.
    this.feed.fleetLatest$.pipe(takeUntilDestroyed()).subscribe(f => f && this.onFleet(f));
    // a change of mode removes the cards that are no longer allowed
    this.popups.mode$.pipe(takeUntilDestroyed()).subscribe(() => this.items.update(a => a.filter(p => this.popups.allows(p.alert.severity))));
    // Live alert events (Control Room socket). The fleet picture is already updated when they arrive (the feed applies
    // them first), so new alerts and closed ones are handled by onFleet; these only add escalation cards and messages.
    this.feed.alertEvents$?.pipe(takeUntilDestroyed()).subscribe(e => this.onAlertEvent(e));
    const clock = setInterval(() => this.tick(), TICK_MS);
    inject(DestroyRef).onDestroy(() => clearInterval(clock));
  }

  private tick(): void {
    if (this.items().length === 0) return;
    this.now.set(this.feed.now());
    this.items.update(a => a.map(p => (p.paused ? p : { ...p, left: p.left - TICK_MS })).filter(p => p.left > 0));
  }

  private onFleet(f: FleetState): void {
    this.lastFleet = f;
    this.now.set(this.feed.now());
    const open = f.alerts.unacknowledged;

    if (!baselineDone) {
      // First look: what is already open is not new; only the last minute counts.
      open.forEach(a => {
        if (f.serverTime - a.raisedAt > 60_000) seen.add(a.id);
      });
      baselineDone = true;
    }

    // Drop pop-ups for alerts acknowledged somewhere else.
    const openIds = new Set(open.map(a => a.id));
    const at = Date.now();
    for (const p of this.items()) if (!openIds.has(p.alert.id)) this.closedAt.set(p.alert.id, { alert: p.alert, at });
    let next = this.items().filter(p => openIds.has(p.alert.id));

    // Oldest first, so the newest ends up on top.
    const fresh = open.filter(a => !seen.has(a.id) && f.serverTime - a.raisedAt <= FRESH_MS).sort((a, b) => a.raisedAt - b.raisedAt);
    for (const a of fresh) {
      seen.add(a.id);
      const total = a.severity === 'critical' ? CRITICAL_MS : WARNING_MS;
      if (this.popups.allows(a.severity)) next = [{ alert: a, left: total, total, paused: false }, ...next].slice(0, MAX_KEPT);
      if (a.severity === 'critical') this.sound.play();
    }
    this.items.set(next);
  }

  private onAlertEvent(e: LiveAlertEvent): void {
    const id = String(e.alertId);
    const at = Date.now();
    for (const [k, v] of this.closedAt) if (at - v.at > CLOSED_MEMORY_MS) this.closedAt.delete(k);

    if (e.type === 'ALERT_ESCALATED') {
      // Shown again even if dismissed before: nobody acknowledged in time. Only users at or below the new level get
      // here (Boson and the feed filter by the user's alert level), so the next level sees it for the first time.
      const alert = this.lastFleet?.alerts.unacknowledged.find(a => a.id === id);
      if (!alert || !this.popups.allows(alert.severity)) return;
      seen.add(id);
      const total = alert.severity === 'critical' ? CRITICAL_MS : WARNING_MS;
      const card: Popup = { alert, left: total, total, paused: false, escalatedLevel: e.level };
      this.items.update(a => [card, ...a.filter(p => p.alert.id !== id)].slice(0, MAX_KEPT));
      if (alert.severity === 'critical') this.sound.play();
      return;
    }

    if (e.type === 'ALERT_UPDATED' || e.type === 'ALERT_RESOLVED') {
      const closed = this.closedAt.get(id);
      this.closedAt.delete(id);
      if (!closed || this.mine.has(id)) return; // no card was open here, or this browser did it
      const who = e.acknowledgedBy ? ` by ${e.acknowledgedBy}` : '';
      const what = e.type === 'ALERT_RESOLVED' ? 'resolved' : 'acknowledged';
      this.toast.show(`${ALERT_LABEL[closed.alert.type]} · ${closed.alert.regNo} ${what}${who}`, 'info');
    }
  }

  protected ago(p: Popup): string {
    return agoText(p.alert.raisedAt, this.now());
  }

  protected progress(p: Popup): number {
    return Math.max(0, Math.min(100, (p.left / p.total) * 100));
  }

  protected pause(p: Popup, paused: boolean): void {
    this.items.update(a => a.map(x => (x.alert.id === p.alert.id ? { ...x, paused } : x)));
  }

  protected dismiss(p: Popup): void {
    this.items.update(a => a.filter(x => x.alert.id !== p.alert.id));
  }

  protected acknowledge(p: Popup): void {
    const id = p.alert.id;
    this.busy.update(b => new Set(b).add(id));
    this.mine.add(id);
    const finish = (): void => this.busy.update(b => new Set([...b].filter(x => x !== id)));
    this.feed.acknowledge(id).subscribe({
      next: res => {
        finish();
        this.dismiss(p);
        if (res.alreadyAcknowledged) {
          this.toast.show(`Already acknowledged${res.acknowledgedBy ? ` by ${res.acknowledgedBy}` : ''}`, 'info');
        } else {
          this.toast.success('Acknowledged');
        }
      },
      error: () => {
        finish();
        this.mine.delete(id);
        this.toast.error(`The ${ALERT_LABEL[p.alert.type]} alert of ${p.alert.regNo} was not acknowledged. Try again.`);
      },
    });
  }
}
