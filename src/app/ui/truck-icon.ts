declare const google: any;

import { VehicleStatus } from '../data/dop.models';

/** Truck body colour per status (Calm Studio). Offline is slate grey so red is reserved for alerts. */
export const TRUCK_STATUS_COLOR: Record<VehicleStatus, string> = {
  running: '#1FA866',
  idle: '#E08A1E',
  halted: '#3474D4',
  offline: '#6B7A8C',
};

/** Hand-tuned 3D shading stops [c0, c1, r0, r1, rib, stripe] matching the original b901e10 truck art. */
const TRUCK_PALETTE: Record<string, readonly [string, string, string, string, string, string]> = {
  '#1FA866': ['#22B56E', '#147A48', '#168A52', '#2CC47B', '#0E5A35', '#E2FCEB'],
  '#E08A1E': ['#E89428', '#B3640B', '#C27210', '#F4A438', '#854806', '#FFF7D6'],
  '#3474D4': ['#3B7EE0', '#204F9C', '#255CB3', '#4D8CE8', '#173B75', '#E0EEFF'],
  '#6B7A8C': ['#748396', '#485566', '#526070', '#8392A5', '#35404D', '#E2E8F0'],
};

const DEFAULT_TRUCK_STOPS = ['#C81E1E', '#991B1B', '#A51B1B', '#D93030', '#7F1D1D', '#F5B800'] as const;

const shade = (hex: string, k: number): string =>
  '#' + [1, 3, 5].map(i => Math.min(255, Math.max(0, Math.round(parseInt(hex.slice(i, i + 2), 16) * k))).toString(16).padStart(2, '0')).join('');

export interface TruckOpts {
  /** Degrees clockwise from north. */
  heading?: number;
  /** Body colour (TRUCK_STATUS_COLOR); omitted = India Post red. */
  status?: string;
  /** Colour of the 4-sided signal arcs around a truck with an open alert. */
  alert?: string;
  /** Shows a soft blue pulse ring around the selected truck (unless it already has alert arcs). */
  selected?: boolean;
}

/** An arc of radius r round the icon centre, 56 degrees wide, centred on `at` (0 = north). */
const arc = (r: number, at: number): string => {
  const point = (deg: number) => `${(20 + r * Math.sin((deg * Math.PI) / 180)).toFixed(1)} ${(20 - r * Math.cos((deg * Math.PI) / 180)).toFixed(1)}`;
  return `M${point(at - 28)}A${r} ${r} 0 0 1 ${point(at + 28)}`;
};

/**
 * Top-down India Post box truck (exact b901e10 geometry), nose pointing up.
 * Alerted trucks show 4-sided pulsing signal arcs (SMIL, needs a non-optimized marker); selected trucks show a soft blue pulse ring.
 */
export function truckSvg(o: TruckOpts = {}): string {
  const stops = o.status
    ? TRUCK_PALETTE[o.status] ?? [shade(o.status, 1.05), shade(o.status, 0.72), shade(o.status, 0.82), o.status, shade(o.status, 0.55), '#FFFFFF']
    : DEFAULT_TRUCK_STOPS;
  const [c0, c1, r0, r1, rib, stripe] = stops;
  const still = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const signal = (r: number, begin: string): string => {
    const d = [0, 90, 180, 270].map(at => arc(r, at)).join('');
    return `<g>${still ? '' : `<animate attributeName="opacity" values="1;.18;1" dur="1.15s" begin="${begin}" repeatCount="indefinite"/>`}` +
      `<path d="${d}" stroke="#fff" stroke-width="4.2" stroke-opacity="0.92"/><path d="${d}" stroke="${o.alert}" stroke-width="2.3"/></g>`;
  };
  const selectedRing = o.selected && !o.alert
    ? still
      ? `<circle cx="20" cy="20" r="18" fill="none" stroke="#2563EB" stroke-width="2" stroke-opacity=".7"/>`
      : `<circle cx="20" cy="20" r="15" fill="none" stroke="#2563EB" stroke-width="2.2">` +
        `<animate attributeName="r" values="15;21" dur="1.6s" repeatCount="indefinite"/>` +
        `<animate attributeName="opacity" values=".75;0" dur="1.6s" repeatCount="indefinite"/>` +
        `</circle><circle cx="20" cy="20" r="15.5" fill="none" stroke="#fff" stroke-width="1.5" stroke-opacity=".7"/>`
    : '';
  // Leave room round the truck for the alert arcs or expanding pulse ring; truckIcon() scales so the truck keeps its size.
  const [box, size] = o.alert ? ['-7 -7 54 54', 54] : o.selected ? ['-3 -3 46 46', 46] : ['0 0 40 40', 40];
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}" width="${size}" height="${size}">` +
    `<defs>` +
    `<linearGradient id="r" x1="0" x2="1"><stop offset="0" stop-color="${r0}"/><stop offset=".5" stop-color="${r1}"/><stop offset="1" stop-color="${r0}"/></linearGradient>` +
    `<linearGradient id="c" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c0}"/><stop offset="1" stop-color="${c1}"/></linearGradient>` +
    `<filter id="b" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="1.3"/></filter>` +
    `</defs>` +
    selectedRing +
    (o.alert ? `<g fill="none" stroke-linecap="round">${signal(20, '0s')}${signal(25, '.35s')}</g>` : '') +
    `<g transform="rotate(${Math.round(o.heading ?? 0)} 20 20)">` +
    `<ellipse cx="21.2" cy="21.8" rx="9.6" ry="17.6" fill="#000" opacity=".3" filter="url(#b)"/>` +
    `<rect x="12" y="8" width="1.5" height="2.8" rx=".7" fill="#2B2F38"/><rect x="26.5" y="8" width="1.5" height="2.8" rx=".7" fill="#2B2F38"/>` +
    `<rect x="12.5" y="14.2" width="15" height="22.8" rx="2" fill="url(#r)"/>` +
    `<path d="M14 19h12M14 23.5h12M14 28h12M14 32.5h12" stroke="${rib}" stroke-width=".6" opacity=".35"/>` +
    `<rect x="19.35" y="14.8" width="1.3" height="21.6" rx=".6" fill="${stripe}" opacity=".9"/>` +
    `<rect x="14" y="13" width="12" height="1.9" rx=".5" fill="#1B1114"/>` +
    `<path d="M13.8 13.4V8.6Q14 4.9 20 4.3Q26 4.9 26.2 8.6V13.4Z" fill="url(#c)"/>` +
    `<path d="M15.5 8.9Q20 6.4 24.5 8.9L23.9 11.5Q20 10.3 16.1 11.5Z" fill="#0F172A"/>` +
    `<path d="M16.9 9.2Q19 8.2 20.6 8.5L19.7 9.5Q18 9.3 16.6 9.9Z" fill="#fff" opacity=".28"/>` +
    `<circle cx="15.7" cy="5.6" r=".9" fill="#FFF7C2"/><circle cx="24.3" cy="5.6" r=".9" fill="#FFF7C2"/>` +
    `<rect x="13.2" y="36.2" width="2.4" height="1" rx=".4" fill="#FF3B30"/><rect x="24.4" y="36.2" width="2.4" height="1" rx=".4" fill="#FF3B30"/>` +
    `</g></svg>`
  );
}

const cache = new Map<string, any>();

/** A google.maps.Marker icon (rotated per 15° bucket and cached, so 300 trucks stay cheap). */
export function truckIcon(o: TruckOpts = {}, size = 34): any {
  const heading = (Math.round((o.heading ?? 0) / 15) * 15 + 360) % 360;
  const pad = o.alert ? 54 / 40 : o.selected ? 46 / 40 : 1;
  const px = Math.round(size * (o.selected ? 1.25 : 1) * pad);
  const key = `${heading}|${o.status ?? ''}|${o.alert ?? ''}|${!!o.selected}|${px}`;
  let icon = cache.get(key);
  if (!icon) {
    icon = {
      url: 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent(truckSvg({ ...o, heading })),
      scaledSize: new google.maps.Size(px, px),
      anchor: new google.maps.Point(px / 2, px / 2),
      labelOrigin: new google.maps.Point(px / 2, px + 6),
    };
    cache.set(key, icon);
  }
  return icon;
}

/** Icon size by map zoom and plotted fleet count: larger when few trucks are shown, compact at 300-truck scale. */
export function truckSizeForZoom(zoom: number, count = 150): number {
  if (count <= 30) return zoom <= 6 ? 26 : zoom <= 9 ? 34 : 42;
  if (count <= 120) return zoom <= 6 ? 20 : zoom <= 9 ? 30 : 40;
  return zoom <= 6 ? 16 : zoom <= 9 ? 28 : 40;
}
