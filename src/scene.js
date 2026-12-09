// Scene model: plain JSON, the single source of truth.
// The physics world is always rebuilt from this, so "Stop" can restore the setup exactly.

export const MATERIALS = {
  normal: { label: 'Normal', icon: '🧱', density: 1.0, friction: 0.5, restitution: 0.15 },
  bouncy: { label: 'Bouncy', icon: '🏀', density: 0.8, friction: 0.4, restitution: 0.85 },
  ice:    { label: 'Slippy', icon: '🧊', density: 0.9, friction: 0.0, restitution: 0.05 },
  heavy:  { label: 'Heavy',  icon: '🪨', density: 6.0, friction: 0.7, restitution: 0.05 },
  light:  { label: 'Light',  icon: '🎈', density: 0.15, friction: 0.4, restitution: 0.3 },
};

export const PALETTE = ['#ff6b6b', '#ffd93d', '#6bcb77', '#4d96ff', '#c77dff', '#ff9f45', '#2ec4b6', '#f15bb5'];

let counter = 0;
export const uid = () => Date.now().toString(36) + (counter++).toString(36);

let colorIndex = 0;
export const nextColor = () => PALETTE[colorIndex++ % PALETTE.length];

export const clone = (o) => JSON.parse(JSON.stringify(o));

function ground() {
  return {
    id: 'ground', kind: 'ground', x: 0, y: 0, angle: 0, fixed: true,
    points: [{ x: -200, y: 0 }, { x: 200, y: 0 }],
    material: 'normal', color: '#6bbf59',
  };
}

export function emptyScene() {
  return { version: 1, gravity: true, bodies: [ground()], joints: [], thrusters: [], wires: [] };
}

// ---------- body helpers ----------
export const circle = (x, y, r, material = 'normal', color = nextColor()) =>
  ({ id: uid(), kind: 'circle', x, y, angle: 0, r, fixed: false, material, color });

export const box = (x, y, w, h, material = 'normal', color = nextColor(), angle = 0) =>
  ({ id: uid(), kind: 'box', x, y, angle, w, h, fixed: false, material, color });

export const line = (x, y, points, color = '#8d6e63') =>
  ({ id: uid(), kind: 'line', x, y, angle: 0, points, fixed: true, material: 'normal', color });

export const poly = (x, y, points, material = 'normal', color = nextColor()) =>
  ({ id: uid(), kind: 'poly', x, y, angle: 0, points, fixed: false, material, color });

// Areas: water (things float), goal (bring the hero here), star (collect it)
export const water = (x, y, w, h) => ({ id: uid(), kind: 'water', x, y, angle: 0, w, h, fixed: true, material: 'normal', color: '#4d96ff' });
export const goal = (x, y, w, h) => ({ id: uid(), kind: 'goal', x, y, angle: 0, w, h, fixed: true, material: 'normal', color: '#6bcb77' });
export const star = (x, y) => ({ id: uid(), kind: 'star', x, y, angle: 0, fixed: true, material: 'normal', color: '#ffc300' });

// A button: pressed when something touches it. Its wires tell motors/rockets what to do:
// action 'start' (they wait until pressed), 'stop' or 'flip' (change direction).
export const button = (x, y, action = 'start') => ({ id: uid(), kind: 'button', x, y, angle: 0, w: 1.2, h: 0.4, fixed: true, material: 'normal', color: '#ff6b6b', action });
export const wire = (from, to) => ({ id: uid(), from, to });

// A rocket stuck on a body: `local` point on the body, pushing along local `dir`.
export const rocket = (body, local, dir) => ({ id: uid(), body, local, dir, power: 1 });

// Joints: a/b are body ids (null = attached to the background).
// la/lb are anchors local to that body (or world points when the body is null).
export const joint = (kind, a, la, b, lb, extra = {}) =>
  ({ id: uid(), kind, a, la, b, lb, ...extra });

// ---------- templates ----------
export const TEMPLATES = {
  empty: { label: 'Empty', icon: '📄', make: emptyScene },

  car: {
    label: 'Car', icon: '🚗',
    make() {
      const s = emptyScene();
      const body = box(0, 2.2, 3.2, 0.7, 'heavy', '#ff6b6b');
      const w1 = circle(-1.1, 1.3, 0.65, 'normal', '#444b5a');
      const w2 = circle(1.1, 1.3, 0.65, 'normal', '#444b5a');
      const ramp = line(6, 0, [{ x: 0, y: 0 }, { x: 6, y: 2 }, { x: 9, y: 2 }]);
      s.bodies.push(body, w1, w2, ramp);
      s.joints.push(
        joint('motor', body.id, { x: -1.1, y: -0.9 }, w1.id, { x: 0, y: 0 }, { speed: -8 }),
        joint('motor', body.id, { x: 1.1, y: -0.9 }, w2.id, { x: 0, y: 0 }, { speed: -8 }),
      );
      for (let i = 0; i < 6; i++) s.bodies.push(box(16, 0.5 + i, 1, 1));
      s.followId = body.id; // camera follows the car
      return s;
    },
  },

  dominoes: {
    label: 'Dominoes', icon: '🁢',
    make() {
      const s = emptyScene();
      s.bodies.push(line(-14, 9, [{ x: 0, y: 0 }, { x: 6, y: -6 }, { x: 9, y: -7.5 }]));
      s.bodies.push(circle(-13.4, 9.8, 0.6, 'heavy', '#4d96ff'));
      for (let i = 0; i < 12; i++) s.bodies.push(box(-3 + i * 1.3, 1.0, 0.3, 2.0, 'normal', PALETTE[i % PALETTE.length]));
      return s;
    },
  },

  pool: {
    label: 'Pool', icon: '🏊',
    make() {
      const s = emptyScene();
      const w1 = box(-7.2, 2, 0.4, 4, 'normal', '#8d6e63'), w2 = box(7.2, 2, 0.4, 4, 'normal', '#8d6e63');
      w1.fixed = w2.fixed = true;
      s.bodies.push(w1, w2, water(0, 1.6, 14, 3.2));
      const kinds = ['light', 'ice', 'bouncy', 'normal', 'heavy'];
      kinds.forEach((m, i) => s.bodies.push(box(-5 + i * 2.5, 6, 1.2, 1.2, m)));
      s.bodies.push(circle(-3.7, 9, 0.6, 'light'), circle(3.7, 9, 0.6, 'heavy'));
      return s;
    },
  },

  cradle: {
    label: 'Swing balls', icon: '🎱',
    make() {
      const s = emptyScene();
      const top = 7, len = 4.5, r = 0.5;
      for (let i = 0; i < 5; i++) {
        const ax = -2 + i * 2 * r;
        let bx = ax, by = top - len;
        if (i === 0) { bx = ax - len * Math.sin(Math.PI / 3); by = top - len * Math.cos(Math.PI / 3); }
        const ball = circle(bx, by, r * 0.99, 'normal', '#b0bec5');
        ball.material = 'bouncy';
        s.bodies.push(ball);
        s.joints.push(joint('rope', null, { x: ax, y: top }, ball.id, { x: 0, y: 0 }));
      }
      s.bodies.push(box(0, top + 0.15, 7, 0.3, 'normal', '#8d6e63'));
      s.bodies[s.bodies.length - 1].fixed = true;
      return s;
    },
  },
};
