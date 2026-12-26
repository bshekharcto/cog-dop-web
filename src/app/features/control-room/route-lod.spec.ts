import { clusterPoints, intersectsBounds, routeBox, routeTierForZoom, stopDotStyle } from './fleet-map.component';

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

describe('clusterPoints', () => {
  const trucks = [
    { item: 'A', lat: 13.0827, lng: 80.2707 }, // Chennai hub
    { item: 'B', lat: 13.0835, lng: 80.2715 }, // nearby in Chennai
    { item: 'C', lat: 28.6139, lng: 77.2090 }, // Delhi
  ];

  it('merges nearby hub trucks at overview zoom while keeping distant cities separate', () => {
    const out = clusterPoints(trucks, 5, 42);
    expect(out.length).toBe(2);
    expect(out.map(c => c.items.length).sort()).toEqual([1, 2]);
  });

  it('separates nearby hub trucks once zoomed in closely', () => {
    const out = clusterPoints(trucks, 16, 42);
    expect(out.length).toBe(3);
  });
});
