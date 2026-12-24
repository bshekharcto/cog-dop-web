/**
 * How a live critical-alert event (from Boson's /ws/live, see boson-live-frames.ts) changes the fleet picture, with NO
 * call to Beta. Pure functions, unit-tested in alert-live-events.spec.ts.
 *
 *  - ALERT_NEW / ALERT_ESCALATED: the alert is added to `alerts.unacknowledged` (built from the event and the vehicle
 *    already in the fleet picture), and counted in `open` / `critical`. That is what makes the pop-up and the bell
 *    react within about a second instead of at the next poll (up to 2 minutes while live).
 *  - ALERT_UPDATED (someone acknowledged) / ALERT_RESOLVED: the alert leaves `unacknowledged`, so every pop-up for it
 *    closes on every screen, and `open` / `critical` drop by one.
 *  - Escalation: a new or escalated alert below this user's alert level (see BosonTrackingService.alertNotifyLevel) is
 *    ignored; Boson already filters it, this is the second check. An ESCALATED event for an alert already in the list
 *    updates its level (the "Escalated L2" badge).
 *
 * Counts change only when this picture knew the alert was open (it was in `unacknowledged`), so a repeated or late
 * event can never count twice. The next poll is still the truth and corrects anything (Beta sends at most the newest
 * 10 unacknowledged alerts and the exact counts).
 */
import { LiveAlertEvent } from './boson-live-frames';
import { AlertSeverity, AlertType, DopAlert, FleetState } from './dop.models';

/** Beta sends this many unacknowledged alerts in a fleet picture; a live insert keeps the same bound. */
export const MAX_UNACKNOWLEDGED = 10;

const CRITICAL_TYPES: ReadonlySet<string> = new Set(['SOS', 'TAMPER', 'POWER_CUT']);
const KNOWN_TYPES: ReadonlySet<string> = new Set([
  'SOS', 'POWER_CUT', 'TAMPER', 'OVER_SPEED', 'OFFLINE', 'LATE_TRIP', 'STOPPAGE', 'DEVIATION', 'HARSH_BRAKING',
  'HARSH_ACCEL', 'RASH_TURN', 'ZONE_ENTRY_EXIT', 'ZONE_DELAY', 'SKIPPED_CHECKPOINT', 'NIGHT_DRIVING', 'CONTINUOUS_DRIVING',
]);

export function alertSeverityOf(type: string | undefined): AlertSeverity {
  return type && CRITICAL_TYPES.has(type) ? 'critical' : 'warning';
}

/** True when a new / escalated alert at `level` is for a user whose alert level is `notifyLevel` (0 = none). */
export function alertVisibleAtLevel(level: number | undefined, notifyLevel: number): boolean {
  if (notifyLevel <= 0) return false;
  return Math.max(1, level ?? 1) >= notifyLevel;
}

/** The alert as the pop-up needs it, from the event and the vehicle this user already sees. null when not one of theirs. */
export function alertFromEvent(state: FleetState, e: LiveAlertEvent, now: number): DopAlert | null {
  const vehicle = state.vehicles.find(v => v.deviceImei === e.imei);
  if (!vehicle) return null; // not in this user's scope or circle filter
  const type = (e.alertType && KNOWN_TYPES.has(e.alertType) ? e.alertType : 'SOS') as AlertType;
  const parsed = e.ts ? Date.parse(e.ts) : NaN;
  const raisedAt = Number.isFinite(parsed) ? parsed : now;
  const severity = alertSeverityOf(type);
  return {
    id: String(e.alertId),
    vehicleId: vehicle.id,
    regNo: e.regNo ?? vehicle.regNo,
    type,
    severity,
    raisedAt,
    // SOS, tamper and power cut have no grace period (TR-55): acknowledge at once. Others get Beta's default 5 minutes;
    // the next poll brings the exact deadline.
    ackDeadline: severity === 'critical' ? raisedAt : raisedAt + 5 * 60_000,
    acknowledgedAt: null,
    routeName: vehicle.routeName || undefined,
    ...(e.level !== undefined ? { escalationLevel: e.level } : {}),
  };
}

/** The fleet picture after one alert event. Returns the same object when nothing changes. */
export function applyAlertEvent(state: FleetState, e: LiveAlertEvent, now: number, notifyLevel = 1): FleetState {
  const id = String(e.alertId);
  const list = state.alerts.unacknowledged;
  const known = list.find(a => a.id === id);

  if (e.type === 'ALERT_NEW' || e.type === 'ALERT_ESCALATED') {
    if (!alertVisibleAtLevel(e.level, notifyLevel)) return state;
    if (known) {
      if (e.type !== 'ALERT_ESCALATED' || e.level === undefined || e.level === known.escalationLevel) return state;
      const updated = { ...known, escalationLevel: e.level };
      return { ...state, alerts: { ...state.alerts, unacknowledged: list.map(a => (a.id === id ? updated : a)) } };
    }
    const alert = alertFromEvent(state, e, now);
    if (!alert) return state;
    return {
      ...state,
      alerts: {
        open: state.alerts.open + 1,
        critical: state.alerts.critical + (alert.severity === 'critical' ? 1 : 0),
        unacknowledged: [alert, ...list].slice(0, MAX_UNACKNOWLEDGED),
      },
    };
  }

  // ALERT_UPDATED (acknowledged) or ALERT_RESOLVED: no longer waiting for a person.
  if (!known) return state;
  return {
    ...state,
    alerts: {
      open: Math.max(0, state.alerts.open - 1),
      critical: Math.max(0, state.alerts.critical - (known.severity === 'critical' ? 1 : 0)),
      unacknowledged: list.filter(a => a.id !== id),
    },
  };
}

/** A local acknowledge (this user's own click) applied at once, the same way as an ALERT_UPDATED from someone else. */
export function applyLocalAcknowledge(state: FleetState, alertId: string): FleetState {
  const n = Number(alertId);
  if (!Number.isFinite(n) || n <= 0) return state;
  return applyAlertEvent(state, { type: 'ALERT_UPDATED', alertId: n, imei: '' }, 0);
}
