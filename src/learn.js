// Learning extras: a live graph of one shape's speed and height, and the Forces view toggle.
import { $, state, physics, findBody, updateUI, flash } from './app.js';

const WINDOW = 10;                 // seconds of history shown
const COLORS = { speed: '#43a047', height: '#8e24aa' };

export function recordGraph() {
  if (!state.graphId || state.mode !== 'run' || state.paused) return;
  const b = physics.bodies.get(state.graphId);
  if (!b) return;
  const d = state.graphData, t = state.time;
  if (d.length && t - d[d.length - 1].t < 0.05) return;
  const v = b.getLinearVelocity(), p = b.getPosition();
  d.push({ t, speed: Math.hypot(v.x, v.y), height: p.y });
  while (d.length && t - d[0].t > WINDOW) d.shift();
}

export function toggleGraph(id) {
  state.graphId = state.graphId === id ? null : id;
  state.graphData = [];
  flash(state.graphId ? '📈 Press ▶ Play to draw its speed and height' : '📈 Graph off');
  updateUI();
}

export function drawGraph() {
  const panel = $('graph');
  const sb = state.graphId && findBody(state.graphId);
  if (!sb) { if (!panel.hidden) panel.hidden = true; if (state.graphId) state.graphId = null; return; }
  panel.hidden = false;

  const canvas = $('graph-canvas'), dpr = window.devicePixelRatio || 1;
  const W = canvas.clientWidth, H = canvas.clientHeight;
  if (canvas.width !== Math.round(W * dpr)) { canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr); }
  const c = canvas.getContext('2d');
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.clearRect(0, 0, W, H);

  const d = state.graphData, pad = 10;
  // grid
  c.strokeStyle = '#eee'; c.lineWidth = 1;
  for (let i = 1; i < 4; i++) { c.beginPath(); c.moveTo(0, (H * i) / 4); c.lineTo(W, (H * i) / 4); c.stroke(); }
  if (d.length < 2) {
    c.fillStyle = '#aaa'; c.font = '700 14px system-ui'; c.textAlign = 'center';
    c.fillText(state.mode === 'run' ? 'Watching…' : 'Press ▶ Play to start drawing', W / 2, H / 2 + 5);
    $('graph-values').textContent = '';
    return;
  }
  const tEnd = d[d.length - 1].t, tStart = tEnd - WINDOW;
  const x = (t) => ((t - tStart) / WINDOW) * W;
  const maxSpeed = Math.max(1, ...d.map((p) => p.speed));
  const minH = Math.min(0, ...d.map((p) => p.height)), maxH = Math.max(minH + 1, ...d.map((p) => p.height));
  const line = (key, lo, hi) => {
    c.strokeStyle = COLORS[key]; c.lineWidth = 3; c.lineJoin = 'round';
    c.beginPath();
    d.forEach((p, i) => {
      const y = H - pad - ((p[key] - lo) / (hi - lo)) * (H - 2 * pad);
      i ? c.lineTo(x(p.t), y) : c.moveTo(x(p.t), y);
    });
    c.stroke();
  };
  line('height', minH, maxH);
  line('speed', 0, maxSpeed);
  c.font = '700 11px system-ui';
  c.fillStyle = COLORS.height; c.textAlign = 'left'; c.fillText(`${maxH.toFixed(1)} m`, 4, 12);
  c.fillStyle = COLORS.speed; c.textAlign = 'right'; c.fillText(`${maxSpeed.toFixed(1)} m/s`, W - 4, 12);
  const last = d[d.length - 1];
  $('graph-values').innerHTML = '';
  for (const [key, label, unit] of [['speed', 'speed', 'm/s'], ['height', 'height', 'm']]) {
    const s = document.createElement('span');
    s.style.color = COLORS[key];
    s.textContent = `● ${label} ${last[key].toFixed(1)} ${unit}`;
    $('graph-values').appendChild(s);
  }
}

export function setupLearning() {
  $('graph-close').onclick = () => { state.graphId = null; updateUI(); };
  $('btn-forces').onclick = () => {
    state.forcesOn = !state.forcesOn;
    flash(state.forcesOn ? '🏹 Press ▶ Play to see the pushes and pulls on things' : 'Forces off');
    updateUI();
  };
}

export function renderLearning() {
  $('btn-forces').classList.toggle('on', state.forcesOn);
  $('forces-legend').hidden = !(state.forcesOn && state.mode === 'run');
}
