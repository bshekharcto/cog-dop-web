import { intersectsBounds, pushBreadcrumb, routeBox, routeTierForZoom, stopDotStyle } from './fleet-map.component';

describe('routeTierForZoom', () => {
  it('thins to 1000 m far out, 250 m at state zoom, full 25 m from zoom 8 or focused', () => {
    expect(routeTierForZoom(4, false)).toBe('coarse');
    expect(routeTierForZoom(5.9, false)).toBe('coarse');
    expect(routeTierForZoom(6, false)).toBe('medium');
    expect(routeTierForZoom(7.9, false)).toBe('medium');
    expect(routeTierForZoom(8, false)).toBe('full');
    expect(routeTierForZoom(11, false)).toBe('full');
    expect(routeTierForZoom(4, true)).toBe('full');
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

describe('pushBreadcrumb', () => {
  it('skips a duplicate nearby point and appends a distinct one', () => {
    const start = [{ lat: 28.6, lng: 77.2 }];
    expect(pushBreadcrumb(start, { lat: 28.600001, lng: 77.200001 })).toBe(start);
    expect(pushBreadcrumb(start, { lat: 28.601, lng: 77.201 }).length).toBe(2);
  });

  it('trims the oldest points to maxPoints', () => {
    let trail: { lat: number; lng: number }[] = [];
    for (let i = 0; i < 25; i++) trail = pushBreadcrumb(trail, { lat: 28 + i * 0.01, lng: 77 }, 20);
    expect(trail.length).toBe(20);
    expect(trail[0].lat).toBeCloseTo(28.05, 5);
    expect(trail[19].lat).toBeCloseTo(28.24, 5);
  });
});
