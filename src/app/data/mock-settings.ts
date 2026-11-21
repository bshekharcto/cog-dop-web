import { Page, PageQuery } from './dop.models';
import { policyFor } from './dop-incident-rules';
import {
  AUDIT_ACTION_LABEL,
  AuditAction,
  AuditEntry,
  AuditList,
  AuditQuery,
  ConsentList,
  ConsentQuery,
  ConsentRecord,
  ConsentStatus,
  DataRequest,
  DeliveryChannels,
  DeliveryLevel,
  DeliveryRules,
  PrivacySettings,
} from './settings.models';

/**
 * Sample data of the Configurator screens (audit log, privacy and consent, alert delivery).
 * Nothing here is real: the real server writes the audit log itself and nobody can change it.
 * Settings, consents and delivery rules are kept in this browser only (localStorage).
 */

const DAY = 86_400_000;

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

function load<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (raw) return JSON.parse(raw) as T;
  } catch {
    /* use the fallback */
  }
  return fallback;
}

function save(key: string, v: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(v));
  } catch {
    /* the change lasts until the page is reloaded */
  }
}

function slice<T>(rows: T[], q: PageQuery): Page<T> {
  const size = Math.max(1, Math.min(100, q.size));
  const page = Math.max(0, q.page);
  return { rows: rows.slice(page * size, page * size + size), total: rows.length, page, size };
}

// ---- audit log ---------------------------------------------------------------------------------

const AUDIT_USERS: { user: string; role: string }[] = [
  { user: 'admin.hq', role: 'Administrator' },
  { user: 'r.sharma', role: 'HQ' },
  { user: 'a.deshmukh', role: 'Circle' },
  { user: 's.venkatesh', role: 'Division' },
  { user: 'p.nair', role: 'MMS in-charge' },
  { user: 'm.iyer', role: 'Floor manager' },
  { user: 'ops.delhi1', role: 'Operator' },
  { user: 'ops.mumbai2', role: 'Operator' },
  { user: 'k.joshi', role: 'Floor manager' },
  { user: 'ops.chennai1', role: 'Operator' },
];

const ACTION_ROLES: Partial<Record<AuditAction, string[]>> = {
  'change-alert-rule': ['Administrator', 'HQ'],
  'privacy-change': ['Administrator'],
  'user-create': ['Administrator'],
  'user-edit': ['Administrator'],
  'user-delete': ['Administrator'],
  'role-create': ['Administrator'],
  'role-edit': ['Administrator'],
  'role-delete': ['Administrator'],
  'run-mis': ['Administrator', 'HQ', 'Circle', 'Division'],
  'export-report': ['Administrator', 'HQ', 'Circle', 'Division', 'MMS in-charge'],
  'resolve-incident': ['Floor manager', 'MMS in-charge', 'Circle'],
};

const ACTION_WEIGHT: [AuditAction, number][] = [
  ['login', 18], ['logout', 14], ['failed-login', 3], ['ack-alert', 22], ['resolve-incident', 8], ['raise-ticket', 5],
  ['close-ticket', 4], ['change-alert-rule', 2], ['export-report', 7], ['user-create', 1], ['user-edit', 2], ['user-delete', 1],
  ['role-create', 1], ['role-edit', 1], ['role-delete', 1], ['privacy-change', 1], ['run-mis', 4],
];

const REGS = ['DL01 AB 1234', 'MH14 ZA 2209', 'KA05 QR 7781', 'DL01 XY 4410', 'TN09 CD 5521', 'UP32 KL 9083', 'GJ01 MN 3345', 'WB02 PQ 6610'];
const REPORTS = ['Trip delay report', 'Over-speed report', 'Device health report', 'Hub dwell report', 'SLA report'];
const MIS = ['Weekly circle summary', 'Monthly fleet MIS', 'Vendor SLA pack'];
const SOURCES = ['10.20.x.x · Chrome', '10.20.x.x · Edge', '10.31.x.x · Chrome', '10.44.x.x · Firefox', '172.16.x.x · Chrome'];

function objectOf(a: AuditAction, h: number): string {
  const reg = REGS[h % REGS.length];
  const inc = 20000 + (h % 900);
  switch (a) {
    case 'login':
    case 'logout':
    case 'failed-login':
      return 'Portal sign-in';
    case 'ack-alert':
      return `alert on vehicle ${reg}`;
    case 'resolve-incident':
      return `incident INC-${inc}`;
    case 'raise-ticket':
    case 'close-ticket':
      return `ticket VT-${1000 + (h % 60)} (${reg})`;
    case 'change-alert-rule':
      return ['rule: speed limit', 'rule: long stoppage', 'rule: device offline after'][h % 3];
    case 'export-report':
      return REPORTS[h % REPORTS.length];
    case 'user-create':
    case 'user-edit':
    case 'user-delete':
      return `user ${['k.joshi', 'h.rao', 'a.gupta', 'ops.pune1'][h % 4]}`;
    case 'role-create':
    case 'role-edit':
    case 'role-delete':
      return `role ${['Division viewer', 'Auditor', 'Hub supervisor'][h % 3]}`;
    case 'privacy-change':
      return ['driver phone masking', 'retention of driver name', 'anonymise after months'][h % 3];
    case 'run-mis':
      return `MIS template: ${MIS[h % MIS.length]}`;
  }
}

/** About 460 sample entries over the last 30 days, newest first. The same on every call within a day. */
function buildAudit(): AuditEntry[] {
  const dayStart = new Date();
  dayStart.setHours(0, 0, 0, 0);
  const total = ACTION_WEIGHT.reduce((a, [, w]) => a + w, 0);
  const out: AuditEntry[] = [];
  for (let i = 0; i < 1100; i++) {
    const h = hash(`audit:${i}`);
    let pick = h % total;
    let action: AuditAction = 'login';
    for (const [a, w] of ACTION_WEIGHT) {
      if (pick < w) {
        action = a;
        break;
      }
      pick -= w;
    }
    // every action type appears at least a few times, spread over the month
    if (i >= 330 && i < 330 + ACTION_WEIGHT.length * 8) action = ACTION_WEIGHT[(i - 330) % ACTION_WEIGHT.length][0];
    const allowed = ACTION_ROLES[action];
    const pool = AUDIT_USERS.filter(u => !allowed || allowed.includes(u.role));
    const who = pool[hash(`u:${i}`) % pool.length];
    // the first 30 entries are spread one per day, so no day is ever short; today's entries fall before the current time
    const day = i < 330 ? i % 30 : hash(`d:${i}`) % 30;
    const minuteOfDay = 6 * 60 + (hash(`m:${i}`) % (15 * 60));
    const nowMin = Math.max(30, Math.floor((Date.now() - dayStart.getTime()) / 60_000));
    const minute = day === 0 ? Math.floor((minuteOfDay / 1440) * nowMin) : minuteOfDay;
    const at = dayStart.getTime() - day * DAY + minute * 60_000;
    if (at > Date.now()) continue;
    const unknown = action === 'failed-login' && hash(`f:${i}`) % 2 === 1;
    const denied = action === 'failed-login' || hash(`r:${i}`) % 25 === 0;
    out.push({
      id: `AU-${100000 + i}`,
      at,
      user: unknown ? 'unknown user' : who.user,
      role: unknown ? '-' : who.role,
      action,
      object: objectOf(action, h),
      result: denied ? 'denied' : 'success',
      source: SOURCES[hash(`s:${i}`) % SOURCES.length],
    });
  }
  return out.sort((a, b) => b.at - a.at);
}

let auditCache: { day: number; rows: AuditEntry[] } | null = null;

export function mockAudit(q: AuditQuery): AuditList {
  const day = Math.floor(Date.now() / DAY);
  if (!auditCache || auditCache.day !== day) auditCache = { day, rows: buildAudit() };
  const all = auditCache.rows;
  const from = q.from ? new Date(q.from + 'T00:00:00').getTime() : -Infinity;
  const to = q.to ? new Date(q.to + 'T00:00:00').getTime() + DAY : Infinity;
  const w = q.q.trim().toLowerCase();
  const rows = all.filter(
    r =>
      r.at >= from &&
      r.at < to &&
      (!q.user || r.user === q.user) &&
      (!q.action || r.action === q.action) &&
      (!q.result || r.result === q.result) &&
      (!w || [r.user, r.role, AUDIT_ACTION_LABEL[r.action], r.object, r.source].join(' ').toLowerCase().includes(w))
  );
  return { ...slice(rows, q), users: [...new Set(all.map(r => r.user))].sort() };
}

// ---- privacy and consent ---------------------------------------------------------------------------

const PRIVACY_KEY = 'dop.privacy';
const CONSENT_KEY = 'dop.consents.v2';

export const DEFAULT_PRIVACY: PrivacySettings = {
  items: [
    { key: 'name', label: 'Driver name', purpose: 'Shown on trips and incidents so the control room knows who is driving', retentionMonths: 36 },
    { key: 'id', label: 'Driver ID', purpose: 'Links the driver to the India Post duty roster (IT 2.0)', retentionMonths: 36 },
    { key: 'phone', label: 'Driver phone number', purpose: 'Call the driver when an alert needs a response', retentionMonths: 12 },
    { key: 'licence', label: 'Driver licence number', purpose: 'Check that the driver is licensed for the vehicle', retentionMonths: 12 },
    { key: 'position', label: 'Vehicle position linked to a driver', purpose: 'Trip replay, delay and incident review', retentionMonths: 3 },
  ],
  maskDriverPhone: true,
  driverIdInsteadOfName: false,
  anonymiseOld: true,
  anonymiseAfterMonths: 12,
};

export function mockPrivacy(): PrivacySettings {
  const s = load<Partial<PrivacySettings>>(PRIVACY_KEY, {});
  const items = DEFAULT_PRIVACY.items.map(d => ({ ...d, ...(s.items?.find(i => i.key === d.key) ?? {}) }));
  return { ...DEFAULT_PRIVACY, ...s, items };
}

export function mockSavePrivacy(s: PrivacySettings): PrivacySettings {
  const months = (n: unknown): number => Math.min(120, Math.max(1, Math.round(Number(n) || 1)));
  const clean: PrivacySettings = {
    ...s,
    items: s.items.map(i => ({ ...i, retentionMonths: months(i.retentionMonths) })),
    anonymiseAfterMonths: months(s.anonymiseAfterMonths),
  };
  save(PRIVACY_KEY, clean);
  return clean;
}

const FIRST = ['Ramesh', 'Suresh', 'Mohan', 'Anil', 'Vijay', 'Sanjay', 'Rakesh', 'Dinesh', 'Ganesh', 'Prakash', 'Manoj', 'Ajay', 'Deepak', 'Naresh', 'Kiran', 'Sunil'];
const LAST = ['Kumar', 'Singh', 'Yadav', 'Patil', 'Nair', 'Reddy', 'Sharma', 'Khan', 'Das', 'Gupta'];
const HOW = ['Signed form at the hub', 'Told on first duty, noted by the MMS in-charge', 'Recorded in the portal by the circle office'];

function sampleConsents(): ConsentRecord[] {
  const base = new Date();
  base.setHours(0, 0, 0, 0);
  return Array.from({ length: 48 }, (_, n) => {
    const h = hash(`consent:${n}`);
    const r = n % 8;
    const status: ConsentStatus = r < 4 ? 'given' : r < 6 ? 'pending' : 'withdrawn';
    const date = status === 'pending' ? '' : new Date(base.getTime() - (5 + (h % 150)) * DAY).toLocaleDateString('en-CA');
    return {
      id: `DRV-${2000 + n}`,
      driverName: `${FIRST[n % FIRST.length]} ${LAST[(n * 7) % LAST.length]}`,
      driverId: `DRV-${2000 + n}`,
      status,
      date,
      how: status === 'pending' ? 'Not collected yet' : HOW[h % HOW.length],
    };
  });
}

function allConsents(): ConsentRecord[] {
  const stored = load<ConsentRecord[] | null>(CONSENT_KEY, null);
  return Array.isArray(stored) && stored.length ? stored : sampleConsents();
}

export function mockConsents(q: ConsentQuery): ConsentList {
  const all = allConsents();
  const w = q.q.trim().toLowerCase();
  const rows = all.filter(c => (!q.status || c.status === q.status) && (!w || `${c.driverName} ${c.driverId}`.toLowerCase().includes(w)));
  const count = (s: ConsentStatus): number => all.filter(c => c.status === s).length;
  return { ...slice(rows, q), counts: { given: count('given'), withdrawn: count('withdrawn'), pending: count('pending') } };
}

export function mockRecordConsent(id: string, status: 'given' | 'withdrawn'): ConsentRecord {
  const all = allConsents();
  const rec = all.find(c => c.id === id);
  if (!rec) throw new Error('This driver is not in the register.');
  rec.status = status;
  rec.date = new Date().toLocaleDateString('en-CA');
  rec.how = status === 'given' ? 'Recorded in the portal' : 'Withdrawn, recorded in the portal';
  save(CONSENT_KEY, all);
  return { ...rec };
}

export function mockDataRequests(): DataRequest[] {
  return [
    { id: 'DR-301', type: 'access', who: 'Driver DRV-2004', raisedOn: '2026-11-12', status: 'in progress', note: 'Wants a copy of the trips linked to his name' },
    { id: 'DR-302', type: 'erasure', who: 'Driver DRV-2011', raisedOn: '2026-11-05', status: 'open', note: 'Left the contractor; asks to remove phone and licence number' },
    { id: 'DR-298', type: 'access', who: 'Driver DRV-2019', raisedOn: '2026-10-22', status: 'done', note: 'Copy of data given on 24 Oct' },
    { id: 'DR-303', type: 'access', who: 'Driver DRV-2027', raisedOn: '2026-11-15', status: 'open', note: 'Asks which trips and alerts are linked to his licence number' },
    { id: 'DR-304', type: 'erasure', who: 'Driver DRV-2033', raisedOn: '2026-11-16', status: 'in progress', note: 'Left the contractor; erase phone number and photo' },
    { id: 'DR-299', type: 'erasure', who: 'Driver DRV-2008', raisedOn: '2026-10-28', status: 'done', note: 'Phone number and licence number removed on 30 Oct' },
  ];
}

// ---- alert delivery -------------------------------------------------------------------------------------

const DELIVERY_KEY = 'dop.deliveryRules';

function defaultChannels(level: DeliveryLevel): DeliveryChannels {
  return { sms: true, whatsapp: false, email: level > 1 };
}

export function defaultDelivery(): DeliveryRules {
  const channels: DeliveryRules['channels'] = { 1: defaultChannels(1), 2: defaultChannels(2), 3: defaultChannels(3) };
  const p = policyFor('ROUTE_DEVIATION');
  return {
    channels,
    // names, mobile numbers and email addresses are added at go-live
    recipients: { 1: [], 2: [], 3: [] },
    level2AfterMin: p.l2AfterMin,
    level3AfterMin: p.l3AfterMin,
  };
}

export function mockDelivery(): DeliveryRules {
  const d = defaultDelivery();
  const s = load<Partial<DeliveryRules>>(DELIVERY_KEY, {});
  // an older saved shape (channels by alert group) is ignored: only one set per level is kept now
  const sc = s.channels as Partial<DeliveryRules['channels']> | undefined;
  const levelShape = !!sc && [1, 2, 3].every(l => typeof (sc as Record<number, DeliveryChannels | undefined>)[l]?.sms === 'boolean');
  return {
    channels: levelShape ? (sc as DeliveryRules['channels']) : d.channels,
    recipients: { ...d.recipients, ...(s.recipients ?? {}) },
    level2AfterMin: s.level2AfterMin ?? d.level2AfterMin,
    level3AfterMin: s.level3AfterMin ?? d.level3AfterMin,
  };
}

export function mockSaveDelivery(r: DeliveryRules): DeliveryRules {
  if (!(r.level2AfterMin >= 1) || !(r.level3AfterMin > r.level2AfterMin)) {
    throw new Error('Level 3 must come after level 2.');
  }
  save(DELIVERY_KEY, r);
  return mockDelivery();
}
