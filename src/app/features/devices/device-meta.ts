import { CircleAlert, CircleCheck, CircleMinus, LucideIconData, TriangleAlert } from 'lucide-angular';
import { Tone } from '../../ui';
import { HealthLevel, InstallStatus, TicketStatus } from '../../data/dop.models';
import { CRITICAL_BATTERY_V, LOW_BATTERY_V, MAX_SIGNAL, WEAK_SIGNAL } from '../../data/dop-device-rules';

export const NOT_REPORTED = 'Not reported';

export interface LevelMeta {
  label: string;
  tone: Tone;
  icon: LucideIconData;
}

/** Severity is always icon + word + colour. */
export const LEVEL: Record<HealthLevel, LevelMeta> = {
  ok: { label: 'Healthy', tone: 'good', icon: CircleCheck },
  warning: { label: 'Warning', tone: 'warn', icon: TriangleAlert },
  critical: { label: 'Critical', tone: 'bad', icon: CircleAlert },
  unassigned: { label: 'Not installed', tone: 'neutral', icon: CircleMinus },
};

export const TICKET_STATUS: Record<TicketStatus, { label: string; tone: Tone }> = {
  open: { label: 'Open', tone: 'warn' },
  'with-vendor': { label: 'With vendor', tone: 'info' },
  resolved: { label: 'Resolved', tone: 'good' },
};

export const INSTALL_STAGES: InstallStatus[] = ['requested', 'scheduled', 'installed', 'verified'];
export const INSTALL_STATUS: Record<InstallStatus, { label: string; tone: Tone }> = {
  requested: { label: 'Requested', tone: 'warn' },
  scheduled: { label: 'Visit scheduled', tone: 'info' },
  installed: { label: 'Installed, to verify', tone: 'info' },
  verified: { label: 'Verified', tone: 'good' },
};

/** Internal battery bar runs from 3.0 V (empty) to 4.2 V (full). */
export function batteryPct(v: number): number {
  return Math.max(0, Math.min(100, Math.round(((v - 3.0) / 1.2) * 100)));
}
export function batteryTone(v: number): Tone {
  return v < CRITICAL_BATTERY_V ? 'bad' : v < LOW_BATTERY_V ? 'warn' : 'good';
}
/** 0 to 5 bars for a 0 to 31 network signal. */
export function signalBars(v: number): number {
  return v <= 0 ? 0 : Math.min(5, Math.ceil((v / MAX_SIGNAL) * 5));
}
export function signalTone(v: number): Tone {
  return v < WEAK_SIGNAL ? 'warn' : 'good';
}
