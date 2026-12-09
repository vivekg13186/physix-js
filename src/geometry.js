// Small geometry helpers for freehand shapes: simplify the stroke, then cut it into triangles
// (Box2D only accepts convex pieces, so a blob becomes several triangle fixtures on one body).

export const cross = (a, b, c) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);

export function signedArea(pts) {
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    s += a.x * b.y - b.x * a.y;
  }
  return s / 2;
}

export function centroid(pts) {
  const A = signedArea(pts);
  if (Math.abs(A) < 1e-9) {
    const n = pts.length;
    return { x: pts.reduce((s, p) => s + p.x, 0) / n, y: pts.reduce((s, p) => s + p.y, 0) / n };
  }
  let cx = 0, cy = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    const f = a.x * b.y - b.x * a.y;
    cx += (a.x + b.x) * f;
    cy += (a.y + b.y) * f;
  }
  return { x: cx / (6 * A), y: cy / (6 * A) };
}

function distToSeg(p, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
  let t = l2 ? ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}

// Ramer–Douglas–Peucker line simplification.
export function simplify(pts, eps) {
  if (pts.length < 3) return pts.slice();
  let maxD = 0, idx = 0;
  const a = pts[0], b = pts[pts.length - 1];
  for (let i = 1; i < pts.length - 1; i++) {
    const d = distToSeg(pts[i], a, b);
    if (d > maxD) { maxD = d; idx = i; }
  }
  if (maxD <= eps) return [a, b];
  const left = simplify(pts.slice(0, idx + 1), eps);
  const right = simplify(pts.slice(idx), eps);
  return left.slice(0, -1).concat(right);
}

function inTriangle(p, a, b, c) {
  return cross(a, b, p) > 0 && cross(b, c, p) > 0 && cross(c, a, p) > 0;
}

// Ear-clipping triangulation. Works for any simple polygon; for scribbles that cross
// themselves it does its best and drops pieces it can't make sense of.
export function triangulate(input) {
  const pts = signedArea(input) < 0 ? input.slice().reverse() : input.slice();
  const idx = pts.map((_, i) => i);
  const tris = [];
  let guard = 0;
  while (idx.length > 3 && guard++ < 2000) {
    let clipped = false;
    for (let i = 0; i < idx.length; i++) {
      const a = pts[idx[(i + idx.length - 1) % idx.length]], b = pts[idx[i]], c = pts[idx[(i + 1) % idx.length]];
      if (cross(a, b, c) <= 1e-9) continue; // not a convex corner
      let blocked = false;
      for (const k of idx) {
        const p = pts[k];
        if (p === a || p === b || p === c) continue;
        if (inTriangle(p, a, b, c)) { blocked = true; break; }
      }
      if (blocked) continue;
      tris.push([a, b, c]);
      idx.splice(i, 1);
      clipped = true;
      break;
    }
    if (!clipped) {
      // self-crossing scribble: fan out whatever is left
      for (let i = 1; i < idx.length - 1; i++) tris.push([pts[idx[0]], pts[idx[i]], pts[idx[i + 1]]]);
      idx.length = 0;
    }
  }
  if (idx.length === 3) tris.push(idx.map((k) => pts[k]));
  // Box2D rejects slivers
  return tris.filter((t) => Math.abs(cross(t[0], t[1], t[2])) / 2 > 0.004);
}

// Turn a raw finger stroke (world points) into a shape: { centre, points (local), ok }.
export function strokeToShape(stroke) {
  let pts = simplify(stroke, 0.08);
  if (pts.length > 3) {
    const f = pts[0], l = pts[pts.length - 1];
    if (Math.hypot(f.x - l.x, f.y - l.y) < 0.2) pts = pts.slice(0, -1); // closed loop
  }
  while (pts.length > 40) pts = simplify(pts, 0.15 * (pts.length / 40));
  if (pts.length < 3 || Math.abs(signedArea(pts)) < 0.15) return { ok: false };
  const c = centroid(pts);
  const local = pts.map((p) => ({ x: p.x - c.x, y: p.y - c.y }));
  if (!triangulate(local).length) return { ok: false };
  return { ok: true, centre: c, points: local };
}
