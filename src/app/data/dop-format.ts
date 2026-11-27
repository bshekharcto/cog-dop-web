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
