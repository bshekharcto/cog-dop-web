import { livePacketsOf, parseAlertEvent, parseFrame } from './boson-live-frames';

const POS = { imei: '111', lat: 28.6, lon: 77.2, speed: 12, heading: 90, ts: '2026-12-21T10:00:00Z', ignition: true, status: 'running' };
const ALERT = { type: 'ALERT_NEW', alert_id: 98123, imei: '111', alert_type: 'SOS', level: 1, lat: 28.6, lon: 77.2, ts: '2026-12-21T10:00:01Z' };

describe('parseFrame', () => {
  it('parses a single position and a batched array of positions', () => {
    expect(parseFrame(JSON.stringify(POS)).updates.length).toBe(1);
    const batch = parseFrame(JSON.stringify([POS, { ...POS, imei: '222' }]));
    expect(batch.updates.map((u) => u.imei)).toEqual(['111', '222']);
    expect(batch.alerts).toEqual([]);
  });

  it('keeps offline announcements as updates', () => {
    const f = parseFrame(JSON.stringify({ type: 'offline', imei: '111', ts: '2026-12-21T09:00:00Z' }));
    expect(f.updates).toEqual([
      { imei: '111', lat: null, lon: null, speed: null, heading: null, ts: '2026-12-21T09:00:00Z', ignition: false, offline: true },
    ]);
  });

  it('never treats an alert event as a position (it has an imei and lat/lon too)', () => {
    const f = parseFrame(JSON.stringify(ALERT));
    expect(f.updates).toEqual([]);
    expect(f.alerts).toEqual([
      { type: 'ALERT_NEW', alertId: 98123, imei: '111', alertType: 'SOS', level: 1, lat: 28.6, lon: 77.2, ts: '2026-12-21T10:00:01Z' },
    ]);
  });

  it('splits a mixed array into positions and alerts', () => {
    const f = parseFrame(JSON.stringify([POS, ALERT, { type: 'ALERT_UPDATED', alert_id: 98123, imei: '111', acknowledged_by: 'ops1' }]));
    expect(f.updates.length).toBe(1);
    expect(f.alerts.map((a) => a.type)).toEqual(['ALERT_NEW', 'ALERT_UPDATED']);
    expect(f.alerts[1].acknowledgedBy).toBe('ops1');
  });

  it('ignores pings and unknown typed messages instead of moving a vehicle', () => {
    expect(parseFrame('{"type":"ping"}')).toEqual({ updates: [], alerts: [] });
    expect(parseFrame(JSON.stringify({ type: 'SOMETHING_NEW', imei: '111', lat: 1, lon: 2 }))).toEqual({ updates: [], alerts: [] });
  });
});

describe('parseAlertEvent', () => {
  it('requires a known type, a positive numeric alert_id and an imei', () => {
    expect(parseAlertEvent({ ...ALERT, type: 'ALERT_BOGUS' })).toBeNull();
    expect(parseAlertEvent({ ...ALERT, alert_id: '98123' })).toBeNull();
    expect(parseAlertEvent({ ...ALERT, alert_id: 0 })).toBeNull();
    expect(parseAlertEvent({ ...ALERT, imei: undefined })).toBeNull();
    expect(parseAlertEvent(null)).toBeNull();
  });

  it('drops optional fields of the wrong type', () => {
    const e = parseAlertEvent({ ...ALERT, level: 'two', lat: 'x', acknowledged_by: 5 });
    expect(e).toEqual({ type: 'ALERT_NEW', alertId: 98123, imei: '111', alertType: 'SOS', lon: 77.2, ts: '2026-12-21T10:00:01Z' });
  });
});

describe('livePacketsOf', () => {
  it('returns every field of a device packet, untouched', () => {
    const frame = JSON.stringify({ imei: '862700084156993', lat: 28.1, lon: 77.2, speed: 40, ts: '2026-12-28T10:00:00Z', ignition: true, status: 'running', extra: 7 });
    const [p] = livePacketsOf(frame);
    expect(p.imei).toBe('862700084156993');
    expect(p.fields['extra']).toBe(7);
    expect(p.fields['status']).toBe('running');
  });

  it('reads an array of packets, and skips pings, alert events and offline notices', () => {
    const frame = JSON.stringify([
      { imei: 'a', lat: 1, lon: 2 },
      { type: 'ping' },
      { type: 'ALERT_NEW', alert_id: 5, imei: 'a' },
      { type: 'offline', imei: 'b', ts: 'x' },
      { imei: 'c', lat: null, lon: null },
    ]);
    expect(livePacketsOf(frame).map(p => p.imei)).toEqual(['a', 'c']);
  });

  it('ignores entries without an imei', () => {
    expect(livePacketsOf(JSON.stringify([{ lat: 1 }, null, 5]))).toEqual([]);
  });
});
