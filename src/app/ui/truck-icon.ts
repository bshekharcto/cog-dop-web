declare const google: any;

import { DOP_STATUS_COLORS } from '../data/dop-palette';
import { VehicleStatus } from '../data/dop.models';

/** Truck body colour per status. Offline is grey so that red is left for alerts. */
export const TRUCK_STATUS_COLOR: Record<VehicleStatus, string> = {
  running: DOP_STATUS_COLORS.good.solid,
  idle: '#D97706',
  halted: DOP_STATUS_COLORS.info.solid,
  offline: DOP_STATUS_COLORS.neutral.solid,
};

const darker = (hex: string): string => '#' + [1, 3, 5].map(i => Math.round(parseInt(hex.slice(i, i + 2), 16) * 0.75).toString(16).padStart(2, '0')).join('');

export interface TruckOpts {
  /** Degrees clockwise from north. */
  heading?: number;
  /** Body colour (TRUCK_STATUS_COLOR); omitted = India Post red. */
  status?: string;
  /** Colour of the vibration waves beside a truck with an open alert. */
  alert?: string;
  selected?: boolean;
}

/** Top-down India Post box truck, nose pointing up. An alert shakes it and pulses waves on both sides (SMIL, so it needs a non-optimized marker). */
export function truckSvg(o: TruckOpts = {}): string {
  const [c0, c1, r0, r1, rib] = o.status ? [o.status, darker(o.status), darker(o.status), o.status, darker(darker(o.status))] : ['#C81E1E', '#991B1B', '#A51B1B', '#D93030', '#7F1D1D'];
  const still = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const shake = o.alert && !still ? `<animateTransform attributeName="transform" type="translate" values="0 0;-.8 0;.8 0;0 0" dur=".25s" repeatCount="indefinite"/>` : '';
  // One wave on each side: white underlay so it reads on any map.
  const wave = (d: string, begin: string): string =>
    `<g>${still ? '' : `<animate attributeName="opacity" values="1;.1;1" dur=".9s" begin="${begin}" repeatCount="indefinite"/>`}` +
    `<path d="${d}" stroke="#fff" stroke-width="4.4"/><path d="${d}" stroke="${o.alert}" stroke-width="2.6"/></g>`;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40" width="40" height="40">` +
    `<defs>` +
    `<linearGradient id="r" x1="0" x2="1"><stop offset="0" stop-color="${r0}"/><stop offset=".5" stop-color="${r1}"/><stop offset="1" stop-color="${r0}"/></linearGradient>` +
    `<linearGradient id="c" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c0}"/><stop offset="1" stop-color="${c1}"/></linearGradient>` +
    `<radialGradient id="g"><stop offset=".45" stop-color="#2563EB" stop-opacity=".32"/><stop offset="1" stop-color="#2563EB" stop-opacity="0"/></radialGradient>` +
    `<filter id="b" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="1.3"/></filter>` +
    `</defs>` +
    (o.selected ? `<circle cx="20" cy="20" r="19" fill="url(#g)"/><circle cx="20" cy="20" r="18.6" fill="none" stroke="#111827" stroke-width="1.4"/>` : '') +
    `<g transform="rotate(${Math.round(o.heading ?? 0)} 20 20)">` +
    `<g>${shake}` +
    `<ellipse cx="21.2" cy="21.8" rx="9.6" ry="17.6" fill="#000" opacity=".3" filter="url(#b)"/>` +
    `<rect x="12" y="8" width="1.5" height="2.8" rx=".7" fill="#2B2F38"/><rect x="26.5" y="8" width="1.5" height="2.8" rx=".7" fill="#2B2F38"/>` +
    `<rect x="12.5" y="14.2" width="15" height="22.8" rx="2" fill="url(#r)"/>` +
    `<path d="M14 19h12M14 23.5h12M14 28h12M14 32.5h12" stroke="${rib}" stroke-width=".6" opacity=".35"/>` +
    `<rect x="19.35" y="14.8" width="1.3" height="21.6" rx=".6" fill="#F5B800" opacity=".9"/>` +
    `<rect x="14" y="13" width="12" height="1.9" rx=".5" fill="#1B1114"/>` +
    `<path d="M13.8 13.4V8.6Q14 4.9 20 4.3Q26 4.9 26.2 8.6V13.4Z" fill="url(#c)"/>` +
    `<path d="M15.5 8.9Q20 6.4 24.5 8.9L23.9 11.5Q20 10.3 16.1 11.5Z" fill="#0F172A"/>` +
    `<path d="M16.9 9.2Q19 8.2 20.6 8.5L19.7 9.5Q18 9.3 16.6 9.9Z" fill="#fff" opacity=".28"/>` +
    `<circle cx="15.7" cy="5.6" r=".9" fill="#FFF7C2"/><circle cx="24.3" cy="5.6" r=".9" fill="#FFF7C2"/>` +
    `<rect x="13.2" y="36.2" width="2.4" height="1" rx=".4" fill="#FF3B30"/><rect x="24.4" y="36.2" width="2.4" height="1" rx=".4" fill="#FF3B30"/>` +
    `</g>` +
    (o.alert
      ? `<g fill="none" stroke-linecap="round">${wave('M9 13Q5 20 9 27M31 13Q35 20 31 27', '0s')}${wave('M4.5 8.5Q-.8 20 4.5 31.5M35.5 8.5Q40.8 20 35.5 31.5', '.3s')}</g>`
      : '') +
    `</g>` +
    `</svg>`
  );
}

const cache = new Map<string, any>();

/** A google.maps.Marker icon (rotated per 15° bucket and cached, so 300 trucks stay cheap). */
export function truckIcon(o: TruckOpts = {}, size = 34): any {
  const heading = (Math.round((o.heading ?? 0) / 15) * 15 + 360) % 360;
  const px = Math.round(size * (o.alert ? 1.3 : o.selected ? 1.2 : 1));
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
