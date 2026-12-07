export type MapType = 'roadmap' | 'hybrid';

/** Ola / Rapido-style canvas: no POI or transit clutter, quiet roads, so routes, hubs and vehicles stand out. Needs a map WITHOUT a cloud mapId (Google ignores `styles` otherwise). */
export const CLEAN_MAP_STYLES: any[] = [
  { featureType: 'poi', stylers: [{ visibility: 'off' }] },
  { featureType: 'transit', stylers: [{ visibility: 'off' }] },
  { featureType: 'administrative.land_parcel', stylers: [{ visibility: 'off' }] },
  { featureType: 'administrative.neighborhood', elementType: 'labels', stylers: [{ visibility: 'off' }] },
  { featureType: 'landscape', elementType: 'geometry', stylers: [{ color: '#f4f6f8' }] },
  { featureType: 'landscape.man_made', elementType: 'geometry', stylers: [{ color: '#eef1f5' }] },
  { featureType: 'poi.park', elementType: 'geometry', stylers: [{ color: '#e8f3ea' }] },
  { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#dbeafe' }] },
  { featureType: 'water', elementType: 'labels', stylers: [{ visibility: 'off' }] },
  { featureType: 'road.local', elementType: 'geometry', stylers: [{ color: '#ffffff' }] },
  { featureType: 'road.arterial', elementType: 'geometry.fill', stylers: [{ color: '#ffffff' }] },
  { featureType: 'road.arterial', elementType: 'geometry.stroke', stylers: [{ color: '#e2e8f0' }] },
  { featureType: 'road.highway', elementType: 'geometry.fill', stylers: [{ color: '#e6eaf0' }] },
  { featureType: 'road.highway', elementType: 'geometry.stroke', stylers: [{ color: '#cbd5e1' }] },
  { featureType: 'road.highway.controlled_access', elementType: 'geometry.fill', stylers: [{ color: '#dde3ec' }] },
  { featureType: 'road', elementType: 'labels.icon', stylers: [{ visibility: 'off' }] },
  { featureType: 'road.local', elementType: 'labels', stylers: [{ visibility: 'off' }] },
  { elementType: 'labels.text.fill', stylers: [{ color: '#64748b' }] },
  { elementType: 'labels.text.stroke', stylers: [{ color: '#ffffff' }, { weight: 3 }] },
];

/** Hybrid: real imagery with no road overlay, no POI/transit, and dark place names with a crisp white halo. */
export const SATELLITE_MAP_STYLES: any[] = [
  { featureType: 'poi', stylers: [{ visibility: 'off' }] },
  { featureType: 'transit', stylers: [{ visibility: 'off' }] },
  { featureType: 'road', elementType: 'geometry', stylers: [{ visibility: 'off' }] },
  { featureType: 'road.local', elementType: 'labels', stylers: [{ visibility: 'off' }] },
  { featureType: 'road', elementType: 'labels.icon', stylers: [{ visibility: 'off' }] },
  { featureType: 'administrative.land_parcel', stylers: [{ visibility: 'off' }] },
  { elementType: 'labels.text.fill', stylers: [{ color: '#111827' }] },
  { elementType: 'labels.text.stroke', stylers: [{ color: '#ffffff' }, { weight: 2.5 }] },
];

/** Map: the clean roadmap. Satellite: hybrid with its own, lighter styles. */
export function mapViewOptions(type: MapType): { mapTypeId: MapType; styles: any[] } {
  return { mapTypeId: type, styles: type === 'roadmap' ? CLEAN_MAP_STYLES : SATELLITE_MAP_STYLES };
}
