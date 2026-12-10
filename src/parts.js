// Ready-made parts kids can drop into their world. Each `make(x, y)` builds the part standing
// on the point (x, y) and returns the pieces; all pieces share a `group` so they move as one.
import { uid, circle, box, poly, line, joint, rocket } from './scene.js';

const fixed = (b) => ({ ...b, fixed: true });
const ghost = (g) => (b) => ({ ...b, noCollide: g }); // pieces of one machine that must not bump into each other

export const PARTS = [
  {
    id: 'car', title: 'Car', icon: '🚗',
    make(x, y) {
      const body = box(x, y + 1.55, 3.2, 0.7, 'normal', '#ff6b6b');
      const w1 = circle(x - 1.1, y + 0.65, 0.65, 'rubber', '#455a64'), w2 = circle(x + 1.1, y + 0.65, 0.65, 'rubber', '#455a64');
      return {
        bodies: [body, w1, w2],
        joints: [
          joint('motor', body.id, { x: -1.1, y: -0.9 }, w1.id, { x: 0, y: 0 }, { speed: -8 }),
          joint('motor', body.id, { x: 1.1, y: -0.9 }, w2.id, { x: 0, y: 0 }, { speed: -8 }),
        ],
      };
    },
  },
  {
    id: 'windmill', title: 'Windmill', icon: '🌾',
    make(x, y) {
      const g = ghost(uid());
      const tower = g(fixed(box(x, y + 3, 0.5, 6, 'normal', '#a1785a')));
      const b1 = g(box(x, y + 6.1, 5.2, 0.35, 'light', '#eceff1')), b2 = g(box(x, y + 6.1, 0.35, 5.2, 'light', '#eceff1'));
      return {
        bodies: [tower, b1, b2],
        joints: [
          joint('motor', tower.id, { x: 0, y: 3.1 }, b1.id, { x: 0, y: 0 }, { speed: -2 }),
          joint('glue', b1.id, { x: 0, y: 0 }, b2.id, { x: 0, y: 0 }),
        ],
      };
    },
  },
  {
    id: 'rocketship', title: 'Rocket ship', icon: '🚀',
    make(x, y) {
      const hull = box(x, y + 1.25, 1, 2.4, 'normal', '#eceff1');
      const nose = poly(x, y + 2.45, [{ x: -0.5, y: 0 }, { x: 0.5, y: 0 }, { x: 0, y: 0.9 }], 'normal', '#ff6b6b');
      const finL = poly(x - 0.5, y + 0.05, [{ x: 0, y: 0.9 }, { x: 0, y: 0 }, { x: -0.45, y: 0 }], 'normal', '#ff6b6b');
      const finR = poly(x + 0.5, y + 0.05, [{ x: 0, y: 0 }, { x: 0, y: 0.9 }, { x: 0.45, y: 0 }], 'normal', '#ff6b6b');
      return {
        bodies: [hull, nose, finL, finR],
        joints: [
          joint('glue', hull.id, { x: 0, y: 1.2 }, nose.id, { x: 0, y: 0 }),
          joint('glue', hull.id, { x: -0.5, y: -0.8 }, finL.id, { x: 0, y: 0.4 }),
          joint('glue', hull.id, { x: 0.5, y: -0.8 }, finR.id, { x: 0, y: 0.4 }),
        ],
        thrusters: [rocket(hull.id, { x: 0, y: -1.2 }, { x: 0, y: 1 })],
      };
    },
  },
  {
    id: 'catapult', title: 'Catapult', icon: '🏹',
    make(x, y) {
      const g = ghost(uid());
      const post = g(fixed(box(x, y + 1.25, 0.4, 2.5, 'normal', '#8d6e63')));
      // weight on the right, ball on the left: the weight drops and the ball flies over the top to the right
      const arm = g(box(x - 1.5, y + 2.75, 6, 0.25, 'normal', '#a1785a'));
      const weight = box(x + 1.2, y + 3.33, 0.9, 0.9, 'heavy', '#78909c');
      const lip = box(x - 4.4, y + 3.05, 0.15, 0.35, 'normal', '#a1785a');
      const ball = circle(x - 3.95, y + 3.18, 0.3, 'normal', '#ffd93d');
      return {
        bodies: [post, arm, weight, lip, ball],
        joints: [
          joint('hinge', post.id, { x: 0, y: 1.5 }, arm.id, { x: 1.5, y: 0 }),
          joint('glue', arm.id, { x: 2.7, y: 0.12 }, weight.id, { x: 0, y: -0.45 }),
          joint('glue', arm.id, { x: -2.9, y: 0.12 }, lip.id, { x: 0, y: -0.17 }),
        ],
      };
    },
  },
  {
    id: 'seesaw', title: 'Seesaw', icon: '🎢',
    make(x, y) {
      const g = ghost(uid());
      const pivot = g(fixed(box(x, y + 0.6, 0.5, 1.2, 'normal', '#78909c')));
      const plank = g(box(x, y + 1.35, 7, 0.3, 'normal', '#a1785a'));
      return { bodies: [pivot, plank], joints: [joint('hinge', pivot.id, { x: 0, y: 0.75 }, plank.id, { x: 0, y: 0 })] };
    },
  },
  {
    id: 'boat', title: 'Sail boat', icon: '⛵',
    make(x, y) {
      const hull = poly(x, y + 0.3, [
        { x: -1.7, y: 0.45 }, { x: -1.4, y: 0.45 }, { x: -1.05, y: 0 }, { x: 1.05, y: 0 }, { x: 1.4, y: 0.45 },
        { x: 1.7, y: 0.45 }, { x: 1.25, y: -0.3 }, { x: -1.25, y: -0.3 },
      ], 'light', '#a1785a');
      const mast = box(x, y + 1.3, 0.12, 1.9, 'light', '#5d4037');
      const sail = poly(x + 0.08, y + 0.6, [{ x: 0, y: 0 }, { x: 1.1, y: 0 }, { x: 0, y: 1.5 }], 'light', '#ffffff');
      return {
        bodies: [hull, mast, sail],
        joints: [
          joint('glue', hull.id, { x: 0, y: 0.05 }, mast.id, { x: 0, y: -0.95 }),
          joint('glue', mast.id, { x: 0.06, y: -0.3 }, sail.id, { x: 0, y: 0.4 }),
        ],
      };
    },
  },
  {
    id: 'bridge', title: 'Rope bridge', icon: '🌉',
    make(x, y) {
      const n = 8, len = 1, top = y + 3;
      const planks = Array.from({ length: n }, (_, i) => box(x - (n * len) / 2 + len * (i + 0.5), top, len * 0.96, 0.2, 'normal', '#a1785a'));
      const joints = [joint('hinge', null, { x: x - (n * len) / 2, y: top }, planks[0].id, { x: -len / 2, y: 0 })];
      for (let i = 0; i < n - 1; i++) joints.push(joint('hinge', planks[i].id, { x: len / 2, y: 0 }, planks[i + 1].id, { x: -len / 2, y: 0 }));
      joints.push(joint('hinge', planks[n - 1].id, { x: len / 2, y: 0 }, null, { x: x + (n * len) / 2, y: top }));
      return { bodies: planks, joints };
    },
  },
  {
    id: 'pendulum', title: 'Pendulum', icon: '🕰️',
    make(x, y) {
      const hook = fixed(box(x, y + 5.1, 0.7, 0.2, 'normal', '#5d4037'));
      const bob = circle(x + 2.8, y + 3, 0.5, 'heavy', '#4d96ff');
      return { bodies: [hook, bob], joints: [joint('rope', hook.id, { x: 0, y: -0.1 }, bob.id, { x: 0, y: 0 })] };
    },
  },
  {
    id: 'crane', title: 'Magnet crane', icon: '🏗️',
    make(x, y) {
      const tower = fixed(box(x, y + 2.6, 0.5, 5.2, 'normal', '#ffb300'));
      const jib = fixed(box(x + 1.9, y + 5.35, 4.3, 0.3, 'normal', '#ffb300'));
      const magnet = box(x + 3.6, y + 2.1, 1, 0.5, 'magnet', '#e53935');
      const load = box(x + 3.6, y + 0.35, 0.7, 0.7, 'metal', '#9e9e9e');
      return {
        bodies: [tower, jib, magnet, load],
        joints: [joint('rope', jib.id, { x: 1.7, y: -0.15 }, magnet.id, { x: 0, y: 0.25 })],
      };
    },
  },
  {
    id: 'dominoes', title: 'Dominoes', icon: '🁢',
    make(x, y) {
      const bodies = Array.from({ length: 8 }, (_, i) => box(x - 3.15 + i * 0.9, y + 0.8, 0.25, 1.6, 'normal', ['#ff6b6b', '#ffd93d', '#6bcb77', '#4d96ff'][i % 4]));
      bodies[0] = { ...bodies[0], angle: -0.3, x: bodies[0].x + 0.24, y: y + 0.79 }; // the first one starts falling
      return { bodies };
    },
  },
  {
    id: 'tower', title: 'Box tower', icon: '🧱',
    make(x, y) {
      const bodies = [];
      for (let row = 0; row < 4; row++) {
        for (let i = 0; i < 4 - row; i++) bodies.push(box(x - (3 - row) * 0.45 + i * 0.9, y + 0.45 + row * 0.9, 0.88, 0.88, 'normal', ['#ff9f45', '#c77dff', '#2ec4b6', '#f15bb5'][row]));
      }
      return { bodies };
    },
  },
];

// ---------- ⭐ my parts: machines kids saved themselves (kept in this browser) ----------
const MY_KEY = 'physix.myparts.v1';
export const MAX_MY_PARTS = 30;
export function loadMyParts() {
  try { const l = JSON.parse(localStorage.getItem(MY_KEY)); return Array.isArray(l) ? l : []; } catch { return []; }
}
// pieces = { bodies, joints, thrusters, wires } already moved so the part stands on (0, 0)
export function saveMyPart(title, icon, pieces) {
  const list = loadMyParts();
  const part = { id: `my-${uid()}`, title: title.slice(0, 30) || 'My machine', icon, pieces };
  list.unshift(part);
  localStorage.setItem(MY_KEY, JSON.stringify(list.slice(0, MAX_MY_PARTS))); // throws if storage is full
  return part;
}
export function deleteMyPart(id) {
  localStorage.setItem(MY_KEY, JSON.stringify(loadMyParts().filter((p) => p.id !== id)));
}
export const findPart = (id) => PARTS.find((p) => p.id === id) || loadMyParts().find((p) => p.id === id);

// Build a part at (x, y), tagging every piece with one group id.
export function buildPart(id, x, y) {
  const part = findPart(id);
  const out = part.pieces
    ? copyPieces(part.pieces, part.pieces.bodies.map((b) => b.id), x, y)   // a saved machine: fresh copy
    : part.make(x, y);
  const group = uid();
  return {
    bodies: out.bodies.map((b) => ({ ...b, group, groupName: part.title })),
    joints: out.joints || [],
    thrusters: out.thrusters || [],
    wires: out.wires || [],
    group,
  };
}

// Rough box around some bodies (for thumbnails and previews).
export function bounds(bodies) {
  const b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (const s of bodies) {
    let pts;
    if (s.kind === 'circle') pts = [{ x: -s.r, y: -s.r }, { x: s.r, y: s.r }];
    else if (s.points) pts = s.points;
    else pts = [{ x: -(s.w || 1) / 2, y: -(s.h || 1) / 2 }, { x: (s.w || 1) / 2, y: (s.h || 1) / 2 }];
    if (s.kind !== 'circle' && !s.points) pts = [pts[0], { x: pts[1].x, y: pts[0].y }, pts[1], { x: pts[0].x, y: pts[1].y }];
    const c = Math.cos(s.angle || 0), sn = Math.sin(s.angle || 0);
    for (const q of pts) {
      const p = s.kind === 'circle' ? q : { x: q.x * c - q.y * sn, y: q.x * sn + q.y * c }; // turned shapes take more room
      b.x0 = Math.min(b.x0, s.x + p.x); b.x1 = Math.max(b.x1, s.x + p.x);
      b.y0 = Math.min(b.y0, s.y + p.y); b.y1 = Math.max(b.y1, s.y + p.y);
    }
  }
  return b;
}

// Make a copy of some bodies (by id) with everything that connects only them: joints, rockets, wires.
export function copyPieces(scene, ids, dx, dy) {
  const idSet = new Set(ids);
  const map = new Map(ids.map((id) => [id, uid()]));
  const newGroup = uid();
  const anyGroup = scene.bodies.some((b) => idSet.has(b.id) && b.group);
  const ghostMap = new Map();
  const bodies = scene.bodies.filter((b) => idSet.has(b.id)).map((b) => {
    const c = JSON.parse(JSON.stringify(b));
    c.id = map.get(b.id); c.x += dx; c.y += dy;
    delete c.hero; delete c.locked;
    if (anyGroup) c.group = newGroup;
    if (c.noCollide) { if (!ghostMap.has(c.noCollide)) ghostMap.set(c.noCollide, uid()); c.noCollide = ghostMap.get(c.noCollide); }
    return c;
  });
  const moveWorld = (p) => ({ x: p.x + dx, y: p.y + dy });
  const joints = scene.joints
    .filter((j) => (j.a ? idSet.has(j.a) : true) && (j.b ? idSet.has(j.b) : true) && (j.a || j.b))
    .map((j) => ({ ...JSON.parse(JSON.stringify(j)), id: uid(), locked: undefined,
      a: j.a ? map.get(j.a) : null, b: j.b ? map.get(j.b) : null,
      la: j.a ? j.la : moveWorld(j.la), lb: j.b ? j.lb : moveWorld(j.lb) }));
  const jointMap = new Map(scene.joints.map((j, i) => [j.id, null]));
  const keptJoints = scene.joints.filter((j) => (j.a ? idSet.has(j.a) : true) && (j.b ? idSet.has(j.b) : true) && (j.a || j.b));
  keptJoints.forEach((j, i) => jointMap.set(j.id, joints[i].id));
  const thrusters = (scene.thrusters || []).filter((t) => idSet.has(t.body)).map((t) => ({ ...t, id: uid(), body: map.get(t.body) }));
  const rocketMap = new Map((scene.thrusters || []).filter((t) => idSet.has(t.body)).map((t, i) => [t.id, thrusters[i].id]));
  const wires = (scene.wires || []).filter((w) => idSet.has(w.from) && (jointMap.get(w.to) || rocketMap.get(w.to)))
    .map((w) => ({ id: uid(), from: map.get(w.from), to: jointMap.get(w.to) || rocketMap.get(w.to) }));
  for (const j of joints) if (j.locked === undefined) delete j.locked;
  return { bodies, joints, thrusters, wires };
}
