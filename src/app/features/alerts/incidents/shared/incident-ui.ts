import { DestroyRef, Signal, inject, signal } from '@angular/core';
import { Tone } from '../../../../ui';
import { DopFeed } from '../../../../data/dop-feed';
import { IncidentTimers, timerText } from '../../../../data/dop-incident-rules';
import { DopIncident, EscalationLevel, IncidentActionKind, LogKind } from '../../../../data/dop.models';

export { timerText };

/** A signal with the server time that ticks every second (only redraws countdowns, never asks the server). */
export function injectNow(ms = 1000): Signal<number> {
  const feed = inject(DopFeed);
  const now = signal(feed.now());
  const id = setInterval(() => now.set(feed.now()), ms);
  inject(DestroyRef).onDestroy(() => clearInterval(id));
  return now;
}

/** "20 Nov, 14:05" */
export function fmtTime(ms: number): string {
  return new Date(ms).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false });
}

/** "5 h 10 min" or "12 min" from two epochs. */
export function spanText(fromMs: number, toMs: number): string {
  const min = Math.max(0, Math.round((toMs - fromMs) / 60_000));
  const h = Math.floor(min / 60);
  return h > 0 ? `${h} h ${min % 60} min` : `${min} min`;
}

export function levelTone(level: EscalationLevel): Tone {
  return level >= 3 ? 'bad' : level === 2 ? 'warn' : 'info';
}

export function statusOf(i: DopIncident): { text: string; tone: Tone } {
  if (i.status === 'resolved') return { text: 'Resolved', tone: 'good' };
  return i.status === 'open' ? { text: 'Not acknowledged', tone: 'bad' } : { text: 'In progress', tone: 'info' };
}

export function sourceText(i: DopIncident): string {
  return i.source === 'manual' ? 'Logged by hand' : i.source === 'deviation' ? 'Route deviation' : 'Device alert';
}

export function leftText(ms: number): string {
  return ms < 0 ? `${timerText(ms)} late` : `${timerText(ms)} left`;
}

export function nextLevelText(t: IncidentTimers): string {
  if (t.nextLevelInMs === null) return t.closed ? 'Closed' : 'Highest level reached';
  return t.nextLevelInMs <= 0 ? `${t.nextLevelLabel} is due now` : `${t.nextLevelLabel} in ${timerText(t.nextLevelInMs)}`;
}

export function solveBarTone(t: IncidentTimers): Tone {
  return t.pastResolveDeadline || t.usedPct >= 100 ? 'bad' : t.usedPct >= 75 ? 'warn' : 'good';
}

export const ACTION_LABEL: Record<IncidentActionKind, string> = {
  opened: 'Opened',
  acknowledge: 'Acknowledged',
  call: 'Called the driver',
  note: 'Note',
  escalate: 'Escalated',
  vendor: 'Vendor ticket raised',
  resolve: 'Resolved',
};

export const LOG_LABEL: Record<LogKind, string> = {
  note: 'Note',
  issue: 'Issue',
  call: 'Call',
  handover: 'Handover',
  'offline-reason': 'Offline reason',
  'status-review': '30-min review',
};
export const LOG_TONE: Record<LogKind, Tone> = {
  note: 'neutral',
  issue: 'warn',
  call: 'info',
  handover: 'brand',
  'offline-reason': 'bad',
  'status-review': 'good',
};
