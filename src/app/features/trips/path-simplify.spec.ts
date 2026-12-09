import { simplifyPath, simplifyToCap } from './path-simplify';

describe('simplifyPath', () => {
  it('collapses a straight line to its two ends', () => {
    const line = Array.from({ length: 200 }, (_, i) => ({ lat: 28 + i * 0.001, lng: 77 }));
    expect(simplifyPath(line, 9)).toEqual([line[0], line[199]]);
  });

  it('keeps a sharp bend', () => {
    const bend = [{ lat: 28, lng: 77 }, { lat: 28.01, lng: 77 }, { lat: 28.01, lng: 77.01 }];
    expect(simplifyPath(bend, 9).length).toBe(3);
  });

  it('keeps a roundabout (circle of radius 60 m) but drops noise under the tolerance', () => {
    const r = 60 / 111_320;
    const circle = Array.from({ length: 36 }, (_, i) => ({ lat: 28 + r * Math.sin((i * Math.PI) / 18), lng: 77 + r * Math.cos((i * Math.PI) / 18) }));
    expect(simplifyPath(circle, 9).length).toBeGreaterThanOrEqual(8);
    const wobble = Array.from({ length: 50 }, (_, i) => ({ lat: 28 + i * 0.001, lng: 77 + (i % 2) * 0.00002 }));
    expect(simplifyPath(wobble, 9).length).toBe(2);
  });

  it('simplifyToCap stays within the cap and keeps the ends', () => {
    const zig = Array.from({ length: 5000 }, (_, i) => ({ lat: 28 + i * 0.0001, lng: 77 + (i % 2) * 0.0003 }));
    const out = simplifyToCap(zig, 1, 500);
    expect(out.length).toBeLessThanOrEqual(500);
    expect(out[0]).toEqual(zig[0]);
    expect(out[out.length - 1]).toEqual(zig[4999]);
  });
});
