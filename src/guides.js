// "Learn" guides: each opens a world to practise in and walks through building something, step by step.
// They share the tour box with the first-visit tour (tutorial.js) but don't wait for you – Back / Next.
import { $, nav, openScene, state, updateUI } from './app.js';
import { TEMPLATES, box, emptyScene } from './scene.js';
import { highlight, clearHighlight, endTutorial } from './tutorial.js';

const base = () => { const s = emptyScene(); s.bodies.push({ ...box(2, 2, 7, 1, 'normal', '#8d6e63'), fixed: true }); return s; };
const board = () => { const s = emptyScene(); s.bodies.push({ ...box(1, 3, 9, 5, 'normal', '#d7ccc8'), fixed: true }); return s; };

export const GUIDES = [
  { id: 'basics', title: 'The basics', icon: 'graduation', color: '#2563eb', time: '2 min', desc: 'Make a ball, draw a ramp, press play.', tour: true },
  {
    id: 'linkage', title: 'Build a linkage', icon: 'rod', color: '#7c3aed', time: '5 min', name: 'My linkage',
    desc: 'Bars and pins that turn spinning into swinging.',
    scene: base,
    steps: [
      ['A linkage is bars joined by pins. You will build a four-bar linkage on this brown base.', null],
      ['Open Mechanical on the left and pick Rod.', '[data-tool="rod"]'],
      ['Drag from the left end of the base straight up, about 1 m. Its bottom end pins itself to the base. This short bar is the crank.', null],
      ["Start on the crank's top hole and drag to the right and a little up. This is the coupler.", null],
      ["Start on the coupler's end hole and drag down onto the base. This is the rocker.", null],
      ["Open Vehicles, pick Motor and tap the crank's bottom pin. The pin becomes a motor.", '[data-tool="motor"]'],
      ['Press Play! The crank turns round and the rocker swings back and forth.', '#btn-play'],
      ['Extra: Mechanical › Pen, then tap the coupler. Play again and it draws the coupler’s path.', '[data-tool="marker"]'],
    ],
  },
  {
    id: 'gears', title: 'Gears', icon: 'cog', color: '#ea580c', time: '4 min', name: 'My gears',
    desc: 'Small gears turn fast, big gears turn strong.',
    scene: board,
    steps: [
      ['Gears are wheels with teeth. When two touch, turning one turns the other. Let’s make two on this board.', null],
      ['Open Mechanical and pick Gear. Tap on the board: a gear on a pin.', '[data-tool="gear"]'],
      ['Tap again right next to it – the new gear slides over so the teeth mesh. (Drag instead of tapping for a bigger gear.)', null],
      ['You can also turn any ball into a gear: tap it with Move and press Gear in the bar at the top.', '[data-group="move"]'],
      ["Open Vehicles, pick Motor and tap the first gear's pin, then press Play: the other gear turns the opposite way.", '[data-tool="motor"]'],
      ['Try a bigger second gear (drag the blue dot to resize it). Twice the teeth turns half as fast – but twice as strong.', null],
    ],
  },
  {
    id: 'logic', title: 'Buttons and wires', icon: 'cable', color: '#0d9488', time: '3 min', name: 'Button car',
    desc: 'Make a car wait until something presses a button.',
    scene: () => TEMPLATES.car.make(),
    steps: [
      ['This car drives off as soon as you press Play. Let’s make it wait for a button.', null],
      ['Open Game, pick Button and tap on the ground a little to the left of the car.', '[data-tool="button"]'],
      ['Pick Wire. Tap the button, then tap one of the car’s motors (the yellow rings). Do the same for the other motor.', '[data-tool="wire"]'],
      ['Press Play – the car waits. Grab a ball (or the car!) and drop it on the button.', '#btn-play'],
      ['Tap the button with Move: it can also Stop or Flip the motors instead of starting them.', '[data-group="move"]'],
    ],
  },
  {
    id: 'keys', title: 'Drive with the keys', icon: 'gamepad', color: '#2563eb', time: '3 min', name: 'Key car',
    desc: 'Give a car arrow keys and drive it yourself.',
    scene: () => TEMPLATES.car.make(),
    steps: [
      ['This car drives off by itself. Let’s give it keys so you can drive it.', null],
      ['Pick Move and tap one of the car’s motors (the yellow ring on a wheel). Then press Properties in the bar above it.', '[data-group="move"]'],
      ['Under Keys, press Set key and then press → on your keyboard. Press the Back key button and press ←.', null],
      ['Do the same for the other motor, so both wheels listen to the keys.', null],
      ['Press Play and hold → to drive, ← to back up. On a tablet, use the big buttons at the bottom.', '#btn-play'],
      ['Try How: “holds still when let go” on an arm, or “tap to switch on and off”. Rockets can have keys too!', null],
    ],
  },
  {
    id: 'challenge', title: 'Make your own challenge', icon: 'flag', color: '#ca8a04', time: '4 min', name: 'My challenge',
    desc: 'A hero, a goal and some stars – then share it.',
    scene: emptyScene,
    steps: [
      ['A challenge has a hero that has to reach a goal. Let’s make one a friend can play.', null],
      ['Make a ball (Shapes › Ball) up on the left. Pick Move, tap it and press Hero.', '[data-tool="circle"]'],
      ['Open Game, pick Goal and drag a box far over on the right.', '[data-tool="goal"]'],
      ['Game › Star: tap to put a few bonus stars along the way.', '[data-tool="star"]'],
      ['Add something in the way – a wall (Structures › Wall) or a gap to cross.', '[data-tool="wall"]'],
      ['Press Play to test it. When the hero reaches the goal you win!', '#btn-play'],
      ['Happy with it? Share gives you a link and a QR code for a friend.', '#btn-share'],
    ],
  },
  {
    id: 'water', title: 'Floating and sinking', icon: 'waves', color: '#0284c7', time: '3 min', name: 'Pool test',
    desc: 'What floats? Try light, heavy and boats.',
    scene: () => TEMPLATES.pool.make(),
    steps: [
      ['Things in water float if they are lighter than water, and sink if they are heavier.', null],
      ['Open Materials on the left and pick Wood. Then make a box above the water and press Play – wood floats.', '[data-group="materials"]'],
      ['Stop, pick Metal in Materials, make another box and Play again. Which one sinks?', '#btn-stop'],
      ['Extra: tap a box with Move, press Properties and change its Density. Under 1000 kg/m³ floats, over 1000 sinks.', null],
      ['Parts has a sail boat – drop it in the water. It stays upright!', '[data-group="parts"]'],
      ['Turn on View › Show forces to see the water pushing things up.', '#btn-view'],
    ],
  },
];

let guide = null, at = 0;

export function startGuide(id) {
  const g = GUIDES.find((x) => x.id === id);
  if (!g) return;
  endTutorial(false);
  openScene(g.scene(), { name: g.name });
  if (id === 'linkage' || id === 'gears') state.snap = true;
  nav.editor();
  guide = g; at = 0;
  document.body.classList.add('guiding');
  show();
}

function show() {
  const [text, target] = guide.steps[at];
  $('coach-text').textContent = text;
  $('coach-dots').textContent = guide.steps.map((_, k) => (k === at ? '●' : '○')).join(' ');
  $('coach-back').hidden = at === 0;
  $('coach-next').hidden = at === guide.steps.length - 1;
  $('coach-done').hidden = at !== guide.steps.length - 1;
  $('coach-done').textContent = 'Done';
  $('coach-levels').hidden = true;
  $('coach-skip').hidden = false;
  $('coach-skip').textContent = 'Close';
  $('coach').hidden = false;
  highlight(target);
  updateUI();
}

export function endGuide() {
  if (!guide) return;
  guide = null;
  document.body.classList.remove('guiding');
  clearHighlight();
  $('coach').hidden = true;
}
export const guideOpen = () => !!guide;

export function setupGuides() {
  $('coach-next').onclick = () => { if (guide && at < guide.steps.length - 1) { at++; show(); } };
  $('coach-back').onclick = () => { if (guide && at > 0) { at--; show(); } };
  // keep the highlight on the right button as flyouts open and close
  setInterval(() => { if (guide) highlight(guide.steps[at][1]); }, 300);
}
