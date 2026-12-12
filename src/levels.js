// Challenge levels. Level parts are `locked` (can't be moved or erased);
// the 👑 hero has to reach the 🎯 goal. Stars are a bonus.
import { emptyScene, circle, box, line, poly, water, goal, star, joint, button, wire } from './scene.js';
import { jeep, hills } from './hillclimb.js';

const lock = (b) => ({ ...b, locked: true });
const wall = (x, y, w, h, color = '#8d6e63') => lock({ ...box(x, y, w, h, 'normal', color), fixed: true });
const hero = (b) => lock({ ...b, hero: true });

function level(id, extra) {
  const s = emptyScene();
  s.level = id;
  s.bodies.push(...extra.bodies);
  s.joints.push(...(extra.joints || []).map((j) => ({ ...j, locked: true })));
  s.wires.push(...(extra.wires || []).map((w) => ({ ...w, locked: true })));
  if (extra.blockedTools) s.blockedTools = extra.blockedTools;
  if (extra.gravity === false) s.gravity = false;
  s.goalText = extra.goalText;
  s.followId = extra.bodies.find((b) => b.hero)?.id ?? null; // camera follows the hero
  return s;
}

export const LEVELS = [
  {
    id: 'ramp', title: 'Over the wall', icon: '🧱',
    goalText: 'Get the 👑 ball into the 🎯 basket. Tip: draw a 🛝 ramp!',
    make() {
      return level('ramp', {
        goalText: this.goalText,
        bodies: [
          lock(line(-12, 7, [{ x: 0, y: 0 }, { x: 5, y: -2 }])),
          hero(circle(-11.3, 7.9, 0.5, 'normal', '#ffb703')),
          wall(0, 2, 0.6, 4),
          wall(5.35, 1.25, 0.3, 2.5), wall(8.65, 1.25, 0.3, 2.5),
          lock(goal(7, 1.25, 3, 2.5)),
          lock(star(-3.5, 5.5)), lock(star(0, 5.6)), lock(star(3.5, 4.8)),
        ],
      });
    },
  },
  {
    id: 'bridge', title: 'Build a bridge', icon: '🌉',
    goalText: 'Help the 👑 ball cross the gap to the 🎯 flag!',
    make() {
      return level('bridge', {
        goalText: this.goalText,
        bodies: [
          wall(-9, 2, 10, 4, '#a1785a'), wall(9, 2, 10, 4, '#a1785a'),
          lock(line(-14, 6, [{ x: 0, y: 0 }, { x: 8, y: -2 }])),
          hero(circle(-13.3, 6.7, 0.5, 'normal', '#ffb703')),
          lock(goal(10, 5.25, 3, 2.5)), wall(11.7, 5, 0.4, 2),
          lock(star(-2, 5)), lock(star(0, 5)), lock(star(2, 5)),
        ],
      });
    },
  },
  {
    id: 'sky', title: 'To the sky', icon: '🚀',
    goalText: 'Send the 👑 box up into the 🎯 cloud. Tip: try a 🚀 rocket or a 🌀 spring!',
    make() {
      return level('sky', {
        goalText: this.goalText,
        bodies: [
          hero(box(0, 0.5, 1, 1, 'normal', '#ffb703')),
          lock(goal(0, 10, 4, 2)),
          lock(star(0, 3.5)), lock(star(0, 6)), lock(star(0, 8.2)),
        ],
      });
    },
  },
  {
    id: 'pond', title: 'Cross the pond', icon: '🦆',
    goalText: 'The 👑 boat floats! Get it across the water to the 🎯 flag. Tip: 🚀',
    make() {
      return level('pond', {
        goalText: this.goalText,
        bodies: [
          wall(-10, 1.5, 8, 3, '#a1785a'), wall(10, 1.1, 8, 2.2, '#a1785a'),
          lock(water(0, 1.2, 12, 2.4)),
          lock(line(-14, 7.5, [{ x: 0, y: 0 }, { x: 8, y: -4.5 }])),
          hero(box(-13, 8.6, 1.4, 0.8, 'light', '#ffb703')),
          lock(goal(10, 3.45, 3, 2.5)), wall(11.7, 3.2, 0.4, 2),
          lock(star(-3, 3.2)), lock(star(0, 3.2)), lock(star(3, 3.2)),
        ],
      });
    },
  },
  {
    id: 'seesaw', title: 'Seesaw launch', icon: '🎢',
    goalText: 'Launch the 👑 ball up into the 🎯 box! Tip: drop something 🪨 heavy on the other end of the seesaw',
    make() {
      // the plank rests tilted with its left end on the ground; a lip keeps the ball from rolling off
      const tilt = 0.371, rot = (x, y) => ({ x: x * Math.cos(tilt) - y * Math.sin(tilt), y: 1.6 + x * Math.sin(tilt) + y * Math.cos(tilt) });
      const plank = lock({ ...poly(0, 1.6, [{ x: -4, y: -0.15 }, { x: 4, y: -0.15 }, { x: 4, y: 0.15 }, { x: -3.6, y: 0.15 }, { x: -3.6, y: 0.6 }, { x: -4, y: 0.6 }], 'normal', '#a1785a'), angle: tilt });
      const ballAt = rot(-3.15, 0.56);
      return level('seesaw', {
        goalText: this.goalText,
        blockedTools: ['rocket'],
        bodies: [
          wall(0, 0.6, 0.5, 1.2, '#78909c'),
          plank,
          hero(circle(ballAt.x, ballAt.y, 0.4, 'light', '#ffb703')),
          lock(goal(0.8, 6.55, 4, 2.5)),
          lock(star(-3.0, 2.7)), lock(star(-2.5, 4.0)), lock(star(-1.9, 4.8)),
        ],
        joints: [joint('hinge', null, { x: 0, y: 1.6 }, plank.id, { x: 0, y: 0 })],
      });
    },
  },
  {
    id: 'buttoncar', title: 'Push the button', icon: '🔘',
    goalText: 'The 👑 car only drives when the 🔘 button is pressed. Press it – and drive to the 🎯 flag!',
    make() {
      const car = hero(box(-6, 2.2, 3.2, 0.7, 'heavy', '#ff6b6b'));
      const w1 = lock(circle(-7.1, 1.3, 0.65, 'normal', '#444b5a')), w2 = lock(circle(-4.9, 1.3, 0.65, 'normal', '#444b5a'));
      const m1 = joint('motor', car.id, { x: -1.1, y: -0.9 }, w1.id, { x: 0, y: 0 }, { speed: -8 });
      const m2 = joint('motor', car.id, { x: 1.1, y: -0.9 }, w2.id, { x: 0, y: 0 }, { speed: -8 });
      const btn = lock(button(-1, 0.2));
      return level('buttoncar', {
        goalText: this.goalText,
        blockedTools: ['rocket', 'motor'],
        bodies: [
          car, w1, w2, btn,
          wall(-1, 5.5, 3, 0.4), lock(circle(-1.6, 6.2, 0.5, 'heavy', '#4d96ff')),
          lock(goal(9, 1.5, 3, 3)), wall(10.7, 1.5, 0.4, 3),
          lock(star(1.5, 1.5)), lock(star(4, 1.5)), lock(star(6.5, 1.5)),
        ],
        joints: [m1, m2],
        wires: [wire(btn.id, m1.id), wire(btn.id, m2.id)],
      });
    },
  },
  {
    id: 'drive', title: 'Drive home', icon: '🕹️',
    goalText: 'Drive the 👑 car to the 🎯 flag! Hold → to go, ← to back up (or use the buttons at the bottom)',
    make() {
      const keys = { key: 'ArrowRight', keyBack: 'ArrowLeft', keyMode: 'hold' };
      const car = hero(box(-12, 2.2, 3.2, 0.7, 'heavy', '#ff6b6b'));
      const w1 = lock(circle(-13.1, 1.3, 0.65, 'rubber', '#444b5a')), w2 = lock(circle(-10.9, 1.3, 0.65, 'rubber', '#444b5a'));
      return level('drive', {
        goalText: this.goalText,
        blockedTools: ['rocket', 'motor', 'car', 'wheel'],
        bodies: [
          car, w1, w2,
          lock(line(-6, 0, [{ x: 0, y: 0 }, { x: 4, y: 1.6 }, { x: 8, y: 0 }])),           // a hill
          lock(line(6, 0, [{ x: 0, y: 0 }, { x: 5, y: 2.2 }])),                           // a jump…
          wall(16.5, 0.3, 3, 0.6, '#a1785a'),                                           // …over a log
          lock(line(22, 0, [{ x: 0, y: 0 }, { x: 6, y: 2.4 }, { x: 13, y: 2.4 }])),       // up onto the top
          lock(goal(32, 3.9, 3, 3)), wall(33.7, 3.9, 0.4, 3),
          lock(star(-2, 2.6)), lock(star(14, 4.2)), lock(star(26, 3.6)),
        ],
        joints: [
          joint('motor', car.id, { x: -1.1, y: -0.9 }, w1.id, { x: 0, y: 0 }, { speed: -8, ...keys }),
          joint('motor', car.id, { x: 1.1, y: -0.9 }, w2.id, { x: 0, y: 0 }, { speed: -8, ...keys }),
        ],
      });
    },
  },
  {
    id: 'hills', title: 'Hill climb', icon: '🏔️',
    goalText: 'Drive over the hills to the 🎯 flag. ← → also tip the car in the air – don’t land on your head!',
    make() {
      const v = jeep(-10, 0), h = hills(-6, 150, 3, 0.55);
      const body = v.bodies.find((b) => b.kind === 'poly');
      const e = h.end;
      return level('hills', {
        goalText: this.goalText,
        blockedTools: ['rocket', 'motor', 'car', 'bike', 'wheel'],
        bodies: [
          ...v.bodies.map((b) => (b === body ? hero(b) : lock(b))), ...h.bodies.map(lock),
          lock(goal(e.x - 4, e.y + 1.6, 3, 3)),
          ...[35, 75, 115].map((x) => lock(star(x, h.heightAt(x) + 2.2))),
        ],
        joints: v.joints,
      });
    },
  },
  {
    id: 'space', title: 'Space trip', icon: '🌌',
    goalText: 'No gravity up here! Float the 👑 ball over to the 🎯 space station',
    make() {
      return level('space', {
        goalText: this.goalText,
        gravity: false,
        bodies: [
          hero(circle(-8, 5, 0.5, 'normal', '#ffb703')),
          lock(goal(8, 5, 3, 3)),
          lock(star(-4, 5)), lock(star(0, 6.5)), lock(star(4, 5)),
        ],
      });
    },
  },
  {
    id: 'topple', title: 'Topple the tower', icon: '🗼',
    goalText: 'Knock the 👑 box off the tower down to the 🎯 ground! Tip: roll a ball down a 🛝 ramp at it',
    make() {
      return level('topple', {
        goalText: this.goalText,
        bodies: [
          lock(box(2, 2.5, 0.6, 5, 'normal', '#a1785a')),
          hero(box(2, 5.5, 1, 1, 'normal', '#ffb703')),
          lock(goal(-1.9, 1, 6.2, 2)), lock(goal(5.2, 1, 5.6, 2)),
          lock(star(-6, 3)), lock(star(-3, 3)), lock(star(0, 3)),
        ],
      });
    },
  },
];

export const levelIndex = (id) => LEVELS.findIndex((l) => l.id === id);
