declare const google: any;

import { VehicleStatus } from '../data/dop.models';

/** Truck body colour per status. Offline is grey so that red is left for alerts. */
export const TRUCK_STATUS_COLOR: Record<VehicleStatus, string> = {
  running: '#22C55E',
  idle: '#F59E0B',
  halted: '#3B82F6',
  offline: '#9CA3AF',
};

const shade = (hex: string, k: number): string => '#' + [1, 3, 5].map(i => Math.round(parseInt(hex.slice(i, i + 2), 16) * k).toString(16).padStart(2, '0')).join('');

export interface TruckOpts {
  /** Degrees clockwise from north. */
  heading?: number;
  /** Body colour (TRUCK_STATUS_COLOR); omitted = India Post red. */
  status?: string;
  /** Colour of the signal arcs around a truck with an open alert. */
  alert?: string;
  selected?: boolean;
}

/** An arc of radius r round the icon centre, 56 degrees wide, centred on `at` (0 = north). */
const arc = (r: number, at: number): string => {
  const point = (deg: number) => `${(20 + r * Math.sin((deg * Math.PI) / 180)).toFixed(1)} ${(20 - r * Math.cos((deg * Math.PI) / 180)).toFixed(1)}`;
  return `M${point(at - 28)}A${r} ${r} 0 0 1 ${point(at + 28)}`;
};

/**
 * Top-down India Post box truck, nose pointing up, with a light outline so it reads on map and satellite.
 * An alert pulses signal arcs on all four sides (SMIL, so it needs a non-optimized marker); the truck itself stays still.
 */
export function truckSvg(o: TruckOpts = {}): string {
  const body = o.status ?? '#D93030';
  const edge = shade(body, 0.86);
  const cab = shade(body, 0.78);
  const still = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const signal = (r: number, begin: string): string => {
    const d = [0, 90, 180, 270].map(at => arc(r, at)).join('');
    return `<g>${still ? '' : `<animate attributeName="opacity" values="1;.15;1" dur="1.1s" begin="${begin}" repeatCount="indefinite"/>`}` +
      `<path d="${d}" stroke="#fff" stroke-width="4.4"/><path d="${d}" stroke="${o.alert}" stroke-width="2.4"/></g>`;
  };
  const outline = 'M13.8 14V8.6Q14 4.9 20 4.3Q26 4.9 26.2 8.6V14Z';
  const halo = o.selected ? '#111827' : '#fff';
  // An alerted icon needs room round the truck for the arcs; truckIcon() scales it so the truck keeps its size.
  const [box, size] = o.alert ? ['-7 -7 54 54', 54] : ['0 0 40 40', 40];
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}" width="${size}" height="${size}">` +
    (o.alert ? `<g fill="none" stroke-linecap="round">${signal(20, '0s')}${signal(25, '.35s')}</g>` : '') +
    `<g transform="rotate(${Math.round(o.heading ?? 0)} 20 20)">` +
    `<g fill="${halo}" stroke="${halo}" stroke-width="3" stroke-linejoin="round"><path d="${outline}"/><rect x="12.5" y="13.4" width="15" height="23.6" rx="2"/></g>` +
    `<rect x="12" y="8" width="1.5" height="2.8" rx=".7" fill="#2B2F38"/><rect x="26.5" y="8" width="1.5" height="2.8" rx=".7" fill="#2B2F38"/>` +
    `<rect x="12.5" y="14.2" width="15" height="22.8" rx="2" fill="${edge}"/>` +
    `<rect x="14.2" y="14.2" width="11.6" height="22.8" fill="${body}"/>` +
    `<rect x="19.1" y="15.6" width="1.8" height="19.8" rx=".9" fill="#fff" opacity=".6"/>` +
    `<rect x="14" y="13" width="12" height="1.9" rx=".5" fill="#1F2937"/>` +
    `<path d="M13.8 13.4V8.6Q14 4.9 20 4.3Q26 4.9 26.2 8.6V13.4Z" fill="${cab}"/>` +
    `<path d="M15.5 8.9Q20 6.4 24.5 8.9L23.9 11.5Q20 10.3 16.1 11.5Z" fill="#1F2937"/>` +
    `<circle cx="15.7" cy="5.9" r=".9" fill="#FFF7C2"/><circle cx="24.3" cy="5.9" r=".9" fill="#FFF7C2"/>` +
    `</g></svg>`
  );
}

const cache = new Map<string, any>();

/** A google.maps.Marker icon (rotated per 15° bucket and cached, so 300 trucks stay cheap). */
export function truckIcon(o: TruckOpts = {}, size = 34): any {
  const heading = (Math.round((o.heading ?? 0) / 15) * 15 + 360) % 360;
  const px = Math.round(size * (o.selected ? 1.25 : 1) * (o.alert ? 54 / 40 : 1));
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

/** Icon size by map zoom: small at national scale so 300 trucks do not smother the map, full size up close. */
export function truckSizeForZoom(zoom: number): number {
  return zoom <= 6 ? 16 : zoom <= 9 ? 28 : 40;
}
