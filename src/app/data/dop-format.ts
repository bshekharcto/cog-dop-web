/** Small text helpers for the DoP screens. */

import { DashPeriod } from './dashboard.models';
import { dopSettings } from './dop-settings';

export function periodLabel(period: DashPeriod, customFrom?: string, customTo?: string): string {
  if (period === 'custom' && customFrom && customTo) {
    const f = new Date(`${customFrom}T00:00:00`);
    const t = new Date(`${customTo}T00:00:00`);
    const fmt = (d: Date) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
    return customFrom === customTo ? fmt(f) : `${fmt(f)} – ${fmt(t)}`;
  }
  return period === 'today' ? 'Today' : period === '7d' ? 'Last 7 days' : 'Last 30 days';
}

/** Within this many minutes of the timetable still counts as on time (Alert Rules setting). */
export const onTimeGraceMin = (): number => dopSettings().onTimeGraceMin;
/** From this many minutes behind, a row is shown as late (Alert Rules setting). */
export const lateMin = (): number => dopSettings().lateMin;

export type DelayTone = 'ok' | 'warn' | 'bad';

export function delayTone(delayMin: number): DelayTone {
  if (delayMin >= lateMin()) return 'bad';
  if (delayMin > onTimeGraceMin()) return 'warn';
  return 'ok';
}

export function durationText(totalMin: number): string {
  const m = Math.abs(Math.round(totalMin));
  const h = Math.floor(m / 60);
  return h > 0 ? `${h} h ${m % 60} min` : `${m} min`;
}

export function delayText(delayMin: number): string {
  if (Math.abs(delayMin) <= onTimeGraceMin()) return 'On time';
  return `${durationText(delayMin)} ${delayMin > 0 ? 'late' : 'early'}`;
}

/** "in 12 min" for the future, "5 min ago" for the past, "now" in between. */
export function relativeText(epoch: number, now: number): string {
  const diffMin = Math.round((epoch - now) / 60_000);
  if (Math.abs(diffMin) < 1) return 'now';
  return diffMin > 0
    ? `in ${durationText(diffMin)}`
    : `${durationText(diffMin)} ago`;
}

export function agoText(epoch: number, now: number): string {
  if (!(epoch > 0)) return 'Never reported'; // 0 = the device has never sent a packet
  const sec = Math.max(0, Math.round((now - epoch) / 1000));
  if (sec < 60) return `${sec} s ago`;
  const min = Math.floor(sec / 60);
  return min < 60 ? `${min} min ago` : `${Math.floor(min / 60)} h ago`;
}

export function countdownText(deadline: number, now: number): string {
  const sec = Math.round((deadline - now) / 1000);
  const s = Math.abs(sec);
  const text = `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  return sec >= 0 ? `${text} left` : `${text} overdue`;
}

/** A readable reason for a failed call. HttpErrorResponse is not an Error, so `e instanceof Error` alone hides the server's reason. */
export function errText(e: unknown): string {
  if (e instanceof Error) return e.message;
  const r = e as { status?: number; error?: { message?: unknown } | string } | null;
  if (!r || typeof r !== 'object') return '';
  const m = typeof r.error === 'object' && r.error ? r.error.message : typeof r.error === 'string' ? r.error : '';
  if (r.status === 403) return 'You do not have permission to do this.';
  if (typeof m === 'string' && m.trim() && r.status && r.status < 500) {
    const t = m.trim().toLowerCase();
    return t.charAt(0).toUpperCase() + t.slice(1) + '.';
  }
  if (r.status === 0) return 'The server could not be reached.';
  if (r.status && r.status >= 500) return `The server had an internal error (HTTP ${r.status}).`;
  return '';
}
