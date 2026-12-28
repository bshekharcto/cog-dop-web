import { decodePolyline } from '../../data/http-dop-feed';
import { DOP_SATELLITE_MAP_ID, DOP_VECTOR_MAP_ID, mapViewOptions } from '../../ui/map-styles';
import { intersectsBounds, routeBox, routeTierForZoom, shouldDrawRouteLayer, stopDotStyle } from './fleet-map.component';

describe('mapViewOptions', () => {
  it('uses the vector map id for roadmap and the satellite map id for hybrid', () => {
    expect(mapViewOptions('roadmap')).toEqual({ mapTypeId: 'roadmap', mapId: DOP_VECTOR_MAP_ID });
    expect(mapViewOptions('hybrid')).toEqual({ mapTypeId: 'hybrid', mapId: DOP_SATELLITE_MAP_ID });
  });
});

describe('shouldDrawRouteLayer', () => {
  it('keeps other routes and stops visible when a vehicle is focused (no dropdown filter)', () => {
    expect(shouldDrawRouteLayer(false, true, null)).toBe(true);
    expect(shouldDrawRouteLayer(true, true, null)).toBe(true);
  });

  it('hides other routes and stops when the route dropdown filter is set', () => {
    expect(shouldDrawRouteLayer(false, true, 'r1')).toBe(false);
    expect(shouldDrawRouteLayer(true, true, 'r1')).toBe(true);
  });

  it('still shows the focused route when the layer toggle is off', () => {
    expect(shouldDrawRouteLayer(true, false, null)).toBe(true);
    expect(shouldDrawRouteLayer(false, false, null)).toBe(false);
  });
});

describe('routeTierForZoom', () => {
  it('thins to 500 m at India zoom, 100 m at state zoom, raw DB path from zoom 8+ or focused', () => {
    expect(routeTierForZoom(4, false)).toBe('coarse');
    expect(routeTierForZoom(5.9, false)).toBe('coarse');
    expect(routeTierForZoom(6, false)).toBe('medium');
    expect(routeTierForZoom(7.9, false)).toBe('medium');
    expect(routeTierForZoom(8, false)).toBe('full');
    expect(routeTierForZoom(10, false)).toBe('full');
    expect(routeTierForZoom(4, true)).toBe('full');
  });
});

describe('decodePolyline', () => {
  it('decodes the canonical Google example and an empty string', () => {
    const pts = decodePolyline('_p~iF~ps|U_ulLnnqC_mqNvxq`@');
    expect(pts.length).toBe(3);
    [[38.5, -120.2], [40.7, -120.95], [43.252, -126.453]].forEach(([lat, lng], i) => {
      expect(pts[i].lat).toBeCloseTo(lat, 5);
      expect(pts[i].lng).toBeCloseTo(lng, 5);
    });
    expect(decodePolyline('')).toEqual([]);
  });
});

describe('intersectsBounds', () => {
  const box = routeBox([{ lat: 28, lng: 77 }, { lat: 29, lng: 78 }]);

  it('treats a missing view as everything visible', () => {
    expect(intersectsBounds(box, null)).toBe(true);
  });

  it('is true on overlap and false when the view is clear of the box', () => {
    expect(intersectsBounds(box, { north: 28.5, south: 27, east: 77.5, west: 76 })).toBe(true);
    expect(intersectsBounds(box, { north: 27, south: 26, east: 78, west: 77 })).toBe(false); // south of the route
    expect(intersectsBounds(box, { north: 30, south: 28, east: 80, west: 79 })).toBe(false); // east of the route
  });
});

describe('stopDotStyle', () => {
  it('scales unselected stop dots up as the user zooms in', () => {
    expect(stopDotStyle(5, false)).toEqual({ scale: 2.5, strokeWeight: 1.5 });
    expect(stopDotStyle(9, false)).toEqual({ scale: 3.5, strokeWeight: 2 });
    expect(stopDotStyle(11, false)).toEqual({ scale: 5, strokeWeight: 2.5 });
  });

  it('keeps focused stop dots readable without overwhelming far zoom', () => {
    expect(stopDotStyle(6, true)).toEqual({ scale: 4, strokeWeight: 2 });
    expect(stopDotStyle(10, true)).toEqual({ scale: 5.5, strokeWeight: 2.5 });
  });
});
