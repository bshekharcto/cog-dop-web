/**
 * Parsing of Boson `/ws/live` frames. Pure functions (no Angular), unit-tested in boson-live-frames.spec.ts.
 *
 * A frame is one JSON object or an array of them:
 *   - a GPS position: has `imei`, no `type`;
 *   - `{"type":"offline", imei, ts}`: the vehicle went quiet;
 *   - `{"type":"ALERT_NEW" | "ALERT_UPDATED" | "ALERT_ESCALATED" | "ALERT_RESOLVED", alert_id, imei, ...}`:
 *     a critical alert event (SOS / tamper / power cut), sent at once, never batched with positions;
 *   - `{"type":"ping"}`: heartbeat.
 * Any other `type` is ignored, so Boson can add message types without the map ever treating them as positions.
 */

export interface LiveTrackingUpdate {
  imei: string;
  /** null when the packet carried no GPS fix: the device is alive, but its position is unchanged. */
  lat: number | null;
  lon: number | null;
  speed: number | null;
  heading: number | null;
  ts: string | null;
  ignition: boolean;
  /** running / idle / halted as decided by Boson with Beta's rule. Absent on older packets and when the packet had no speed. */
  status?: 'running' | 'idle' | 'halted';
  /** Boson announced this vehicle went quiet (no packet for 15 minutes). Position, speed and ignition are not meaningful. */
  offline?: boolean;
}

export type LiveAlertEventType = 'ALERT_NEW' | 'ALERT_UPDATED' | 'ALERT_ESCALATED' | 'ALERT_RESOLVED';

/** A critical alert change pushed over the live socket. Only `type`, `alertId` and `imei` are guaranteed. */
export interface LiveAlertEvent {
  type: LiveAlertEventType;
  alertId: number;
  imei: string;
  /** SOS | TAMPER | POWER_CUT */
  alertType?: string;
  /** Escalation level the alert is now at (1 Control Room, 2 Floor Manager, 3 Circle head). */
  level?: number;
  status?: string;
  lat?: number;
  lon?: number;
  ts?: string;
  acknowledgedBy?: string;
  acknowledgedAt?: string;
  resolvedAt?: string;
  regNo?: string;
}

export interface ParsedFrame {
  updates: LiveTrackingUpdate[];
  alerts: LiveAlertEvent[];
}

const ALERT_TYPES: readonly string[] = ['ALERT_NEW', 'ALERT_UPDATED', 'ALERT_ESCALATED', 'ALERT_RESOLVED'];

const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
const str = (v: unknown): string | undefined => (typeof v === 'string' && v !== '' ? v : undefined);

export function parseAlertEvent(msg: unknown): LiveAlertEvent | null {
  const m = msg as Record<string, unknown> | null;
  const type = m?.['type'];
  if (typeof type !== 'string' || !ALERT_TYPES.includes(type)) return null;
  const alertId = num(m!['alert_id']);
  const imei = str(m!['imei']);
  if (alertId === undefined || alertId <= 0 || imei === undefined) return null;
  const e: LiveAlertEvent = { type: type as LiveAlertEventType, alertId, imei };
  const optional: [keyof LiveAlertEvent, unknown][] = [
    ['alertType', str(m!['alert_type'])],
    ['level', num(m!['level'])],
    ['status', str(m!['status'])],
    ['lat', num(m!['lat'])],
    ['lon', num(m!['lon'])],
    ['ts', str(m!['ts'])],
    ['acknowledgedBy', str(m!['acknowledged_by'])],
    ['acknowledgedAt', str(m!['acknowledged_at'])],
    ['resolvedAt', str(m!['resolved_at'])],
    ['regNo', str(m!['reg_no'])],
  ];
  for (const [k, v] of optional) if (v !== undefined) (e as unknown as Record<string, unknown>)[k] = v;
  return e;
}

export function parseUpdate(msg: unknown): LiveTrackingUpdate | null {
  const m = msg as Record<string, unknown> | null;
  if (typeof m?.['imei'] !== 'string') return null;
  if (m['type'] === 'offline') {
    return { imei: m['imei'], lat: null, lon: null, speed: null, heading: null, ts: typeof m['ts'] === 'string' ? m['ts'] : null, ignition: false, offline: true };
  }
  // Positions carry no `type`. Anything typed (alert events, future message kinds) is not a position.
  if (m['type'] !== undefined) return null;
  // A packet without a usable fix still proves the device is online: keep it, with no position.
  const hasFix =
    typeof m['lat'] === 'number' && Number.isFinite(m['lat']) && typeof m['lon'] === 'number' && Number.isFinite(m['lon']);
  return {
    imei: m['imei'],
    lat: hasFix ? (m['lat'] as number) : null,
    lon: hasFix ? (m['lon'] as number) : null,
    speed: typeof m['speed'] === 'number' && Number.isFinite(m['speed']) ? m['speed'] : null,
    heading: typeof m['heading'] === 'number' && Number.isFinite(m['heading']) ? m['heading'] : null,
    ts: typeof m['ts'] === 'string' ? m['ts'] : null,
    ignition: Boolean(m['ignition']),
    ...(m['status'] === 'running' || m['status'] === 'idle' || m['status'] === 'halted' ? { status: m['status'] } : {}),
  };
}

/** One frame (an object or an array of them) split into positions and alert events. Pings and malformed entries yield nothing. */
export function parseFrame(data: string): ParsedFrame {
  const msg: unknown = JSON.parse(data);
  const out: ParsedFrame = { updates: [], alerts: [] };
  for (const item of Array.isArray(msg) ? msg : [msg]) {
    const alert = parseAlertEvent(item);
    if (alert) {
      out.alerts.push(alert);
      continue;
    }
    const u = parseUpdate(item);
    if (u) out.updates.push(u);
  }
  return out;
}

/** One device packet as the browser received it: every field Boson sent, untouched. Used by the Live packets screen. */
export interface LivePacket {
  imei: string;
  fields: Record<string, unknown>;
}

/**
 * The device packets inside one frame, with all their fields. Same rule as parseUpdate: a packet has an `imei`
 * and no `type`. Pings, alert events and offline notices are not packets. Only called while the Live packets
 * screen is open, so the extra parse costs nothing the rest of the time.
 */
export function livePacketsOf(data: string): LivePacket[] {
  const msg: unknown = JSON.parse(data);
  const out: LivePacket[] = [];
  for (const item of Array.isArray(msg) ? msg : [msg]) {
    const m = item as Record<string, unknown> | null;
    if (m && typeof m === 'object' && typeof m['imei'] === 'string' && m['type'] === undefined) {
      out.push({ imei: m['imei'], fields: m });
    }
  }
  return out;
}
