// Building the toolbar and buttons, keeping them in sync with the state, the inspector, keyboard shortcuts, files.
import * as sound from './sound.js';
import { LEVELS, levelIndex } from './levels.js';
import { MATERIALS, TEMPLATES, nextColor } from './scene.js';
import { sanitizeScene } from './share.js';
import { $, LIMITS, LIMIT_MSG, TOOLS, cam, canvas, commit, findBody, findJoint, findRocket, findWire, flash, groupOf, onUpdateUI, physics, redo, registerPartNames, removeBody, setScene, state, stop, togglePlay, transformPieces, undo, updateHint, updateUI } from './app.js';
import { anyModalOpen, copyLink, saveCurrentWorld, showGallery, showShare } from './worlds.js';
import { removeThing } from './input.js';
import { toggleGraph, renderLearning } from './learn.js';
import { PARTS, buildPart, bounds, copyPieces } from './parts.js';
import { Physics, SENSOR_KINDS } from './physics.js';
import { Camera, PX_PER_M, render } from './render.js';
import { loadLevel, showLevels, updateBanner } from './challenges.js';

// ---------------------------------------------------------------- UI building
export function buildUI() {
  const tb = $('toolbar');
  for (const t of TOOLS) {
    const b = document.createElement('button');
    b.className = 'tool';
    b.dataset.tool = t.id;
    b.title = `${t.label} (${t.key.toUpperCase()})`;
    b.innerHTML = `${t.icon}<span>${t.label}</span>`;
    b.onclick = () => selectTool(t.id);
    tb.appendChild(b);
  }

  const ml = $('material-list');
  for (const [id, m] of Object.entries(MATERIALS)) {
    const b = document.createElement('button');
    b.className = 'tool';
    b.dataset.material = id;
    b.innerHTML = `${m.icon}<span>${m.label}</span>`;
    b.onclick = () => {
      state.material = id;
      const sb = state.selectedId && state.mode === 'edit' ? findBody(state.selectedId) : null;
      if (sb && !SENSOR_KINDS.has(sb.kind)) {
        commit(() => {
          const b = findBody(sb.id), was = MATERIALS[b.material]?.color;
          b.material = id;
          if (m.color) b.color = m.color;                 // e.g. glass looks like glass
          else if (was && b.color === was) b.color = nextColor();
        });
      }
      flash(`${m.icon} New shapes will be ${m.label.toLowerCase()}`);
      updateUI();
    };
    ml.appendChild(b);
  }

  const sel = $('sel-template');
  for (const [id, t] of Object.entries(TEMPLATES)) {
    const o = document.createElement('option');
    o.value = id; o.textContent = `${t.icon} ${t.label}`;
    sel.appendChild(o);
  }
  sel.onchange = () => {
    if (!sel.value) return;
    if (state.mode === 'run') stop();
    state.selectedId = null;
    setScene(TEMPLATES[sel.value].make());
    cam.reset();
    sel.value = '';
  };

  $('btn-levels').onclick = showLevels;
  $('parts-close').onclick = () => { $('parts').hidden = true; };
  $('levels-close').onclick = () => { $('levels').hidden = true; };
  $('win-again').onclick = () => { stop(); };
  $('win-keep').onclick = () => { $('win').hidden = true; state.paused = false; updateUI(); };
  $('win-next').onclick = () => {
    const i = levelIndex(state.scene.level);
    if (i >= 0 && i + 1 < LEVELS.length) loadLevel(LEVELS[i + 1].id); else showLevels();
  };

  $('btn-play').onclick = togglePlay;
  $('btn-stop').onclick = stop;
  $('btn-slow').onclick = () => { state.slow = !state.slow; updateUI(); };
  $('btn-gravity').onclick = () => {
    const on = !state.scene.gravity;
    commit((s) => { s.gravity = on; }, { rebuildWorld: false });
    physics.setGravity(on);
    flash(on ? '🌍 Things fall down again' : '🚀 Space mode – no gravity!');
  };
  $('btn-trails').onclick = () => {
    state.trailsOn = !state.trailsOn;
    state.trails.clear();
    flash(state.trailsOn ? '✨ Moving things leave a trail' : 'Trails off');
    updateUI();
  };
  $('btn-sound').onclick = () => { sound.unlock(); sound.setMuted(!sound.isMuted()); if (sound.isMuted()) sound.hum(0); updateUI(); };
  $('btn-undo').onclick = undo;
  $('btn-redo').onclick = redo;
  $('btn-gallery').onclick = showGallery;
  $('btn-share').onclick = () => { if (state.mode === 'run') stop(); showShare(state.scene); };
  $('gallery-close').onclick = () => { $('gallery').hidden = true; };
  $('share-close').onclick = () => { $('share').hidden = true; };
  $('world-save').onclick = saveCurrentWorld;
  $('world-name').onkeydown = (e) => { if (e.key === 'Enter') saveCurrentWorld(); };
  $('btn-export').onclick = saveFile;
  $('btn-import').onclick = () => $('file-input').click();
  $('file-input').onchange = openFile;
  $('share-copy').onclick = copyLink;
  $('share-native').onclick = () => navigator.share?.({ title: 'My Physix world', url: $('share-link').value }).catch(() => {});

  $('btn-zoom-in').onclick = () => { state.returning = false; cam.zoomAt(1.25, ...centre()); };
  $('btn-zoom-out').onclick = () => { state.returning = false; cam.zoomAt(0.8, ...centre()); };
  $('btn-zoom-home').onclick = () => { state.returning = false; cam.reset(); };

  $('inspector').onclick = (e) => {
    const act = e.target.closest('button')?.dataset.act;
    if (act && state.selectedJointId) {
      const jid = state.selectedJointId;
      const isRocket = !!findRocket(jid);
      if (act === 'delete') removeThing(jid);
      if (act === 'flip') {
        commit((s) => {
          if (isRocket) { const t = s.thrusters.find((x) => x.id === jid); t.dir = { x: -t.dir.x, y: -t.dir.y }; }
          else { const j = s.joints.find((x) => x.id === jid); j.speed = -(j.speed ?? -6); }
        });
        sound.click();
      }
      if (act === 'break') {
        let on = false;
        commit((s) => { const j = s.joints.find((x) => x.id === jid); j.breakable = on = !j.breakable; });
        flash(on ? '💥 This will snap if it is pulled too hard' : '💪 Super strong again');
      }
      updateUI();
      return;
    }
    const id = state.selectedId;
    if (!act || !id) return;
    if (act === 'delete') {
      const ids = groupOf(id);
      commit((s) => ids.forEach((x) => removeBody(s, x))); state.selectedId = null; sound.erase(); updateUI(); return;
    }
    if (act === 'copy') {
      const ids = groupOf(id), bb = bounds(state.scene.bodies.filter((b) => ids.includes(b.id)));
      const copy = copyPieces(state.scene, ids, bb.x1 - bb.x0 + 0.6, 0);
      if (state.scene.bodies.length - 1 + copy.bodies.length > LIMITS.bodies) { flash(LIMIT_MSG.bodies); return; }
      commit((s) => { s.bodies.push(...copy.bodies); s.joints.push(...copy.joints); s.thrusters.push(...copy.thrusters); (s.wires ||= []).push(...copy.wires); });
      state.selectedId = copy.bodies[0].id;
      sound.pop(); flash('📋 Copied!'); updateUI(); return;
    }
    if (act === 'ungroup') {
      const ids = groupOf(id);
      commit((s) => s.bodies.forEach((b) => { if (ids.includes(b.id)) delete b.group; }));
      flash('✂️ Taken apart – now every piece moves on its own'); return;
    }
    if ((act === 'rotl' || act === 'rotr') && findBody(id).group) {
      const ids = groupOf(id), bodies = state.scene.bodies.filter((b) => ids.includes(b.id));
      const cx = bodies.reduce((a, b) => a + b.x, 0) / bodies.length, cy = bodies.reduce((a, b) => a + b.y, 0) / bodies.length;
      const t = act === 'rotl' ? Math.PI / 12 : -Math.PI / 12, c = Math.cos(t), s2 = Math.sin(t);
      const turn = (q) => ({ x: cx + (q.x - cx) * c - (q.y - cy) * s2, y: cy + (q.x - cx) * s2 + (q.y - cy) * c });
      turn.turn = t;
      commit((s) => transformPieces(s, ids, turn));
      return;
    }
    if (act.startsWith('wind-')) {
      const dir = act.slice(5);
      commit(() => { findBody(id).dir = dir; });
      flash({ left: '⬅ The wind blows left', right: '➡ The wind blows right', up: '⬆ The wind blows up', down: '⬇ The wind blows down' }[dir]);
      return;
    }
    if (act.startsWith('do-')) {
      const action = act.slice(3);
      commit(() => { findBody(id).action = action; });
      flash({ start: '▶ Pressing this button starts its motors and rockets', stop: '⏸ Pressing this button stops them', flip: '🔄 Pressing this button flips their direction' }[action]);
      return;
    }
    if (act === 'graph') { toggleGraph(id); return; }
    if (act === 'follow') {
      const on = state.scene.followId !== id;
      commit((s) => { s.followId = on ? id : null; }, { rebuildWorld: false });
      flash(on ? '🎥 The camera will follow this when you press Play' : '🎥 Camera stays still');
      return;
    }
    commit(() => {
      const b = findBody(id);
      if (act === 'fixed') b.fixed = !b.fixed;
      if (act === 'rotl') b.angle += Math.PI / 12;
      if (act === 'rotr') b.angle -= Math.PI / 12;
      if (act === 'color') b.color = nextColor();
      if (act === 'hero') b.hero = !b.hero;
    });
    if (act === 'hero') flash(findBody(id).hero ? '👑 This is the hero – bring it to the 🎯 goal!' : 'Not the hero any more');
  };
}

export function centre() { return [canvas.clientWidth / 2, canvas.clientHeight / 2, canvas.clientWidth, canvas.clientHeight]; }

export const isBlocked = (id) => (state.scene.blockedTools || []).includes(id);
export function selectTool(id) {
  if (state.mode === 'run' && id !== 'hand') { flash('⏹ Press Stop first to build things'); return; }
  if (isBlocked(id)) { flash('🚫 Not in this challenge – try another way!'); return; }
  if (id === 'parts') { showParts(); return; }
  state.tool = id;
  state.glueFirst = null;
  state.wireFirst = null;
  if (id !== 'hand') { state.selectedId = null; state.selectedJointId = null; }
  updateUI();
}

export function renderControls() {
  if (isBlocked(state.tool)) state.tool = 'hand';
  document.querySelectorAll('[data-tool]').forEach((b) => {
    b.classList.toggle('active', b.dataset.tool === state.tool);
    b.classList.toggle('blocked', isBlocked(b.dataset.tool));
  });
  document.querySelectorAll('[data-material]').forEach((b) => b.classList.toggle('active', b.dataset.material === state.material));
  const running = state.mode === 'run';
  document.body.classList.toggle('running', running);
  const play = $('btn-play');
  play.textContent = running && !state.paused ? '⏸ Pause' : '▶ Play';
  play.classList.toggle('running', running && !state.paused);
  $('btn-stop').disabled = !running;
  $('btn-slow').classList.toggle('on', state.slow);
  $('btn-gravity').classList.toggle('on', !!state.scene.gravity);
  $('btn-undo').disabled = !state.undo.length;
  $('btn-redo').disabled = !state.redo.length;

  const sel = state.selectedId && !running ? findBody(state.selectedId) : null;
  const selJ = state.selectedJointId && !running ? findJoint(state.selectedJointId) : null;
  const selR = state.selectedJointId && !running ? findRocket(state.selectedJointId) : null;
  const show = new Set();
  const selW = state.selectedJointId && !running ? findWire(state.selectedJointId) : null;
  if (selJ) { show.add('delete'); show.add('break'); if (selJ.kind === 'motor') show.add('flip'); }
  else if (selR) { show.add('delete'); show.add('flip'); }
  else if (selW) show.add('delete');
  else if (sel) {
    show.add('delete');
    if (['circle', 'box', 'poly'].includes(sel.kind)) ['fixed', 'follow', 'hero', 'graph', 'rotl', 'rotr', 'color'].forEach((a) => show.add(a));
    if (!SENSOR_KINDS.has(sel.kind) && sel.kind !== 'ground') show.add('copy');
    if (sel.group) show.add('ungroup');
    else if (sel.kind === 'line') ['rotl', 'rotr', 'color'].forEach((a) => show.add(a));
    else if (sel.kind === 'button') ['do-start', 'do-stop', 'do-flip'].forEach((a) => show.add(a));
    else if (sel.kind === 'wind') ['wind-left', 'wind-up', 'wind-down', 'wind-right'].forEach((a) => show.add(a));
  }
  const insp = $('inspector');
  insp.hidden = !show.size;
  insp.querySelectorAll('button').forEach((b) => { b.hidden = !show.has(b.dataset.act); });
  const onState = { fixed: sel?.fixed, follow: sel && state.scene.followId === sel.id, hero: sel?.hero, break: selJ?.breakable,
    graph: sel && state.graphId === sel.id,
    'wind-left': sel?.kind === 'wind' && sel.dir === 'left', 'wind-right': sel?.kind === 'wind' && (sel.dir ?? 'right') === 'right',
    'wind-up': sel?.kind === 'wind' && sel.dir === 'up', 'wind-down': sel?.kind === 'wind' && sel.dir === 'down',
    'do-start': sel?.kind === 'button' && (sel.action ?? 'start') === 'start', 'do-stop': sel?.action === 'stop', 'do-flip': sel?.action === 'flip' };
  for (const [act, on] of Object.entries(onState)) insp.querySelector(`[data-act="${act}"]`).classList.toggle('on', !!on);
  updateBanner();
  $('btn-trails').classList.toggle('on', state.trailsOn);
  $('btn-sound').textContent = sound.isMuted() ? '🔇' : '🔊';
  updateHint();
}

// ---------------------------------------------------------------- files
export function saveFile() {
  const blob = new Blob([JSON.stringify(state.scene, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'my-world.physix.json';
  a.click();
  URL.revokeObjectURL(a.href);
}
export function openFile(e) {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  file.text().then((txt) => {
    const s = sanitizeScene(JSON.parse(txt));
    if (state.mode === 'run') stop();
    state.selectedId = null;
    setScene(s);
    cam.reset();
    $('gallery').hidden = true;
    flash('📁 Opened!');
  }).catch(() => flash('😕 That file is not a Physix world'));
}

// ---------------------------------------------------------------- keyboard
window.addEventListener('keydown', (e) => {
  sound.unlock();
  if (e.key === 'Escape' && anyModalOpen()) { document.querySelectorAll('.modal').forEach((m) => { if (m.id !== 'win') m.hidden = true; }); return; }
  if (e.target.tagName === 'SELECT' || e.target.tagName === 'INPUT' || anyModalOpen()) return;
  const mod = e.ctrlKey || e.metaKey;
  if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
  if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); return; }
  if (e.key === ' ') { e.preventDefault(); togglePlay(); return; }
  if (e.key === 'Escape') { state.glueFirst = null; state.wireFirst = null; if (state.mode === 'run') stop(); else { state.selectedId = null; state.selectedJointId = null; updateUI(); } return; }
  if ((e.key === 'Delete' || e.key === 'Backspace') && state.selectedJointId && state.mode === 'edit') {
    removeThing(state.selectedJointId); return;
  }
  if ((e.key === 'Delete' || e.key === 'Backspace') && state.selectedId && state.mode === 'edit') {
    const id = state.selectedId; state.selectedId = null; commit((s) => removeBody(s, id)); return;
  }
  const t = TOOLS.find((x) => x.key === e.key.toLowerCase());
  if (t && !mod) selectTool(t.id);
});

onUpdateUI(renderControls);
onUpdateUI(renderLearning);


// ---------------------------------------------------------------- 🧩 parts picker
let thumbsMade = false;
export function showParts() {
  if (state.mode === 'run') { flash('⏹ Press Stop first to build things'); return; }
  const list = $('part-list');
  if (!thumbsMade) {
    thumbsMade = true;
    for (const part of PARTS) {
      const b = document.createElement('button');
      b.className = 'part-card';
      b.dataset.part = part.id;
      const c = document.createElement('canvas');
      const label = document.createElement('div');
      label.className = 'title';
      label.textContent = `${part.icon} ${part.title}`;
      b.append(c, label);
      b.onclick = () => {
        state.partId = part.id;
        state.tool = 'parts';
        state.selectedId = null; state.selectedJointId = null;
        $('parts').hidden = true;
        updateUI();
      };
      list.appendChild(b);
    }
  }
  $('parts').hidden = false;
  // draw the thumbnails once the cards have a size
  requestAnimationFrame(() => list.querySelectorAll('.part-card').forEach((card) => drawPartThumb(card.dataset.part, card.querySelector('canvas'))));
}

// Draw a part with the real renderer into a small canvas.
function drawPartThumb(id, canvas) {
  if (canvas.dataset.drawn) return;
  canvas.dataset.drawn = '1';
  const part = buildPart(id, 0, 0);
  const world = { version: 1, gravity: true, bodies: part.bodies, joints: part.joints, thrusters: part.thrusters, wires: part.wires };
  const ph = new Physics();
  ph.build(world);
  const bb = bounds(part.bodies);
  const w = canvas.clientWidth || 150, h = canvas.clientHeight || 100;
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
  const cam = new Camera();
  cam.x = (bb.x0 + bb.x1) / 2; cam.y = (bb.y0 + bb.y1) / 2;
  cam.zoom = Math.min(w / (bb.x1 - bb.x0 + 1), h / (bb.y1 - bb.y0 + 1)) / PX_PER_M;
  render(canvas.getContext('2d'), canvas, cam, ph, { mode: 'thumb', trails: new Map(), collected: new Set(), time: 0 });
}

registerPartNames(PARTS);
