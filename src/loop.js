// The frame loop: physics steps, smooth drawing, camera, trails, motor/rocket sounds, collision sounds.
import * as sound from './sound.js';
import { render } from './render.js';
import { $, MAX_STEPS_PER_FRAME, STEP, cam, canvas, ctx, physics, state } from './app.js';
import { gesture } from './input.js';
import { checkGoal } from './challenges.js';
import { recordGraph, drawGraph } from './learn.js';

// ---------------------------------------------------------------- main loop
export function resize() {
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(canvas.clientWidth * dpr);
  canvas.height = Math.round(canvas.clientHeight * dpr);
}
window.addEventListener('resize', resize);
// the stage changes size when the side panel opens or closes, not only when the window does
if (window.ResizeObserver) new ResizeObserver(() => resize()).observe(canvas);

// Collisions make a sound: harder hits are louder, bouncy things go "boing".
physics.onImpact = (dv, A, B) => {
  if (dv < 1.5) return;
  const body = A.isDynamic() ? A : B;
  const sb = body.getUserData(), other = (body === A ? B : A).getUserData();
  if (!sb) return;
  const size = sb.kind === 'circle' ? sb.r : sb.kind === 'box' ? Math.max(sb.w, sb.h) / 2 : 0.5;
  const mats = [sb.material, other?.material];
  const kind = mats.includes('glass') ? 'glass' : mats.includes('metal') || mats.includes('magnet') ? 'metal'
    : mats.includes('sticky') ? 'sticky' : mats.includes('rubber') ? 'rubber' : mats.includes('bouncy') ? 'boing' : 'knock';
  sound.hit(dv / 12, size, kind);
};

export const TRAIL_SECONDS = 2.5;
export function recordTrails() {
  for (const b of physics.order) {
    if (!b.isDynamic()) continue;
    const sb = b.getUserData(), p = b.getPosition();
    let t = state.trails.get(sb.id);
    if (!t) { t = { color: sb.color, points: [] }; state.trails.set(sb.id, t); }
    const last = t.points[t.points.length - 1];
    if (!last || Math.hypot(p.x - last.x, p.y - last.y) > 0.08) t.points.push({ x: p.x, y: p.y, t: state.time });
  }
  for (const t of state.trails.values()) {
    while (t.points.length && state.time - t.points[0].t > TRAIL_SECONDS) t.points.shift();
  }
}

// ✏️ Pens: a shape with a pen draws a line wherever that spot goes (great for seeing how linkages move)
const MAX_PEN_POINTS = 4000;
export function recordPens() {
  for (const b of physics.order) {
    const sb = b.getUserData();
    if (!sb?.pen) continue;
    const p = b.getWorldPoint(sb.pen);
    let t = state.pens.get(sb.id);
    if (!t) { t = { color: sb.color, points: [] }; state.pens.set(sb.id, t); }
    const last = t.points[t.points.length - 1];
    if (!last || Math.hypot(p.x - last.x, p.y - last.y) > 0.03) t.points.push({ x: p.x, y: p.y });
    if (t.points.length > MAX_PEN_POINTS) t.points.splice(0, t.points.length - MAX_PEN_POINTS);
  }
}

export function updateMotorHum() {
  if (state.mode !== 'run' || state.paused) { sound.hum(0); return; }
  let n = 0, speed = 0;
  for (let j = physics.world.getJointList(); j; j = j.getNext()) {
    if (j.getUserData()?.kind === 'motor' && j.isMotorEnabled()) { n++; speed += Math.abs(j.getJointSpeed()); }
  }
  sound.hum(n ? 0.05 : 0, n ? speed / n : 0);
}

export function updateCamera(dt) {
  const userMoving = gesture && (gesture.type === 'pan' || gesture.type === 'pinch');
  if (userMoving) return;
  const k = 1 - Math.exp(-dt * 4);
  if (state.mode === 'run' && state.scene.followId) {
    const kf = 1 - Math.exp(-dt * 7);
    const b = physics.bodies.get(state.scene.followId);
    if (b) {
      const p = b.getPosition();
      cam.x += (p.x - cam.x) * kf;
      cam.y += (p.y + 1 - cam.y) * kf;
    }
  } else if (state.mode === 'edit' && state.returning && state.camHome) {
    const h = state.camHome;
    cam.x += (h.x - cam.x) * k;
    cam.y += (h.y - cam.y) * k;
    cam.zoom += (h.zoom - cam.zoom) * k;
    if (Math.hypot(h.x - cam.x, h.y - cam.y) < 0.01 && Math.abs(h.zoom - cam.zoom) < 0.001) state.returning = false;
  }
}

export let lastFrameTime = performance.now(), acc = 0;
export function frame(now) {
  const dt = Math.min(0.1, (now - lastFrameTime) / 1000);
  lastFrameTime = now;
  if (state.screen !== 'editor') { sound.hum(0); requestAnimationFrame(frame); return; } // nothing to draw on the start page
  state.time = now / 1000;
  if (state.mode === 'run' && !state.paused) {
    acc += dt * (state.slow ? 0.25 : 1);
    let steps = 0;
    while (acc >= STEP && !state.paused && steps++ < MAX_STEPS_PER_FRAME) { physics.step(STEP); acc -= STEP; checkGoal(STEP); }
    if (acc > STEP) acc = STEP * 0.999; // drop the backlog instead of spiralling
    if (state.trailsOn) recordTrails();
    recordPens();
    recordGraph();
  } else acc = 0;
  updateMotorHum();
  sound.roar(state.mode === 'run' && !state.paused && physics.activeRockets() ? 0.07 : 0);
  // draw (and aim the camera) part-way between physics steps, so motion is smooth on any screen
  const alpha = state.mode === 'run' && !state.paused ? acc / STEP : 1;
  physics.withSmoothPoses(alpha, () => {
    updateCamera(dt);
    render(ctx, canvas, cam, physics, state);
  });
  drawGraph();
  updateOdometer();
  requestAnimationFrame(frame);
}

// 📏 how far the followed car has got (hill climb), and the best this time
let odoShown = '';
function updateOdometer() {
  const on = state.mode === 'run' && state.scene.odometer && state.scene.followId;
  const b = on && physics.bodies.get(state.scene.followId);
  const el = $('odometer');
  if (!b) { if (!el.hidden) el.hidden = true; return; }
  const now = Math.max(0, Math.floor(b.getPosition().x - (state.odoStart || 0)));
  const d = physics.crashed ? (state.odoCrashAt ??= now) : now; // stops counting where the driver went down
  if (!physics.crashed) state.odoBest = Math.max(state.odoBest || 0, d);
  const text = `${physics.crashed ? '💥 ' : ''}${d} m|best ${state.odoBest} m`;
  if (text === odoShown && !el.hidden) return;
  odoShown = text;
  el.hidden = false;
  el.classList.toggle('down', !!physics.crashed);
  el.querySelector('b').textContent = text.split('|')[0];
  el.querySelector('span').textContent = text.split('|')[1];
}
