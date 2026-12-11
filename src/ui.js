import { toggleTree } from './tree.js';
// Building the toolbar and buttons, keeping them in sync with the state, the inspector, keyboard shortcuts, files.
import * as sound from './sound.js';
import { LEVELS, levelIndex } from './levels.js';
import { MATERIALS, TEMPLATES, gearRadius, gearTeethFor, nextColor, uid } from './scene.js';
import { sanitizeScene } from './share.js';
import { $, LIMITS, LIMIT_MSG, TOOLS, cam, canvas, commit, findBody, findJoint, findRocket, findWire, flash, groupOf, onUpdateUI, physics, redo, registerPartNames, removeBody, setScene, state, stop, togglePlay, transformPieces, undo, updateHint, updateUI } from './app.js';
import { anyModalOpen, copyLink, saveCurrentWorld, showGallery, showShare } from './worlds.js';
import { removeThing } from './input.js';
import { toggleGraph, renderLearning } from './learn.js';
import { MAX_MY_PARTS, PARTS, buildPart, bounds, copyPieces, deleteMyPart, loadMyParts, saveMyPart } from './parts.js';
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
      const targets = state.mode !== 'edit' ? [] : state.multi.size ? [...state.multi] : state.selectedId ? [state.selectedId] : [];
      const change = targets.map(findBody).filter((b) => b && !SENSOR_KINDS.has(b.kind) && !['line', 'ground'].includes(b.kind));
      if (change.length) {
        commit(() => change.forEach((sb) => {
          const b = findBody(sb.id), was = MATERIALS[b.material]?.color;
          b.material = id;
          if (m.color) b.color = m.color;                 // e.g. glass looks like glass
          else if (was && b.color === was) b.color = nextColor();
        }));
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
  $('btn-snap').onclick = () => {
    state.snap = !state.snap;
    try { localStorage.setItem('physix.snap', state.snap ? '1' : '0'); } catch { /* ignore */ }
    flash(state.snap ? '📐 Snap on: things line up on the grid (hold Alt to place freely)' : '📐 Snap off');
    updateUI();
  };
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
    if (act && state.multi.size && state.tool === 'select') { multiAction(act); return; }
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
      commit((s) => s.bodies.forEach((b) => { if (ids.includes(b.id)) { delete b.group; delete b.groupName; } }));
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
    if (act === 'gear') {
      const on = !findBody(id).gear;
      commit(() => {
        const b = findBody(id);
        if (b.gear) delete b.gear;
        else { b.gear = gearTeethFor(b.r); b.r = gearRadius(b.gear); }
      });
      flash(on ? `⚙️ It's a gear with ${findBody(id).gear} teeth! Pin it, then put another gear right next to it` : 'Back to a plain ball');
      return;
    }
    if (act === 'pen') {
      const on = !findBody(id).pen, tp = state.tapPoint?.id === id ? state.tapPoint.local : { x: 0, y: 0 };
      commit(() => { const b = findBody(id); if (b.pen) delete b.pen; else b.pen = { x: +tp.x.toFixed(3), y: +tp.y.toFixed(3) }; });
      flash(on ? '✏️ Pen on! Press ▶ Play: it draws the path of that spot' : '✏️ Pen off');
      return;
    }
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
  if (id !== 'select') state.multi.clear();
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
    if (['circle', 'box', 'poly'].includes(sel.kind)) ['fixed', 'follow', 'hero', 'graph', 'pen', 'rotl', 'rotr', 'color'].forEach((a) => show.add(a));
    if (!SENSOR_KINDS.has(sel.kind) && sel.kind !== 'ground') show.add('copy');
    if (sel.kind === 'circle') show.add('gear');
    if (sel.group) show.add('ungroup');
    else if (sel.kind === 'line') ['rotl', 'rotr', 'color'].forEach((a) => show.add(a));
    else if (sel.kind === 'button') ['do-start', 'do-stop', 'do-flip'].forEach((a) => show.add(a));
    else if (sel.kind === 'wind') ['wind-left', 'wind-up', 'wind-down', 'wind-right'].forEach((a) => show.add(a));
  }
  if (state.tool === 'select' && state.multi.size && !running) {
    show.clear();
    ['rotl', 'rotr', 'copy', 'group', 'align', 'savepart', 'delete'].forEach((a) => show.add(a));
    if ([...state.multi].some((id) => findBody(id)?.group)) show.add('ungroup');
    if (state.alignOpen) ['al-left', 'al-cx', 'al-right', 'al-top', 'al-cy', 'al-bottom', 'sp-x', 'sp-y'].forEach((a) => show.add(a));
  }
  const insp = $('inspector');
  insp.hidden = !show.size;
  insp.querySelector('.row-break').hidden = !show.has('al-left');
  insp.querySelector('[data-act="align"]').classList.toggle('on', show.has('al-left'));
  $('btn-snap').classList.toggle('on', state.snap);
  insp.querySelectorAll('button').forEach((b) => { b.hidden = !show.has(b.dataset.act); });
  const onState = { fixed: sel?.fixed, follow: sel && state.scene.followId === sel.id, hero: sel?.hero, break: selJ?.breakable,
    graph: sel && state.graphId === sel.id, pen: !!sel?.pen, gear: !!sel?.gear,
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
  if (e.key === 'Escape') { state.glueFirst = null; state.wireFirst = null; state.multi.clear(); if (state.mode === 'run') stop(); else { state.selectedId = null; state.selectedJointId = null; updateUI(); } return; }
  if ((e.key === 'Delete' || e.key === 'Backspace') && state.selectedJointId && state.mode === 'edit') {
    removeThing(state.selectedJointId); return;
  }
  if ((e.key === 'Delete' || e.key === 'Backspace') && state.selectedId && state.mode === 'edit') {
    const id = state.selectedId; state.selectedId = null; commit((s) => removeBody(s, id)); return;
  }
  // arrow keys nudge the picked or selected things (Shift = bigger steps; with 📐 Snap one grid step)
  const arrow = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
  if (arrow && state.mode === 'edit') {
    const ids = state.multi.size ? [...state.multi] : state.selectedId ? groupOf(state.selectedId) : [];
    if (ids.length) {
      e.preventDefault();
      const step = state.snap ? 0.5 : e.shiftKey ? 1 : 0.1;
      commit((s) => transformPieces(s, ids, (q) => ({ x: q.x + arrow[0] * step, y: q.y + arrow[1] * step })));
      return;
    }
  }
  const k = e.key.toLowerCase();
  if (k === 'i' && !mod) { toggleTree(); return; }
  const t = TOOLS.find((x) => x.key === k || x.alt === k); // letters (M, S, D, B…) and the old number keys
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
      b.onclick = () => pickPart(part.id);
      list.appendChild(b);
    }
  }
  renderMyParts();
  $('parts').hidden = false;
  // draw the thumbnails once the cards have a size
  requestAnimationFrame(() => document.querySelectorAll('#parts .part-card').forEach((card) => drawPartThumb(card.dataset.part, card.querySelector('canvas'))));
}

function pickPart(id) {
  state.partId = id;
  state.tool = 'parts';
  state.multi.clear();
  state.selectedId = null; state.selectedJointId = null;
  $('parts').hidden = true;
  updateUI();
}

function renderMyParts() {
  const mine = loadMyParts(), list = $('mypart-list');
  $('mypart-section').hidden = !mine.length;
  list.innerHTML = '';
  for (const part of mine) {
    const b = document.createElement('button');
    b.className = 'part-card';
    b.dataset.part = part.id;
    const c = document.createElement('canvas'), label = document.createElement('div'), del = document.createElement('span');
    label.className = 'title'; label.textContent = `${part.icon} ${part.title}`;
    del.className = 'del'; del.textContent = '✕'; del.title = 'Delete this part';
    del.onclick = (e) => {
      e.stopPropagation();
      if (confirm(`Delete "${part.title}" from your parts?`)) { deleteMyPart(part.id); if (state.partId === part.id) state.partId = null; renderMyParts(); requestAnimationFrame(() => list.querySelectorAll('.part-card').forEach((card) => drawPartThumb(card.dataset.part, card.querySelector('canvas')))); }
    };
    b.append(c, label, del);
    b.onclick = () => pickPart(part.id);
    list.appendChild(b);
  }
}

// Draw a part with the real renderer into a small canvas.
function drawPartThumb(id, canvas) {
  if (canvas.dataset.drawn) return;
  canvas.dataset.drawn = '1';
  drawPiecesThumb(buildPart(id, 0, 0), canvas);
}
function drawPiecesThumb(part, canvas) {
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


// ---------------------------------------------------------------- ⬚ selection actions
function centreOf(ids) {
  const bodies = state.scene.bodies.filter((b) => ids.includes(b.id));
  return { x: bodies.reduce((a, b) => a + b.x, 0) / bodies.length, y: bodies.reduce((a, b) => a + b.y, 0) / bodies.length };
}

function multiAction(act) {
  const ids = [...state.multi].filter((id) => findBody(id));
  if (!ids.length) return;
  if (act === 'rotl' || act === 'rotr') {
    const c0 = centreOf(ids), t = act === 'rotl' ? Math.PI / 12 : -Math.PI / 12, c = Math.cos(t), s2 = Math.sin(t);
    const turn = (q) => ({ x: c0.x + (q.x - c0.x) * c - (q.y - c0.y) * s2, y: c0.y + (q.x - c0.x) * s2 + (q.y - c0.y) * c });
    turn.turn = t;
    commit((s) => transformPieces(s, ids, turn));
  } else if (act === 'delete') {
    commit((s) => ids.forEach((id) => removeBody(s, id)));
    state.multi.clear(); sound.erase(); updateUI();
  } else if (act === 'copy') {
    const bb = bounds(state.scene.bodies.filter((b) => ids.includes(b.id)));
    const copy = copyPieces(state.scene, ids, bb.x1 - bb.x0 + 0.6, 0);
    if (state.scene.bodies.length - 1 + copy.bodies.length > LIMITS.bodies) { flash(LIMIT_MSG.bodies); return; }
    commit((s) => { s.bodies.push(...copy.bodies); s.joints.push(...copy.joints); s.thrusters.push(...copy.thrusters); (s.wires ||= []).push(...copy.wires); });
    state.multi = new Set(copy.bodies.map((b) => b.id));
    sound.pop(); flash('📋 Copied! The copy is picked now'); updateUI();
  } else if (act === 'group') {
    const g = uid();
    commit((s) => s.bodies.forEach((b) => { if (ids.includes(b.id)) { b.group = g; b.groupName = 'My machine'; } }));
    sound.click(); flash('🔗 Now it is one machine – ✋ Move drags all of it');
  } else if (act === 'ungroup') {
    commit((s) => s.bodies.forEach((b) => { if (ids.includes(b.id)) { delete b.group; delete b.groupName; } }));
    flash('✂️ Taken apart');
  } else if (act === 'savepart') {
    openSavePart(ids);
  } else if (act === 'align') {
    state.alignOpen = !state.alignOpen;
    updateUI();
  } else if (act.startsWith('al-') || act.startsWith('sp-')) {
    lineUp(act, ids);
  }
}

// ---------------------------------------------------------------- 📏 line up / spread out
// A machine counts as one thing, so a picked car stays a car.
function unitsOf(ids) {
  const byKey = new Map();
  for (const id of ids) {
    const b = findBody(id);
    if (!b) continue;
    const k = b.group || b.id;
    if (!byKey.has(k)) byKey.set(k, []);
    byKey.get(k).push(id);
  }
  return [...byKey.values()].map((u) => ({ ids: u, bb: bounds(state.scene.bodies.filter((b) => u.includes(b.id))) }));
}

function lineUp(act, ids) {
  const units = unitsOf(ids);
  if (act.startsWith('al-') && units.length < 2) { flash('📏 Pick two or more things to line them up'); return; }
  if (act.startsWith('sp-') && units.length < 3) { flash('📏 Pick three or more things to spread them out'); return; }
  const all = {
    x0: Math.min(...units.map((u) => u.bb.x0)), x1: Math.max(...units.map((u) => u.bb.x1)),
    y0: Math.min(...units.map((u) => u.bb.y0)), y1: Math.max(...units.map((u) => u.bb.y1)),
  };
  const mid = (a, b) => (a + b) / 2;
  const moves = new Map(units.map((u) => [u, { x: 0, y: 0 }]));
  for (const u of units) {
    const m = moves.get(u), b = u.bb;
    if (act === 'al-left') m.x = all.x0 - b.x0;
    if (act === 'al-right') m.x = all.x1 - b.x1;
    if (act === 'al-cx') m.x = mid(all.x0, all.x1) - mid(b.x0, b.x1);
    if (act === 'al-top') m.y = all.y1 - b.y1;
    if (act === 'al-bottom') m.y = all.y0 - b.y0;
    if (act === 'al-cy') m.y = mid(all.y0, all.y1) - mid(b.y0, b.y1);
  }
  if (act === 'sp-x' || act === 'sp-y') {
    // first and last stay put; the gaps between all the others become equal
    const X = act === 'sp-x';
    const lo = X ? 'x0' : 'y0', hi = X ? 'x1' : 'y1';
    const sorted = [...units].sort((a, b) => mid(a.bb[lo], a.bb[hi]) - mid(b.bb[lo], b.bb[hi]));
    const size = sorted.reduce((s, u) => s + (u.bb[hi] - u.bb[lo]), 0);
    const gap = (sorted[sorted.length - 1].bb[hi] - sorted[0].bb[lo] - size) / (sorted.length - 1);
    let at = sorted[0].bb[lo];
    for (const u of sorted) {
      moves.get(u)[X ? 'x' : 'y'] = at - u.bb[lo];
      at += u.bb[hi] - u.bb[lo] + gap;
    }
  }
  commit((s) => units.forEach((u) => { const m = moves.get(u); transformPieces(s, u.ids, (q) => ({ x: q.x + m.x, y: q.y + m.y })); }));
  sound.click();
  flash(act.startsWith('sp-') ? '📏 Spread out evenly' : '📏 Lined up!');
}

// ---------------------------------------------------------------- ⭐ save as a part
const PART_ICONS = ['🤖', '🚂', '🛸', '🏰', '🦖', '🎪', '🛠️', '🐉', '🚲', '🏎️', '🚁', '🎯'];
let saving = null;

function openSavePart(ids) {
  if (loadMyParts().length >= MAX_MY_PARTS) { flash(`⭐ You have ${MAX_MY_PARTS} parts already – delete one in 🧩 Parts first`); return; }
  // move it so it stands on (0, 0): bottom-middle of the selection
  const bb = bounds(state.scene.bodies.filter((b) => ids.includes(b.id)));
  const pieces = copyPieces(state.scene, ids, -(bb.x0 + bb.x1) / 2, -bb.y0);
  pieces.bodies.forEach((b) => { delete b.group; });
  saving = { pieces, icon: PART_ICONS[0] };
  $('savepart-name').value = `My machine ${loadMyParts().length + 1}`;
  const icons = $('savepart-icons');
  icons.innerHTML = '';
  for (const ic of PART_ICONS) {
    const b = document.createElement('button');
    b.textContent = ic;
    b.classList.toggle('on', ic === saving.icon);
    b.onclick = () => { saving.icon = ic; icons.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b)); };
    icons.appendChild(b);
  }
  $('savepart').hidden = false;
  requestAnimationFrame(() => drawPiecesThumb(pieces, $('savepart-pic')));
}

function finishSavePart() {
  if (!saving) return;
  try {
    saveMyPart($('savepart-name').value.trim(), saving.icon, saving.pieces);
    $('savepart').hidden = true;
    saving = null;
    sound.star();
    flash('⭐ Saved! Find it at the top of 🧩 Parts');
  } catch {
    flash('😕 No room left – delete an old part or world first');
  }
}

export function setupSavePart() {
  $('savepart-ok').onclick = finishSavePart;
  $('savepart-cancel').onclick = () => { $('savepart').hidden = true; saving = null; };
  $('savepart-name').onkeydown = (e) => { if (e.key === 'Enter') finishSavePart(); };
}
