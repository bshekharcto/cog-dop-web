import { intersectsBounds, routeBox, routeTierForZoom } from './fleet-map.component';

describe('routeTierForZoom', () => {
  it('thins routes far out, keeps them whole mid-zoom, full when close or focused', () => {
    expect(routeTierForZoom(5, false)).toBe('coarse');
    expect(routeTierForZoom(7.9, false)).toBe('coarse');
    expect(routeTierForZoom(8, false)).toBe('overview');
    expect(routeTierForZoom(10.9, false)).toBe('overview');
    expect(routeTierForZoom(11, false)).toBe('full');
    expect(routeTierForZoom(5, true)).toBe('full');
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
