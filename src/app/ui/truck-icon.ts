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

/** Top-down India Post red mail truck, nose pointing up. The status dot and rings stay upright when the truck rotates. */
export function truckSvg(o: TruckOpts = {}): string {
  const ring = o.alert ?? (o.selected ? '#1C1F26' : '');
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40" width="40" height="40">` +
    (ring ? `<circle cx="20" cy="20" r="18" fill="${o.selected ? 'rgba(255,255,255,.55)' : 'none'}" stroke="${ring}" stroke-width="2.5"/>` : '') +
    `<g transform="rotate(${Math.round(o.heading ?? 0)} 20 20)" stroke="#6B0A1A" stroke-width="1" stroke-linejoin="round">` +
    `<rect x="11.5" y="8" width="2" height="3.2" rx=".8" fill="#2B2F38" stroke="none"/><rect x="26.5" y="8" width="2" height="3.2" rx=".8" fill="#2B2F38" stroke="none"/>` +
    `<rect x="13" y="15" width="14" height="21" rx="1.6" fill="#C8102E"/>` +
    `<rect x="13" y="24.5" width="14" height="2.2" fill="#F2B705" stroke="none"/>` +
    `<rect x="13.5" y="4.5" width="13" height="11" rx="3.2" fill="#DC1B36"/>` +
    `<rect x="15.5" y="6.8" width="9" height="3.6" rx="1" fill="#1F2937" stroke="none"/>` +
    `</g>` +
    (o.status ? `<circle cx="31.5" cy="32" r="4.6" fill="${o.status}" stroke="#fff" stroke-width="1.6"/>` : '') +
    `</svg>`
  );
}

const cache = new Map<string, any>();

/** A google.maps.Marker icon (rotated per 15° bucket and cached, so 300 trucks stay cheap). */
export function truckIcon(o: TruckOpts = {}, size = 34): any {
  const heading = (Math.round((o.heading ?? 0) / 15) * 15 + 360) % 360;
  const px = o.selected ? size + 8 : size;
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
  return zoom <= 6 ? 14 : zoom <= 9 ? 24 : 32;
}
