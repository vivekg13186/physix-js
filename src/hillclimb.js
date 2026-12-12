// 🏔️ Hill climb: a jeep and a dirt bike with springy suspension, driven with ← → (which also lean them, so they
// can be balanced in the air), long rolling hills that climb higher the further you go, and a driver whose head
// must not touch the ground ("Driver down!").
import { TEMPLATES, emptyScene, uid, circle, box, poly, line, joint, star } from './scene.js';

const ghost = (g) => (b) => ({ ...b, noCollide: g }); // a vehicle's own pieces pass through each other
const drive = { key: 'ArrowRight', keyBack: 'ArrowLeft', keyMode: 'hold' };

// the driver: a body and a head glued on (the head is the one that must not touch the ground)
function driver(g, x, y, lean = 0, colors = {}) {
  const torso = g(box(x, y + 0.32, 0.34, 0.64, 'normal', colors.shirt || '#4d96ff', lean));
  const neck = worldOf(torso, { x: 0, y: 0.32 });
  const head = { ...g(circle(neck.x - Math.sin(lean) * 0.3, neck.y + Math.cos(lean) * 0.3, 0.3, 'normal', colors.skin || '#f2c29b')), head: true };
  const glue = joint('glue', torso.id, { x: 0, y: 0.32 }, head.id, at(head, neck), { quiet: true });
  return { torso, head, glue, seat: worldOf(torso, { x: 0, y: -0.32 }) };
}
// a world point on shape A, in A's own (unturned) frame, and back
const at = (A, p) => ({ x: p.x - A.x, y: p.y - A.y });
const worldOf = (A, q) => ({ x: A.x + q.x * Math.cos(A.angle) - q.y * Math.sin(A.angle), y: A.y + q.x * Math.sin(A.angle) + q.y * Math.cos(A.angle) });

// 🚙 A jeep standing on (x, y): four-wheel drive, springy wheels, a driver.
export function jeep(x, y, color = '#ff6b6b') {
  const g = ghost(uid()), R = 0.6, base = 1.25;
  const wb = g(circle(x - base, y + R, R, 'rubber', '#37474f')), wf = g(circle(x + base, y + R, R, 'rubber', '#37474f'));
  const body = g(poly(x, y + 1.45, [
    { x: -1.75, y: -0.3 }, { x: 1.75, y: -0.3 }, { x: 1.75, y: 0.12 }, { x: 1.0, y: 0.3 }, { x: -1.75, y: 0.3 },
  ], 'normal', color));
  const d = driver(g, x - 0.35, y + 1.75);
  const axle = (w, extra) => joint('motor', body.id, at(body, { x: w.x, y: w.y }), w.id, { x: 0, y: 0 },
    { speed: -12, torque: 40, spring: 4, springDamp: 0.55, ...drive, ...extra });
  return {
    bodies: [wb, wf, body, d.torso, d.head],
    joints: [
      axle(wb, { lean: 8 }), axle(wf, {}),
      joint('glue', body.id, at(body, d.seat), d.torso.id, { x: 0, y: -0.32 }, { quiet: true }), d.glue,
    ],
  };
}

// 🏍️ A dirt bike standing on (x, y): the back wheel drives, both wheels are springy, a rider leans forward.
export function bike(x, y, color = '#ffb300') {
  const g = ghost(uid()), R = 0.6;
  const wb = g(circle(x - 1.05, y + R, R, 'rubber', '#37474f')), wf = g(circle(x + 1.1, y + R, R, 'rubber', '#37474f'));
  const frame = g(poly(x, y + 1.22, [
    { x: -1.15, y: -0.15 }, { x: 1.15, y: -0.03 }, { x: 0.85, y: 0.38 }, { x: -0.65, y: 0.34 },
  ], 'normal', color));
  const d = driver(g, x - 0.1, y + 1.5, -0.25, { shirt: '#e53935' });
  return {
    bodies: [wb, wf, frame, d.torso, d.head],
    joints: [
      joint('motor', frame.id, at(frame, wb), wb.id, { x: 0, y: 0 }, { speed: -13, torque: 7, spring: 5, springDamp: 0.6, lean: 3, ...drive }),
      joint('hinge', frame.id, at(frame, wf), wf.id, { x: 0, y: 0 }, { spring: 5, springDamp: 0.6, quiet: true }),
      joint('glue', frame.id, at(frame, d.seat), d.torso.id, { x: 0, y: -0.32 }, { quiet: true }), d.glue,
    ],
  };
}

// Rolling hills from x0 that climb higher the further they go. Returns the ground lines and how high it is at x.
export function hills(x0, length, seed = 1, rough = 1) {
  let r = seed * 9973 + 7;
  const rnd = () => ((r = (r * 16807) % 2147483647) / 2147483647);
  const waves = [[1.6, 0.07], [1.0, 0.15], [0.45, 0.3]].map(([a, f]) => ({ a: a * (0.8 + rnd() * 0.4), f: f * (0.85 + rnd() * 0.3), p: rnd() * 6.28 }));
  const heightAt = (x) => {
    const u = x - x0;
    if (u <= 8) return 0.3;
    const grow = Math.min(1, (u - 8) / 70);                 // gentle at first, bigger hills later
    let y = 0;
    for (const w of waves) y += w.a * Math.sin(u * w.f + w.p) - w.a * Math.sin(8 * w.f + w.p);
    return 0.3 + y * (0.9 + 1.3 * grow + u / 350) * rough + (u - 8) * 0.035; // climbing, and bigger hills the further you get
  };
  const pts = [];
  for (let u = 0; u <= length; u += 2) pts.push({ x: x0 + u, y: Math.max(0.3, heightAt(x0 + u)) });
  // a ground line holds up to 120 points, so long hills are several lines that share their ends
  const bodies = [];
  for (let i = 0; i < pts.length - 1; i += 119) {
    const part = pts.slice(i, i + 120), o = part[0];
    bodies.push({ ...line(o.x, o.y, part.map((q) => ({ x: q.x - o.x, y: q.y - o.y })), '#6abf4b'), material: 'normal', fill: true });
  }
  return { bodies, heightAt: (x) => Math.max(0.3, heightAt(x)), end: pts[pts.length - 1] };
}

// A hill-climb world: the vehicle, hills, ⭐ to collect along the way and a distance meter.
function hillWorld(make, seed) {
  const s = emptyScene();
  const h = hills(-6, 700, seed);
  const v = make(-10, 0);
  s.bodies.push(...v.bodies, ...h.bodies);
  s.joints.push(...v.joints);
  for (let x = 20; x < 690; x += 25) s.bodies.push(star(x, h.heightAt(x) + 2.2));
  s.followId = v.bodies.find((b) => b.kind === 'poly').id; // camera follows the car
  s.odometer = true;
  return s;
}

TEMPLATES.hillclimb = { label: 'Hill climb', icon: '🚙', make: () => hillWorld(jeep, 1) };
TEMPLATES.dirtbike = { label: 'Dirt bike', icon: '🏍️', make: () => hillWorld(bike, 2) };
