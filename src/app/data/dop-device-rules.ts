import { dopSettings } from './dop-settings';
import { DopTicket, DopVehicle, TicketType } from './dop.models';

/**
 * Health rules for the tracking devices and the time allowed to fix a vendor ticket. All the
 * numbers are here so they are easy to change.
 *
 * WHAT THE DEVICE REALLY SENDS (ATL-440 location packet, seen in real packets): time of the packet,
 * GPS fix and satellites, vehicle power on/off, vehicle battery volts, internal (backup) battery
 * volts, mobile network signal 0-31, firmware version, and its own alerts (tamper, battery low,
 * battery disconnected, panic). It does NOT send a battery percentage (only the vendor's health
 * packet does; none seen live yet).
 *
 * FROM THE TENDER (escalation matrix, section 9.4): a device silent for more than 15 minutes needs
 * a vendor ticket, target 8 hours; tamper and power cut: vendor ticket target 4 hours.
 *
 * TO BE CONFIRMED WITH THE VENDOR (Ravikant) - these are placeholders, not facts:
 *   - the internal battery voltage that counts as low (the device raises its own battery-low alert;
 *     real packets showed 3.3 to 3.8 V on the bench)
 *   - the weakest network signal that is still acceptable (0-31 scale)
 *   - the firmware version the fleet should run
 *   - ASSUMPTION: GPS, battery, signal and firmware faults get a 24 hour target (not in the tender)
 */

/** Internal battery volts: below this is a warning / critical. TO BE CONFIRMED. */
export const LOW_BATTERY_V = 3.3;
export const CRITICAL_BATTERY_V = 3.1;
/** Network signal 0-31: below this is weak. TO BE CONFIRMED. */
export const WEAK_SIGNAL = 10;
export const MAX_SIGNAL = 31;
/** The firmware the fleet should run. TO BE CONFIRMED. */
export const LATEST_FIRMWARE = 'V3.1.1';

const MIN = 60_000;
const HOUR = 3_600_000;

export type HealthLevel = 'ok' | 'warning' | 'critical' | 'unassigned';

export interface DeviceIssue {
  type: TicketType;
  label: string;
  level: 'warning' | 'critical';
  detail: string;
}

export const TICKET_TARGET_HOURS: Record<TicketType, number> = {
  OFFLINE: 8,
  POWER_CUT: 4,
  TAMPER: 4,
  GPS: 24,
  BATTERY: 24,
  SIGNAL: 24,
  FIRMWARE: 24,
  OTHER: 24,
};

/** What is wrong with a device right now (empty = healthy). */
export function deviceIssues(v: DopVehicle, now: number): DeviceIssue[] {
  const out: DeviceIssue[] = [];
  const silentMin = Math.floor((now - v.lastUpdate) / MIN);
  if (v.status === 'offline' && silentMin >= dopSettings().offlineMin) {
    out.push({
      type: 'OFFLINE',
      label: 'Offline',
      level: 'critical',
      detail: `No data for ${silentMin} min`,
    });
  }
  if (!v.powerConnected) {
    out.push({
      type: 'POWER_CUT',
      label: 'Power cut',
      level: 'critical',
      detail: 'Vehicle power is disconnected; the device runs on its internal battery',
    });
  }
  if (v.internalBatteryV < LOW_BATTERY_V) {
    out.push({
      type: 'BATTERY',
      label: 'Low battery',
      level: v.internalBatteryV < CRITICAL_BATTERY_V ? 'critical' : 'warning',
      detail: `Internal battery ${v.internalBatteryV.toFixed(2)} V (limit ${LOW_BATTERY_V} V, to be confirmed)`,
    });
  }
  if (!v.gpsFix && v.status !== 'offline') {
    out.push({ type: 'GPS', label: 'No GPS fix', level: 'warning', detail: 'The device cannot see enough satellites' });
  }
  if (v.status !== 'offline' && v.gsmSignal < WEAK_SIGNAL) {
    out.push({
      type: 'SIGNAL',
      label: 'Weak signal',
      level: 'warning',
      detail: `Network signal ${v.gsmSignal} of ${MAX_SIGNAL} (limit ${WEAK_SIGNAL}, to be confirmed)`,
    });
  }
  if (v.firmware && v.firmware !== LATEST_FIRMWARE) { // no firmware reported = no device data yet, not an old version
    out.push({
      type: 'FIRMWARE',
      label: 'Old firmware',
      level: 'warning',
      detail: `${v.firmware}; expected ${LATEST_FIRMWARE} (to be confirmed)`,
    });
  }
  return out;
}

export function healthLevel(issues: DeviceIssue[]): HealthLevel {
  if (issues.some(i => i.level === 'critical')) return 'critical';
  return issues.length > 0 ? 'warning' : 'ok';
}

/** The ticket type that fits a device best: its worst problem. */
export function suggestedTicketType(issues: DeviceIssue[]): TicketType {
  return (issues.find(i => i.level === 'critical') ?? issues[0])?.type ?? 'OTHER';
}

/** Issues the vendor should be asked to fix (firmware is only a notice). */
export function needsTicket(issues: DeviceIssue[]): boolean {
  return issues.some(i => i.type !== 'FIRMWARE');
}

export interface TicketTimers {
  targetHours: number;
  dueAt: number;
  /** Time left to the target in ms; negative when past it. For a closed ticket: null. */
  leftMs: number | null;
  overdue: boolean;
  /** Share of the allowed time used, 0-100 (capped), for the meter. */
  usedPct: number;
  closed: boolean;
  /** How long it took (closed) or has been open (open), ms. */
  ageMs: number;
  /** Closed after the target. */
  lateClose: boolean;
}

export function ticketTimers(t: DopTicket, now: number): TicketTimers {
  const targetHours = t.slaTargetHours ?? TICKET_TARGET_HOURS[t.type];
  const dueAt = t.slaDueAt ?? t.openedAt + targetHours * HOUR;
  const closed = t.status === 'resolved';
  const end = closed ? (t.resolvedAt as number) : now;
  const ageMs = Math.max(0, end - t.openedAt);
  return {
    targetHours,
    dueAt,
    leftMs: closed ? null : dueAt - now,
    overdue: !closed && now > dueAt,
    usedPct: Math.min(100, Math.round((ageMs / Math.max(1, dueAt - t.openedAt)) * 100)),
    closed,
    ageMs,
    lateClose: closed && end > dueAt,
  };
}

/** "3 h 20 min", "45 min", "2 d 4 h" for a length of time. */
export function spanText(ms: number): string {
  const min = Math.max(0, Math.round(ms / MIN));
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  if (h < 48) return `${h} h ${min % 60} min`;
  return `${Math.floor(h / 24)} d ${h % 24} h`;
}
