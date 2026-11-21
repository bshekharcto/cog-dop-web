import { TONE_CLASS, Tone } from '../../../ui';
import { ZoneEventKind, ZoneType } from '../../../data/dashboard.models';
import { DOP_CHART_COLORS, DOP_STATUS_COLORS } from '../../../data/dop-palette';

export const ZONE_TYPE_LABEL: Record<ZoneType, string> = {
  hub: 'Hub',
  restricted: 'Restricted area',
  toll: 'Toll plaza',
  checkpoint: 'Checkpoint',
};

/** Zone colours: hub blue, checkpoint green, toll amber, restricted crimson. The type is always named too. */
export const ZONE_COLOR: Record<ZoneType, string> = {
  hub: DOP_CHART_COLORS[0],
  checkpoint: DOP_STATUS_COLORS.good.solid,
  toll: DOP_STATUS_COLORS.warn.solid,
  restricted: DOP_STATUS_COLORS.bad.solid,
};

export const ZONE_TYPE_TONE: Record<ZoneType, Tone> = { hub: 'info', checkpoint: 'good', toll: 'warn', restricted: 'bad' };

export const EVENT_KIND_LABEL: Record<ZoneEventKind, string> = {
  entered: 'Entered',
  left: 'Left',
  delayed: 'Delayed in zone',
  unauthorised: 'Unauthorised entry',
};

export const EVENT_KIND_TONE: Record<ZoneEventKind, Tone> = { entered: 'neutral', left: 'neutral', delayed: 'warn', unauthorised: 'bad' };

export const SEVERITY_LABEL: Record<string, string> = { critical: 'Critical', warning: 'Warning', info: 'Information' };
export const SEVERITY_TONE: Record<string, Tone> = { critical: 'bad', warning: 'warn', info: 'info' };

/** A status pill as an HTML string, for table cells (colour, dot and word). The text is ours, never user input. */
export function badgeHtml(tone: Tone, text: string): string {
  return `<span class="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${TONE_CLASS[tone]}"><span class="h-1.5 w-1.5 rounded-full bg-current"></span>${text}</span>`;
}

const DAY_TIME = new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false });
const CLOCK = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false });

/** "20 Nov, 14:05" */
export function dayTime(ms: number): string {
  return DAY_TIME.format(ms);
}

/** "14:05" */
export function clock(ms: number): string {
  return CLOCK.format(ms);
}

export function minutes(n: number | null): string {
  return n === null ? '–' : `${n} min`;
}

/** A circle as a polygon ring of [lng, lat] points (the map draws polygons only). */
export function circleRing(lat: number, lng: number, radiusM: number, steps = 48): [number, number][] {
  const dLat = radiusM / 111_320;
  const dLng = radiusM / (111_320 * Math.cos((lat * Math.PI) / 180));
  const ring: [number, number][] = [];
  for (let i = 0; i <= steps; i++) {
    const t = (i / steps) * 2 * Math.PI;
    ring.push([lng + dLng * Math.cos(t), lat + dLat * Math.sin(t)]);
  }
  return ring;
}
