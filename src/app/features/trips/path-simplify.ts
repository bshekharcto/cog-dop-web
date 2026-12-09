import { LatLng } from '../../data/dop.models';

const M_PER_DEG = 111_320;

/** Ramer-Douglas-Peucker on an equirectangular metre projection. Iterative, so 10k+ point paths cannot overflow the stack. */
export function simplifyPath(points: LatLng[], toleranceM: number): LatLng[] {
  const n = points.length;
  if (n < 3) return points.slice();
  const cos = Math.cos((points[0].lat * Math.PI) / 180);
  const xs = points.map(p => p.lng * M_PER_DEG * cos);
  const ys = points.map(p => p.lat * M_PER_DEG);
  const keep = new Uint8Array(n);
  keep[0] = keep[n - 1] = 1;
  const stack: [number, number][] = [[0, n - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const dx = xs[b] - xs[a], dy = ys[b] - ys[a], len2 = dx * dx + dy * dy;
    let worst = -1, at = -1;
    for (let i = a + 1; i < b; i++) {
      const t = len2 ? Math.max(0, Math.min(1, ((xs[i] - xs[a]) * dx + (ys[i] - ys[a]) * dy) / len2)) : 0;
      const d = Math.hypot(xs[i] - (xs[a] + t * dx), ys[i] - (ys[a] + t * dy));
      if (d > worst) { worst = d; at = i; }
    }
    if (worst > toleranceM) { keep[at] = 1; stack.push([a, at], [at, b]); }
  }
  return points.filter((_, i) => keep[i]);
}

/** Simplifies to `toleranceM`, then widens the tolerance until at most `maxPoints` remain. */
export function simplifyToCap(points: LatLng[], toleranceM: number, maxPoints: number): LatLng[] {
  let out = simplifyPath(points, toleranceM), tol = toleranceM;
  while (out.length > maxPoints && tol < 1000) out = simplifyPath(points, (tol *= 1.5));
  return out;
}
