// Challenges: stars, goals, winning, the levels menu and best scores.
import * as sound from './sound.js';
import { LEVELS, levelIndex } from './levels.js';
import { $, flash, nav, openScene, physics, state, stop, updateUI } from './app.js';

physics.onSensor = (sb, other) => {
  if (state.mode !== 'run' || !sb) return;
  if (sb.kind === 'star' && !state.collected.has(sb.id)) {
    state.collected.add(sb.id);
    sound.star();
    const total = state.scene.bodies.filter((b) => b.kind === 'star').length;
    flash(`⭐ ${state.collected.size} of ${total}!`);
    updateBanner();
  }
  if (sb.kind === 'water') {
    const v = other.getLinearVelocity();
    const speed = Math.hypot(v.x, v.y);
    if (speed > 2.5) sound.splash(speed / 10);
  }
};
physics.onBreak = () => { sound.snap(); flash('💥 Snap!'); };
physics.onCrash = () => { sound.shatter(); flash('💥 Driver down! Press ⏹ Stop to try again'); };
physics.onShatter = (point, sb) => {
  sound.shatter();
  flash(sb.hero ? '💥 Oh no, the hero broke! Press ⏹ Stop to try again' : '💥 Crash! The glass broke');
};
physics.onButton = (sb) => {
  sound.press();
  flash({ start: '🔘 Click! Go go go!', stop: '🔘 Click! Stop!', flip: '🔘 Click! Turn around!' }[sb.action ?? 'start']);
};

// ---------------------------------------------------------------- challenges
export function loadBest() { try { return JSON.parse(localStorage.getItem('physix.best')) || {}; } catch { return {}; } }
export function saveBest(id, stars) {
  const best = loadBest();
  best[id] = Math.max(best[id] ?? -1, stars);
  try { localStorage.setItem('physix.best', JSON.stringify(best)); } catch { /* ignore */ }
}
export const starRow = (got, total) => '⭐'.repeat(got) + '☆'.repeat(Math.max(0, total - got));

// How many challenges are done (any stars count) – for the start page.
export function challengeProgress() {
  const best = loadBest();
  return { done: LEVELS.filter((l) => best[l.id] != null).length, total: LEVELS.length };
}

export function loadLevel(id) {
  const lvl = LEVELS[levelIndex(id)];
  if (!lvl) return;
  $('win').hidden = true;
  openScene(lvl.make(), { name: lvl.title });
  nav.editor();             // the goal is shown in the banner at the top
}

export function updateBanner() {
  const el = $('level-banner');
  const text = state.scene.goalText;
  el.hidden = !text;
  if (!text) return;
  const total = state.scene.bodies.filter((b) => b.kind === 'star').length;
  el.textContent = total ? `${text}   ${starRow(state.collected.size, total)}` : text;
}

export function checkGoal(dt) {
  if (state.won || physics.crashed) return; // a driver who is down can't win
  const goals = state.scene.bodies.filter((b) => b.kind === 'goal');
  if (!goals.length) return;
  const heroIds = state.scene.bodies.filter((b) => b.hero).map((b) => b.id);
  const movers = heroIds.length
    ? heroIds.map((id) => physics.bodies.get(id)).filter(Boolean)   // a broken hero can't win
    : physics.order.filter((b) => b.isDynamic());
  const inside = movers.some((b) => {
    const p = b.getPosition();
    return goals.some((g) => Math.abs(p.x - g.x) <= g.w / 2 && Math.abs(p.y - g.y) <= g.h / 2);
  });
  state.goalTimer = inside ? state.goalTimer + dt : 0;
  if (state.goalTimer > 0) win(); // just touching the goal counts – fast rockets fly through quickly
}

export function win() {
  state.won = true;
  state.paused = true;
  sound.win();
  const total = state.scene.bodies.filter((b) => b.kind === 'star').length;
  const got = state.collected.size;
  if (state.scene.level) saveBest(state.scene.level, got);
  $('win-stars').textContent = total ? starRow(got, total) : '🎉';
  const i = levelIndex(state.scene.level);
  $('win-next').hidden = !(i >= 0 && i + 1 < LEVELS.length);
  $('win').hidden = false;
  updateUI();
}
