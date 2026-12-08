import { LatLng } from '../../data/dop.models';

/** Most road points a saved route line keeps. Well under the backend's limit, and cheap to draw and to match trucks against. */
export const MAX_ROUTE_PATH_POINTS = 5_000;

/** Starting tolerance in metres: at map zoom the line is indistinguishable from the full Google geometry. */
const START_TOLERANCE_M = 5;

/**
 * Drops points that lie within the tolerance of a straight line through their neighbours (Douglas-Peucker, iterative so a
 * 30 000-point route cannot overflow the stack). The tolerance doubles until the line fits in maxPoints. First and last
 * points are always kept.
 */
export function simplifyPath(path: LatLng[], maxPoints = MAX_ROUTE_PATH_POINTS): LatLng[] {
  if (path.length <= 2) return path.slice();
  // Local flat projection in metres around the route's first point; accurate enough for distances of a few metres.
  const k = 111_320 * Math.cos((path[0].lat * Math.PI) / 180);
  const xs = path.map(p => p.lng * k);
  const ys = path.map(p => p.lat * 111_320);

  for (let tol = START_TOLERANCE_M; ; tol *= 2) {
    const keep = douglasPeucker(xs, ys, tol);
    const out: LatLng[] = [];
    for (let i = 0; i < path.length; i++) if (keep[i]) out.push(path[i]);
    if (out.length <= maxPoints) return out;
  }
}

function douglasPeucker(xs: number[], ys: number[], tol: number): Uint8Array {
  const n = xs.length;
  const keep = new Uint8Array(n);
  keep[0] = keep[n - 1] = 1;
  const stack: [number, number][] = [[0, n - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const dx = xs[b] - xs[a], dy = ys[b] - ys[a];
    const len2 = dx * dx + dy * dy;
    let worst = -1, worstD = tol;
    for (let i = a + 1; i < b; i++) {
      // Distance from point i to the segment a-b.
      const u = len2 ? Math.max(0, Math.min(1, ((xs[i] - xs[a]) * dx + (ys[i] - ys[a]) * dy) / len2)) : 0;
      const d = Math.hypot(xs[i] - (xs[a] + u * dx), ys[i] - (ys[a] + u * dy));
      if (d > worstD) { worstD = d; worst = i; }
    }
    if (worst >= 0) {
      keep[worst] = 1;
      stack.push([a, worst], [worst, b]);
    }
  }
  return keep;
}
