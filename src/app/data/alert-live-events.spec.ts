import { LiveAlertEvent } from './boson-live-frames';
import { MAX_UNACKNOWLEDGED, alertVisibleAtLevel, applyAlertEvent, applyLocalAcknowledge } from './alert-live-events';
import { DopAlert, DopVehicle, FleetState } from './dop.models';

const vehicle = (id: string, imei: string): DopVehicle =>
  ({ id, regNo: `DL01-${id}`, routeName: 'Delhi - Chandigarh MMS', deviceImei: imei }) as DopVehicle;

const alert = (id: string, severity: 'critical' | 'warning' = 'critical'): DopAlert =>
  ({ id, vehicleId: '7', regNo: 'DL01-7', type: 'SOS', severity, raisedAt: 1, ackDeadline: 1, acknowledgedAt: null }) as DopAlert;

function fleet(unack: DopAlert[] = [], open = unack.length, critical = unack.filter(a => a.severity === 'critical').length): FleetState {
  return {
    serverTime: 1_000,
    receivedAt: 1_000,
    vehicles: [vehicle('7', '861111'), vehicle('8', '862222')],
    counts: { running: 0, idle: 0, halted: 0, offline: 0 },
    alerts: { open, critical, unacknowledged: unack },
  } as FleetState;
}

const ev = (type: LiveAlertEvent['type'], alertId: number, extra: Partial<LiveAlertEvent> = {}): LiveAlertEvent => ({
  type,
  alertId,
  imei: '861111',
  ...extra,
});

describe('applyAlertEvent', () => {
  it('ALERT_NEW adds the alert from the vehicle already on screen and counts it, with no server call', () => {
    const s = applyAlertEvent(fleet(), ev('ALERT_NEW', 98123, { alertType: 'SOS', ts: '2026-12-21T10:00:00Z' }), 5);
    expect(s.alerts.open).toBe(1);
    expect(s.alerts.critical).toBe(1);
    expect(s.alerts.unacknowledged[0]).toEqual({
      id: '98123',
      vehicleId: '7',
      regNo: 'DL01-7',
      type: 'SOS',
      severity: 'critical',
      raisedAt: Date.parse('2026-12-21T10:00:00Z'),
      ackDeadline: Date.parse('2026-12-21T10:00:00Z'),
      acknowledgedAt: null,
      routeName: 'Delhi - Chandigarh MMS',
    });
  });

  it('ignores an alert for a vehicle this user does not see, and a repeat of one already shown', () => {
    const base = fleet();
    expect(applyAlertEvent(base, ev('ALERT_NEW', 1, { imei: '999' }), 0)).toBe(base);
    const once = applyAlertEvent(base, ev('ALERT_NEW', 1), 0);
    expect(applyAlertEvent(once, ev('ALERT_NEW', 1), 0)).toBe(once);
  });

  it('ALERT_ESCALATED for an alert already shown updates its level without counting it again', () => {
    const once = applyAlertEvent(fleet(), ev('ALERT_NEW', 1, { level: 1 }), 0);
    const up = applyAlertEvent(once, ev('ALERT_ESCALATED', 1, { level: 2 }), 0);
    expect(up).not.toBe(once);
    expect(up.alerts.unacknowledged.map(a => [a.id, a.escalationLevel])).toEqual([['1', 2]]);
    expect(up.alerts.open).toBe(once.alerts.open);
    expect(up.alerts.critical).toBe(once.alerts.critical);
    expect(applyAlertEvent(up, ev('ALERT_ESCALATED', 1, { level: 2 }), 0)).toBe(up); // repeat: nothing changes
  });

  it('ALERT_ESCALATED for an alert raised before this page loaded adds it', () => {
    const s = applyAlertEvent(fleet(), ev('ALERT_ESCALATED', 5, { alertType: 'TAMPER', level: 2 }), 0);
    expect(s.alerts.unacknowledged.map(a => a.id)).toEqual(['5']);
  });

  it('ALERT_UPDATED (acknowledged elsewhere) removes it and drops the counts once', () => {
    const base = fleet([alert('1'), alert('2', 'warning')], 5, 3);
    const s = applyAlertEvent(base, ev('ALERT_UPDATED', 1, { acknowledgedBy: 'ops.one' }), 0);
    expect(s.alerts.unacknowledged.map(a => a.id)).toEqual(['2']);
    expect(s.alerts.open).toBe(4);
    expect(s.alerts.critical).toBe(2);
    // a repeat, or the RESOLVED that follows, does not count twice
    expect(applyAlertEvent(s, ev('ALERT_UPDATED', 1), 0)).toBe(s);
    expect(applyAlertEvent(s, ev('ALERT_RESOLVED', 1), 0)).toBe(s);
  });

  it('counts never go below zero and the list keeps Beta\'s bound', () => {
    const base = fleet([alert('1')], 0, 0);
    const s = applyAlertEvent(base, ev('ALERT_RESOLVED', 1), 0);
    expect(s.alerts.open).toBe(0);
    expect(s.alerts.critical).toBe(0);

    const full = fleet(Array.from({ length: MAX_UNACKNOWLEDGED }, (_, i) => alert(String(i + 100))));
    expect(applyAlertEvent(full, ev('ALERT_NEW', 1), 0).alerts.unacknowledged.length).toBe(MAX_UNACKNOWLEDGED);
  });

  it('a warning type is not counted as critical', () => {
    const s = applyAlertEvent(fleet(), ev('ALERT_NEW', 3, { alertType: 'OVER_SPEED' }), 0);
    expect(s.alerts.critical).toBe(0);
    expect(s.alerts.unacknowledged[0].severity).toBe('warning');
  });
});

describe('alert level (escalation)', () => {
  it('a level-2 user does not get a level-1 alert, and gets it once it escalates to level 2', () => {
    const base = fleet();
    expect(applyAlertEvent(base, ev('ALERT_NEW', 1, { level: 1 }), 0, 2)).toBe(base);
    expect(applyAlertEvent(base, ev('ALERT_NEW', 1), 0, 2)).toBe(base); // no level = level 1
    const s = applyAlertEvent(base, ev('ALERT_ESCALATED', 1, { level: 2 }), 0, 2);
    expect(s.alerts.unacknowledged.map(a => [a.id, a.escalationLevel])).toEqual([['1', 2]]);
    expect(s.alerts.open).toBe(1);
  });

  it('a user without a level (0) gets no new or escalated alerts', () => {
    const base = fleet();
    expect(applyAlertEvent(base, ev('ALERT_NEW', 1, { level: 3 }), 0, 0)).toBe(base);
    expect(applyAlertEvent(base, ev('ALERT_ESCALATED', 1, { level: 3 }), 0, 0)).toBe(base);
  });

  it('acknowledged and resolved still close an alert whatever the level', () => {
    const base = fleet([alert('1')]);
    expect(applyAlertEvent(base, ev('ALERT_UPDATED', 1), 0, 3).alerts.unacknowledged).toEqual([]);
    expect(applyAlertEvent(base, ev('ALERT_RESOLVED', 1), 0, 0).alerts.unacknowledged).toEqual([]);
  });

  it('alertVisibleAtLevel', () => {
    expect(alertVisibleAtLevel(undefined, 1)).toBeTrue();
    expect(alertVisibleAtLevel(1, 2)).toBeFalse();
    expect(alertVisibleAtLevel(3, 2)).toBeTrue();
    expect(alertVisibleAtLevel(0, 1)).toBeTrue();
    expect(alertVisibleAtLevel(3, 0)).toBeFalse();
  });
});

describe('applyLocalAcknowledge', () => {
  it('removes the alert the user just acknowledged, and ignores bad ids', () => {
    const base = fleet([alert('1')]);
    expect(applyLocalAcknowledge(base, '1').alerts.unacknowledged).toEqual([]);
    expect(applyLocalAcknowledge(base, 'x')).toBe(base);
  });
});
