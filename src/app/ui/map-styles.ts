export type MapType = 'roadmap' | 'hybrid';

/** Dedicated DoP JavaScript Vector Map ID (cloud style "DOP Clean Style" is linked in Google Cloud Console). */
export const DOP_VECTOR_MAP_ID = '9eccda237aa7d1c17a0feea5';

/** Map / Satellite switch. Client-side `styles` are omitted because cloud styling controls the vector map. */
export function mapViewOptions(type: MapType): { mapTypeId: MapType } {
  return { mapTypeId: type };
}
