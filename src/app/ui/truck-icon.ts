declare const google: any;

export interface TruckOpts {
  /** Degrees clockwise from north. */
  heading?: number;
  /** Status dot colour (running / idle / halted / offline); omitted = no dot. */
  status?: string;
  /** Ring colour that highlights an alert. */
  alert?: string;
  selected?: boolean;
}

/** Top-down India Post box truck, nose pointing up. The status dot and rings stay upright when the truck rotates. */
export function truckSvg(o: TruckOpts = {}): string {
  const ring = o.alert ?? '';
  // Selected truck turns green; the rest stay India Post red.
  const [c0, c1, r0, r1, rib, glow] = o.selected ? ['#22C55E', '#15803D', '#15803D', '#22C55E', '#14532D', '#22C55E'] : ['#C81E1E', '#991B1B', '#A51B1B', '#D93030', '#7F1D1D', '#2563EB'];
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40" width="40" height="40">` +
    `<defs>` +
    `<linearGradient id="r" x1="0" x2="1"><stop offset="0" stop-color="${r0}"/><stop offset=".5" stop-color="${r1}"/><stop offset="1" stop-color="${r0}"/></linearGradient>` +
    `<linearGradient id="c" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c0}"/><stop offset="1" stop-color="${c1}"/></linearGradient>` +
    `<radialGradient id="g"><stop offset=".45" stop-color="${glow}" stop-opacity=".32"/><stop offset="1" stop-color="${glow}" stop-opacity="0"/></radialGradient>` +
    `<filter id="b" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="1.3"/></filter>` +
    `</defs>` +
    (o.selected ? `<circle cx="20" cy="20" r="19" fill="url(#g)"/>` : '') +
    (ring ? `<circle cx="20" cy="20" r="19" fill="none" stroke="${ring}" stroke-width="2.2"/>` : '') +
    `<g transform="rotate(${Math.round(o.heading ?? 0)} 20 20)">` +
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
    (o.status ? `<circle cx="31" cy="31.5" r="4" fill="#fff" opacity=".35"/><circle cx="31" cy="31.5" r="2.7" fill="${o.status}" stroke="#fff" stroke-width="1"/>` : '') +
    `</svg>`
  );
}

const cache = new Map<string, any>();

/** A google.maps.Marker icon (rotated per 15° bucket and cached, so 300 trucks stay cheap). */
export function truckIcon(o: TruckOpts = {}, size = 34): any {
  const heading = (Math.round((o.heading ?? 0) / 15) * 15 + 360) % 360;
  const px = o.selected ? Math.round(size * 1.2) : size;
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
