// Ready-made parts kids can drop into their world. Each `make(x, y)` builds the part standing
// on the point (x, y) and returns the pieces; all pieces share a `group` so they move as one.
import { uid, circle, box, poly, line, joint, rocket, rod, toLocal, gear, gearRadius } from './scene.js';

const fixed = (b) => ({ ...b, fixed: true });
const ghost = (g) => (b) => ({ ...b, noCollide: g }); // pieces of one machine that must not bump into each other
// a pin (or motor) joining two pieces at a point in the world
const pinAt = (kind, A, B, p, extra = {}) => joint(kind, A.id, toLocal(A, p), B.id, toLocal(B, p), extra);
// where two circles cross (side = +1 / -1 picks which of the two crossings)
function crossing(P, r1, Q, r2, side) {
  const dx = Q.x - P.x, dy = Q.y - P.y, D = Math.hypot(dx, dy);
  const a = (r1 * r1 - r2 * r2 + D * D) / (2 * D), h = Math.sqrt(Math.max(0, r1 * r1 - a * a));
  return { x: P.x + (a * dx - side * h * dy) / D, y: P.y + (a * dy + side * h * dx) / D };
}
// a triangle plate through three world points
const plate = (pts, material, color) => {
  const cx = (pts[0].x + pts[1].x + pts[2].x) / 3, cy = (pts[0].y + pts[1].y + pts[2].y) / 3;
  return poly(cx, cy, pts.map((q) => ({ x: q.x - cx, y: q.y - cy })), material, color);
};

// Theo Jansen's "holy numbers" (lengths of the Strandbeest leg bars)
const JANSEN = { a: 38, b: 41.5, c: 39.3, d: 40.1, e: 55.8, f: 39.4, g: 36.7, h: 65.7, i: 49, j: 50, k: 61.9, l: 7.8, m: 15 };
// Where every joint of one leg is when the crank is at angle t (crank centre at 0,0; units as above)
function jansenLeg(t) {
  const J = JANSEN, B = { x: -J.a, y: -J.l }, A = { x: J.m * Math.cos(t), y: J.m * Math.sin(t) };
  const C = crossing(A, J.j, B, J.b, -1), D = crossing(B, J.d, C, J.e, 1), E = crossing(A, J.k, B, J.c, 1);
  const F = crossing(D, J.f, E, J.g, -1), G = crossing(E, J.i, F, J.h, 1);
  return { A, B, C, D, E, F, G };
}

// A floppy person seen from the side, facing right. Its pins bend only the way a body does,
// with a little stiffness so it slumps instead of flapping. Arms and legs pass through each other.
export function ragdoll(x, y, colors = {}) {
  const g = ghost(uid()), S = 1.4; // S scales the whole person (about 3.4 m tall)
  const skin = colors.skin || '#f2c29b', shirt = colors.shirt || '#4d96ff', pants = colors.pants || '#37474f';
  const dark = (c) => '#' + c.slice(1).match(/../g).map((h) => Math.round(parseInt(h, 16) * 0.8).toString(16).padStart(2, '0')).join('');
  const part = (cx, cy, w, h, color) => g(box(x + cx * S, y + cy * S, w * S, h * S, 'normal', color));
  // back arm and leg first (drawn behind), then the body, then the front ones
  const backThigh = part(0, 0.93, 0.26, 0.62, dark(pants)), backShin = part(0, 0.32, 0.22, 0.64, dark(pants));
  const backUpper = part(0, 1.83, 0.2, 0.56, dark(shirt)), backLower = part(0, 1.32, 0.18, 0.52, dark(skin));
  const pelvis = part(0, 1.38, 0.42, 0.36, pants), chest = part(0, 1.86, 0.46, 0.62, shirt);
  const head = g(circle(x + 0.02 * S, y + 2.44 * S, 0.27 * S, 'normal', skin));
  const thigh = part(0, 0.93, 0.26, 0.62, pants), shin = part(0, 0.32, 0.22, 0.64, pants);
  const upper = part(0, 1.83, 0.2, 0.56, shirt), lower = part(0, 1.32, 0.18, 0.52, skin);
  const P = (x0, y0) => ({ x: x + x0 * S, y: y + y0 * S });
  const pin = (A, B, p, limit, stiff = 3) => pinAt('hinge', A, B, p, { limit, stiff, quiet: true });
  // angles: + bends forward (anticlockwise, facing right), - bends backward
  const legs = (th, sh) => [pin(pelvis, th, P(0, 1.22), [-0.5, 2.0]), pin(th, sh, P(0, 0.63), [-2.3, 0])];
  const arms = (up, lo) => [pin(chest, up, P(0, 2.07), [-1.2, 3.0], 2), pin(up, lo, P(0, 1.56), [0, 2.4], 1.5)];
  return {
    bodies: [backThigh, backShin, backUpper, backLower, pelvis, chest, head, thigh, shin, upper, lower],
    joints: [
      pin(pelvis, chest, P(0, 1.56), [-0.4, 0.5], 6),
      pin(chest, head, P(0, 2.17), [-0.6, 0.6], 2),
      ...legs(backThigh, backShin), ...legs(thigh, shin),
      ...arms(backUpper, backLower), ...arms(upper, lower),
    ],
  };
}

export const PARTS = [
  { id: 'ragdoll', title: 'Ragdoll', icon: '🧍', make: (x, y) => ragdoll(x, y) },
  {
    id: 'car', title: 'Car', icon: '🚗',
    make(x, y) {
      const body = box(x, y + 1.55, 3.2, 0.7, 'normal', '#ff6b6b');
      const w1 = circle(x - 1.1, y + 0.65, 0.65, 'rubber', '#455a64'), w2 = circle(x + 1.1, y + 0.65, 0.65, 'rubber', '#455a64');
      return {
        bodies: [body, w1, w2],
        joints: [
          // drive it with the arrow keys (or the buttons at the bottom of the screen)
          joint('motor', body.id, { x: -1.1, y: -0.9 }, w1.id, { x: 0, y: 0 }, { speed: -8, key: 'ArrowRight', keyBack: 'ArrowLeft', keyMode: 'hold' }),
          joint('motor', body.id, { x: 1.1, y: -0.9 }, w2.id, { x: 0, y: 0 }, { speed: -8, key: 'ArrowRight', keyBack: 'ArrowLeft', keyMode: 'hold' }),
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
  {
    id: 'fourbar', title: 'Four-bar linkage', icon: '🦾',
    make(x, y) {
      // crank (turned by the motor) → coupler plate → rocker that swings back and forth; the pen draws the coupler curve
      const g = ghost(uid());
      const P0 = { x, y: y + 2 }, P1 = { x: x + 3, y: y + 2 };
      const K = { x, y: y + 3 };                         // crank tip, crank pointing up
      const Q = crossing(K, 3, P1, 2.5, 1);              // rocker tip
      const mx = (K.x + Q.x) / 2, my = (K.y + Q.y) / 2, L = Math.hypot(Q.x - K.x, Q.y - K.y);
      const Ap = { x: mx - (Q.y - K.y) / L * 1.4, y: my + (Q.x - K.x) / L * 1.4 }; // apex above the coupler
      const base = g(fixed(box(x + 1.5, y + 0.2, 4, 0.4, 'normal', '#8d6e63')));
      const post0 = g(fixed(box(x, y + 1.1, 0.4, 2.2, 'normal', '#8d6e63'))), post1 = g(fixed(box(x + 3, y + 1.1, 0.4, 2.2, 'normal', '#8d6e63')));
      const crank = g(rod(P0.x, P0.y, K.x, K.y, 'normal', '#ef5350'));
      const coupler = g(plate([K, Q, Ap], 'light', '#4d96ff'));
      coupler.pen = toLocal(coupler, Ap);
      const rocker = g(rod(P1.x, P1.y, Q.x, Q.y, 'normal', '#ffb300'));
      return {
        bodies: [base, post0, post1, crank, coupler, rocker],
        joints: [
          pinAt('motor', post0, crank, P0, { speed: -3 }),
          pinAt('hinge', crank, coupler, K),
          pinAt('hinge', coupler, rocker, Q),
          pinAt('hinge', rocker, post1, P1),
        ],
      };
    },
  },
  {
    id: 'piston', title: 'Piston', icon: '🔧',
    make(x, y) {
      // a turning wheel pushes a piston back and forth in a cylinder, like in an engine (but backwards)
      const g = ghost(uid());
      const C0 = { x, y: y + 1.6 }, pinP = { x: x + 0.8, y: y + 1.6 }, pist = { x: x + 3.6, y: y + 1.6 };
      const post = g(fixed(box(x, y + 0.8, 0.4, 1.6, 'normal', '#8d6e63')));
      const wheel = g(circle(C0.x, C0.y, 1.05, 'heavy', '#78909c'));
      const conrod = g(rod(pinP.x, pinP.y, pist.x, pist.y, 'normal', '#ffb300'));
      const top = g(fixed(box(x + 3.1, y + 2.02, 3, 0.2, 'metal', '#9e9e9e'))), bottom = g(fixed(box(x + 3.1, y + 1.18, 3, 0.2, 'metal', '#9e9e9e')));
      const piston = box(pist.x, pist.y, 0.9, 0.6, 'slippy', '#ef5350'); // not a ghost: it slides between the rails
      const legL = g(fixed(box(x + 1.7, y + 0.54, 0.25, 1.08, 'normal', '#8d6e63'))), legR = g(fixed(box(x + 4.5, y + 0.54, 0.25, 1.08, 'normal', '#8d6e63')));
      return {
        bodies: [post, wheel, conrod, top, bottom, piston, legL, legR],
        joints: [
          pinAt('motor', post, wheel, C0, { speed: -3 }),
          pinAt('hinge', wheel, conrod, pinP),
          pinAt('hinge', conrod, piston, pist),
        ],
      };
    },
  },
  {
    id: 'walker', title: 'Strandbeest walker', icon: '🦀',
    make(x, y) {
      // Theo Jansen's walking machine: one crank drives six legs; each foot traces a flat step then lifts
      const g = ghost(uid()), S = 0.035, T = 0.14;
      const O = { x, y: y + 92 * S + 0.1 };
      const W = (p, mirror) => ({ x: O.x + (mirror ? -p.x : p.x) * S, y: O.y + p.y * S });
      const chassis = g(box(x, O.y - 3.9 * S, 2 * 38 * S + 0.5, 0.55, 'normal', '#8d6e63'));
      const crank = g(circle(O.x, O.y, 0.8, 'normal', '#ef5350'));
      const bodies = [chassis, crank], joints = [pinAt('motor', chassis, crank, O, { speed: -1.8 })];
      for (let n = 0; n < 3; n++) {
        const t = Math.PI / 2 + n * 2 * Math.PI / 3;
        for (const mirror of [false, true]) {
          const L = jansenLeg(mirror ? Math.PI - t : t), P = {};
          for (const k of Object.keys(L)) P[k] = W(L[k], mirror);
          const bar = (u, v) => g(rod(P[u].x, P[u].y, P[v].x, P[v].y, 'normal', '#ffd54f', T));
          const rj = bar('A', 'C'), rk = bar('A', 'E'), rc = bar('B', 'E'), rf = bar('D', 'F');
          const top = g(plate([P.B, P.C, P.D], 'normal', '#ffca28'));
          const foot = g(plate([P.E, P.F, P.G], 'rubber', '#ffb300'));
          if (n === 0 && !mirror) foot.pen = toLocal(foot, P.G); // draw the path of one foot
          bodies.push(rj, rk, rc, rf, top, foot);
          joints.push(
            pinAt('hinge', crank, rj, P.A), pinAt('hinge', crank, rk, P.A),
            pinAt('hinge', rj, top, P.C), pinAt('hinge', top, chassis, P.B),
            pinAt('hinge', rc, chassis, P.B), pinAt('hinge', rk, foot, P.E), pinAt('hinge', rc, foot, P.E),
            pinAt('hinge', rf, top, P.D), pinAt('hinge', rf, foot, P.F),
          );
        }
      }
      return { bodies, joints };
    },
  },
  {
    id: 'gearpair', title: 'Gears', icon: '⚙️',
    make(x, y) {
      // a motor turns the small gear fast; the big gear (twice the teeth) turns half as fast, the other way
      const g = ghost(uid()), cy = y + 2.2, r1 = gearRadius(10), r2 = gearRadius(20), x2 = x + r1 + r2;
      const board = g(fixed(box((x - r1 + x2 + r2) / 2, (y + cy + r2 + 0.3) / 2, x2 + r2 - x + r1 + 0.8, cy + r2 + 0.3 - y, 'normal', '#d7ccc8')));
      const small = g(gear(x, cy, 10, 'normal', '#ef5350')), big = g(gear(x2, cy, 20, 'normal', '#4d96ff'));
      return {
        bodies: [board, small, big],
        joints: [pinAt('motor', board, small, { x, y: cy }, { speed: -3 }), pinAt('hinge', board, big, { x: x2, y: cy })],
      };
    },
  },
  {
    id: 'geartrain', title: 'Gear train', icon: '🏭',
    make(x, y) {
      // four gears in a row: each one turns the other way, small ones fast and big ones slow
      const g = ghost(uid()), cy = y + 2.2, teeth = [8, 16, 8, 24], colors = ['#ef5350', '#ffb300', '#6bcb77', '#4d96ff'];
      const xs = [x];
      for (let i = 1; i < teeth.length; i++) xs.push(xs[i - 1] + gearRadius(teeth[i - 1]) + gearRadius(teeth[i]));
      const left = x - gearRadius(teeth[0]) - 0.4, right = xs[3] + gearRadius(teeth[3]) + 0.4, top = cy + gearRadius(24) + 0.3;
      const board = g(fixed(box((left + right) / 2, (y + top) / 2, right - left, top - y, 'normal', '#d7ccc8')));
      const gears = teeth.map((t, i) => g(gear(xs[i], cy, t, 'normal', colors[i])));
      return {
        bodies: [board, ...gears],
        joints: gears.map((gg, i) => pinAt(i ? 'hinge' : 'motor', board, gg, { x: xs[i], y: cy }, i ? {} : { speed: -4 })),
      };
    },
  },
  {
    id: 'gearcar', title: 'Gear car', icon: '🚙',
    make(x, y) {
      // the motor turns a small gear; it turns a big gear stuck to the back wheel: slower, but much stronger (climbs well)
      const g = ghost(uid()), R = 1.0, back = { x: x - 1.1, y: y + R }, front = { x: x + 1.1, y: y + R };
      const r1 = gearRadius(6), r2 = gearRadius(12), a = Math.PI / 3;
      const pin = { x: back.x + Math.cos(a) * (r1 + r2), y: back.y + Math.sin(a) * (r1 + r2) };
      const wb = g(circle(back.x, back.y, R, 'rubber', '#455a64')), wf = g(circle(front.x, front.y, R, 'rubber', '#455a64'));
      const chassis = g(box(x, y + 1.9, 3.4, 0.5, 'normal', '#ff6b6b'));
      const big = g(gear(back.x, back.y, 12, 'normal', '#ffb300')), small = g(gear(pin.x, pin.y, 6, 'normal', '#4d96ff'));
      return {
        bodies: [wb, wf, chassis, big, small],
        joints: [
          pinAt('hinge', chassis, big, back), joint('glue', big.id, { x: 0, y: 0 }, wb.id, { x: 0, y: 0 }),
          pinAt('hinge', chassis, wf, front),
          pinAt('motor', chassis, small, pin, { speed: 8 }),
        ],
      };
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
      la: j.a ? j.la : moveWorld(j.la), lb: j.b ? j.lb : moveWorld(j.lb), ...(j.p ? { p: moveWorld(j.p) } : {}) }));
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
