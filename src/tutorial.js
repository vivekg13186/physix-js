// The tour: a few tiny guided steps. Each step points at a button and waits until it has been done.
// It is offered on the start page the first time, and View › "Take the tour again" starts it any time.
import { $, state, openScene, nav, updateUI } from './app.js';
import { emptyScene } from './scene.js';
import { endGuide, guideOpen } from './guides.js';

const DONE_KEY = 'physix.tutorial.done';
const count = (kind) => state.scene.bodies.filter((b) => b.kind === kind).length;

const STEPS = [
  { text: "Hi! Let's build something. Open Shapes on the left and pick Ball.", target: '[data-tool="circle"]', done: () => state.tool === 'circle' },
  { text: 'Now tap high up in the sky to make a ball.', target: null, done: () => count('circle') >= 1 },
  { text: 'Press Play and watch it fall!', target: '#btn-play', done: () => state.mode === 'run' },
  { text: 'Press Stop – everything jumps back to where it started.', target: '#btn-stop', done: () => state.mode === 'edit' },
  { text: 'Open Shapes again, pick Ramp, and draw a slide under your ball.', target: '[data-tool="pen"]', done: () => count('line') >= 1 },
  { text: 'Press Play again – watch it roll down your slide!', target: '#btn-play', done: () => state.mode === 'run' },
  { text: "You're a builder! Your project saves itself. The start page (top left) has Challenges and more guides.", target: '#btn-home', final: true },
];

let step = -1;
let timer = 0;

export const tutorialSeen = () => { try { return localStorage.getItem(DONE_KEY) === '1'; } catch { return true; } };

// Point at a button. A tool hidden inside a closed group: point at the group's button instead.
export function highlight(sel) {
  let el = sel ? document.querySelector(sel) : null;
  if (el && el.closest('.flyout')?.hidden) {
    const tool = el.dataset.tool;
    el = [...document.querySelectorAll('.tool-group')].find((g) => document.querySelector(`.flyout[data-flyout="${g.dataset.group}"] [data-tool="${tool}"]`)) || el;
  }
  document.querySelectorAll('.coach-target').forEach((x) => { if (x !== el) x.classList.remove('coach-target'); });
  el?.classList.add('coach-target');
}
export function clearHighlight() { document.querySelectorAll('.coach-target').forEach((el) => el.classList.remove('coach-target')); }

export function startTutorial() {
  if (guideOpen()) endGuide();
  openScene(emptyScene(), { name: 'My first build' });
  nav.editor();
  show(0);
  clearInterval(timer);
  timer = setInterval(tick, 200);
}

function tick() {
  const s = STEPS[step];
  if (!s) return;
  if (!s.final && s.done()) { show(step + 1); return; }
  highlight(s.target); // the group's flyout may have opened or closed
}

function show(i) {
  step = i;
  const s = STEPS[i];
  $('coach-text').textContent = s.text;
  $('coach-dots').textContent = STEPS.map((_, k) => (k === i ? '●' : '○')).join(' ');
  $('coach-skip').hidden = !!s.final;
  $('coach-skip').textContent = 'Skip';
  $('coach-done').hidden = !s.final;
  $('coach-done').textContent = "Let's go!";
  $('coach-levels').hidden = !s.final;
  $('coach-back').hidden = true;
  $('coach-next').hidden = true;
  highlight(s.target);
  $('coach').hidden = false;
  document.body.classList.add('coaching');
  updateUI();
}

export function endTutorial(markSeen = true) {
  if (step < 0) return;
  clearInterval(timer);
  step = -1;
  clearHighlight();
  $('coach').hidden = true;
  document.body.classList.remove('coaching');
  if (markSeen) { try { localStorage.setItem(DONE_KEY, '1'); } catch { /* ignore */ } }
}
export const tutorialOpen = () => step >= 0;

export function setupTutorial() {
  $('btn-help').onclick = () => { document.getElementById('view-menu').hidden = true; startTutorial(); };
  const close = () => { if (tutorialOpen()) endTutorial(); else endGuide(); };
  $('coach-skip').onclick = close;
  $('coach-done').onclick = close;
  $('coach-levels').onclick = () => { endTutorial(); nav.home('challenges'); };
}
