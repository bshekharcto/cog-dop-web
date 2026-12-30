import { ActivitySession, PageTime, SessionStatus } from '../../data/activity.models';

export type Period = 'today' | '7d' | '30d' | '90d' | 'custom';

export const PERIODS: { id: Exclude<Period, 'custom'>; label: string; days: number }[] = [
  { id: 'today', label: 'Today', days: 1 },
  { id: '7d', label: '7 days', days: 7 },
  { id: '30d', label: '30 days', days: 30 },
  { id: '90d', label: '90 days', days: 90 },
];

/** Today's date in India (YYYY-MM-DD), whatever the browser's time zone is: the server cuts days in India time. */
export function istToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

/** `days` days ending today (India time), as YYYY-MM-DD from / to. */
export function periodRange(days: number, now: Date = new Date()): { from: string; to: string } {
  const to = istToday(now);
  const d = new Date(`${to}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - (days - 1));
  return { from: d.toISOString().slice(0, 10), to };
}

/** "1 h 05 min", "5 min 20 s", "45 s", "–" for nothing. */
export function duration(totalSeconds: number | null | undefined): string {
  const s = Math.max(0, Math.round(totalSeconds ?? 0));
  if (s === 0) return '–';
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  if (h > 0) return `${h} h ${String(m).padStart(2, '0')} min`;
  if (m > 0) return r > 0 && m < 10 ? `${m} min ${r} s` : `${m} min`;
  return `${r} s`;
}

/** "29 Dec 2026, 14:15" in India time. */
export function istStamp(iso: string | null | undefined): string {
  if (!iso) return '–';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '–';
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
  }).formatToParts(d);
  const get = (t: string): string => parts.find(p => p.type === t)?.value ?? '';
  return `${get('day')} ${get('month')} ${get('year')}, ${get('hour')}:${get('minute')}`;
}

export const STATUS_LABEL: Record<SessionStatus, string> = { active: 'Active now', 'signed-out': 'Signed out', closed: 'Closed' };

/** "Desktop · macOS · Chrome 131", leaving out what is not known. */
export function deviceText(s: Pick<ActivitySession, 'deviceType' | 'os' | 'browser'>): string {
  return [s.deviceType, s.os, s.browser].filter(Boolean).join(' · ') || '–';
}

export function mapsUrl(s: Pick<ActivitySession, 'lat' | 'lng'>): string | null {
  return s.lat != null && s.lng != null ? `https://www.google.com/maps?q=${s.lat},${s.lng}` : null;
}

/** "28.61390, 77.20900": the position as stored (5 decimals, about 1 m). */
export function latLngText(s: Pick<ActivitySession, 'lat' | 'lng'>): string {
  return s.lat != null && s.lng != null ? `${s.lat.toFixed(5)}, ${s.lng.toFixed(5)}` : '–';
}

/**
 * "Bhopal, Madhya Pradesh, India" when the server knows the place; otherwise the coordinates. A part repeated by the
 * next one is left out ("Delhi, Delhi, India" becomes "Delhi, India").
 */
export function placeText(s: Pick<ActivitySession, 'lat' | 'lng' | 'city' | 'state' | 'country'>): string {
  const parts: string[] = [];
  for (const p of [s.city, s.state, s.country]) {
    const v = (p ?? '').trim();
    if (v && v.toLowerCase() !== (parts[parts.length - 1] ?? '').toLowerCase()) parts.push(v);
  }
  return parts.length ? parts.join(', ') : latLngText(s);
}

/** Share of the whole, as a whole percent. */
export function share(part: number, total: number): number {
  return total > 0 ? Math.round((part / total) * 100) : 0;
}

/** Whether a session matches the text typed in the search box (name, user name, role, IP, page, device). */
export function matchesSearch(s: ActivitySession, q: string): boolean {
  const needle = q.trim().toLowerCase();
  if (!needle) return true;
  return [s.fullName, s.userName, s.role, s.ip, s.currentPage, s.app, deviceText(s)].some(v => (v ?? '').toLowerCase().includes(needle));
}

/** "29 Dec" for a YYYY-MM-DD day. */
export function dayText(day: string): string {
  const d = new Date(`${day}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return day;
  return new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: '2-digit', month: 'short' }).format(d);
}

/** A role as shown: "ROOT" becomes "Root"; names with mixed case ("SiteSupervisor") are left as they are. */
export function roleText(role: string | null | undefined): string {
  const r = (role ?? '').trim();
  if (!r) return 'Unknown';
  return r === r.toUpperCase() ? r[0] + r.slice(1).toLowerCase() : r;
}

/** The screens of one sign-in, the one open longest first, each with its share of the sign-in's screen time. */
export function pageShares(pages: PageTime[]): (PageTime & { pct: number })[] {
  const total = pages.reduce((n, p) => n + p.seconds, 0);
  return [...pages].sort((a, b) => b.seconds - a.seconds).map(p => ({ ...p, pct: share(p.seconds, total) }));
}

/** "Mobile", "Tablet" or "Desktop": which icon a device gets. */
export function deviceKind(deviceType: string | null | undefined): 'mobile' | 'tablet' | 'desktop' {
  const t = (deviceType ?? '').toLowerCase();
  return t === 'mobile' ? 'mobile' : t === 'tablet' ? 'tablet' : 'desktop';
}

export interface RoleGroup {
  role: string;
  users: { id: number; name: string; signIns: number }[];
  signIns: number;
}

/** Roles with the users who signed in under each (from the per-user totals), in alphabetical order. */
export function roleGroups(users: { userId: number; userName: string; fullName: string; role: string | null; signIns: number }[]): RoleGroup[] {
  const by = new Map<string, RoleGroup>();
  for (const u of users) {
    const role = roleText(u.role);
    const g = by.get(role) ?? { role, users: [], signIns: 0 };
    g.users.push({ id: u.userId, name: u.fullName || u.userName, signIns: u.signIns });
    g.signIns += u.signIns;
    by.set(role, g);
  }
  return [...by.values()]
    .map(g => ({ ...g, users: g.users.sort((a, b) => a.name.localeCompare(b.name)) }))
    .sort((a, b) => a.role.localeCompare(b.role));
}

/** Sign-ins of one user, newest first as loaded. */
export function sessionsOfUser(sessions: ActivitySession[], userId: number): ActivitySession[] {
  return sessions.filter(s => s.userId === userId);
}

/** Sign-ins from one IP address. */
export function sessionsOfIp(sessions: ActivitySession[], ip: string): ActivitySession[] {
  return sessions.filter(s => (s.ip ?? '') === ip);
}

/** Module time added up over several sign-ins, the module open longest first, with its share. */
export function mergedShares(sessions: ActivitySession[]): (PageTime & { pct: number })[] {
  const by = new Map<string, PageTime>();
  for (const s of sessions) {
    for (const p of s.pages) {
      const cur = by.get(p.page) ?? { page: p.page, seconds: 0, visits: 0 };
      by.set(p.page, { page: p.page, seconds: cur.seconds + p.seconds, visits: cur.visits + p.visits });
    }
  }
  return pageShares([...by.values()]);
}

export interface PersonRow {
  userId: number;
  fullName: string;
  userName: string;
  role: string | null;
  signIns: number;
  seconds: number;
  visits: number;
  lastSeenAt: string;
  devices: string;
}

/** Who spent time in one module (a person per row, the most time first). */
export function usersOfModule(sessions: ActivitySession[], page: string): PersonRow[] {
  const rows = new Map<number, PersonRow>();
  for (const s of sessions) {
    const p = s.pages.find(x => x.page === page);
    if (!p) continue;
    const r = rows.get(s.userId) ?? person(s);
    r.signIns += 1;
    r.seconds += p.seconds;
    r.visits += p.visits;
    rows.set(s.userId, r);
  }
  return [...rows.values()].sort((a, b) => b.seconds - a.seconds);
}

/** Who signed in from one IP address (a person per row, the most sign-ins first). */
export function usersOfIp(sessions: ActivitySession[], ip: string): PersonRow[] {
  const rows = new Map<number, PersonRow>();
  const devices = new Map<number, Set<string>>();
  for (const s of sessionsOfIp(sessions, ip)) {
    const r = rows.get(s.userId) ?? person(s);
    r.signIns += 1;
    r.seconds += s.pageSeconds;
    if (s.lastSeenAt > r.lastSeenAt) r.lastSeenAt = s.lastSeenAt;
    rows.set(s.userId, r);
    const d = devices.get(s.userId) ?? new Set<string>();
    d.add(deviceText(s));
    devices.set(s.userId, d);
  }
  for (const [id, r] of rows) r.devices = [...(devices.get(id) ?? [])].join(', ');
  return [...rows.values()].sort((a, b) => b.signIns - a.signIns);
}

function person(s: ActivitySession): PersonRow {
  return { userId: s.userId, fullName: s.fullName, userName: s.userName, role: s.role, signIns: 0, seconds: 0, visits: 0, lastSeenAt: s.lastSeenAt, devices: '' };
}
