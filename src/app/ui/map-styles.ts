export type MapType = 'roadmap' | 'hybrid';

/** Dedicated DoP JavaScript Vector Map ID (cloud style "DOP Clean Style" is linked in Google Cloud Console). */
export const DOP_VECTOR_MAP_ID = '9eccda237aa7d1c17a0feea5';

/** Vector Map ID used for the Satellite ('hybrid') view. */
export const DOP_SATELLITE_MAP_ID = '62304de93ee45a67';

/** Map / Satellite switch. mapId cannot change on a live map, so callers must recreate the map when the type changes. */
export function mapViewOptions(type: MapType): { mapTypeId: MapType; mapId: string } {
  return { mapTypeId: type, mapId: type === 'hybrid' ? DOP_SATELLITE_MAP_ID : DOP_VECTOR_MAP_ID };
}
