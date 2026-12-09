// First-time tutorial: a few tiny guided steps. Each step highlights a button and waits until
// the child has done it. Starts on the very first visit; ❓ starts it again any time.
import { $, state, setScene, cam, updateUI, stop } from './app.js';
import { emptyScene } from './scene.js';
import { showLevels } from './challenges.js';

const DONE_KEY = 'physix.tutorial.done';
const count = (kind) => state.scene.bodies.filter((b) => b.kind === kind).length;

const STEPS = [
  { text: "👋 Hi! Let's build something. Tap the ⚽ Ball button.", target: '[data-tool="circle"]', done: () => state.tool === 'circle' },
  { text: '👆 Now tap high up in the sky to make a ball.', target: null, done: () => count('circle') >= 1 },
  { text: '▶ Press Play and watch it fall!', target: '#btn-play', done: () => state.mode === 'run' },
  { text: '⏹ Press Stop – everything jumps back to where it started.', target: '#btn-stop', done: () => state.mode === 'edit' },
  { text: '✏️ Tap Ramp, then draw a slide under your ball with your finger.', target: '[data-tool="pen"]', done: () => count('line') >= 1 },
  { text: '▶ Press Play again – watch it roll down your slide!', target: '#btn-play', done: () => state.mode === 'run' },
  { text: "🎉 You're a builder! Try the 🏆 Challenges, or build anything you like.", target: '#btn-levels', final: true },
];

let step = -1;
let timer = 0;

export const tutorialSeen = () => { try { return localStorage.getItem(DONE_KEY) === '1'; } catch { return true; } };

export function startTutorial() {
  if (state.mode === 'run') stop();
  state.selectedId = null;
  state.selectedJointId = null;
  state.tool = 'hand';
  setScene(emptyScene());
  cam.reset();
  updateUI();
  show(0);
  clearInterval(timer);
  timer = setInterval(tick, 200);
}

function tick() {
  const s = STEPS[step];
  if (s && !s.final && s.done()) show(step + 1);
}

function show(i) {
  document.querySelectorAll('.coach-target').forEach((el) => el.classList.remove('coach-target'));
  step = i;
  const s = STEPS[i];
  $('coach-text').textContent = s.text;
  $('coach-dots').textContent = STEPS.map((_, k) => (k === i ? '●' : '○')).join(' ');
  $('coach-skip').hidden = !!s.final;
  $('coach-done').hidden = !s.final;
  $('coach-levels').hidden = !s.final;
  if (s.target) document.querySelector(s.target)?.classList.add('coach-target');
  $('coach').hidden = false;
  document.body.classList.add('coaching');
}

export function endTutorial() {
  clearInterval(timer);
  step = -1;
  document.querySelectorAll('.coach-target').forEach((el) => el.classList.remove('coach-target'));
  $('coach').hidden = true;
  document.body.classList.remove('coaching');
  try { localStorage.setItem(DONE_KEY, '1'); } catch { /* ignore */ }
}

export function setupTutorial() {
  $('btn-help').onclick = startTutorial;
  $('coach-skip').onclick = endTutorial;
  $('coach-done').onclick = endTutorial;
  $('coach-levels').onclick = () => { endTutorial(); showLevels(); };
}
