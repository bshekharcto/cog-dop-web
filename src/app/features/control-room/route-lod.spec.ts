import { clusterDonutSegments, clusterPoints, intersectsBounds, pushBreadcrumb, routeBox, routeTierForZoom, stopDotStyle } from './fleet-map.component';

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

describe('clusterDonutSegments', () => {
  it('splits a mixed cluster proportionally and sums to 1', () => {
    const segs = clusterDonutSegments({ running: 2, idle: 1, halted: 1, offline: 0 });
    expect(segs.map(s => s.color)).toEqual(['#16A34A', '#D97706', '#2563EB']);
    expect(segs.map(s => s.endFrac - s.startFrac)).toEqual([0.5, 0.25, 0.25]);
    expect(segs[0].startFrac).toBe(0);
    expect(segs[segs.length - 1].endFrac).toBe(1);
  });

  it('returns nothing for an empty cluster', () => {
    expect(clusterDonutSegments({ running: 0, idle: 0, halted: 0, offline: 0 })).toEqual([]);
  });
});

describe('pushBreadcrumb', () => {
  const a = { lat: 28, lng: 77 };

  it('skips a point that has not really moved and appends a distinct one', () => {
    const t1 = pushBreadcrumb([], a);
    expect(pushBreadcrumb(t1, { lat: 28.000001, lng: 77 })).toBe(t1);
    expect(pushBreadcrumb(t1, { lat: 28.001, lng: 77 }).length).toBe(2);
  });

  it('keeps only the newest maxPoints', () => {
    let t = [a];
    for (let i = 1; i <= 5; i++) t = pushBreadcrumb(t, { lat: 28 + i * 0.001, lng: 77 }, 3);
    expect(t.length).toBe(3);
    expect(t[2].lat).toBeCloseTo(28.005);
  });
});
