// Mouse and touch: every tool on the canvas, pinch-zoom, panning, previews, joints, erasing.
import * as sound from './sound.js';
import { strokeToShape } from './geometry.js';
import { SENSOR_KINDS } from './physics.js';
import { handlePoint } from './render.js';
import { MATERIALS, box, button, circle, goal, joint, line, nextColor, poly, rocket, star, water, windZone, wire } from './scene.js';
import { LIMITS, LIMIT_MSG, cam, canvas, commit, findBody, findRocket, findWire, flash, groupOf, physics, pruneWires, rebuild, removeBody, roomFor, save, state, transformPieces, updateUI } from './app.js';
import { buildPart } from './parts.js';
import { showParts } from './ui.js';

// ---------------------------------------------------------------- pointer input
export let gesture = null;
export const tolerance = () => 12 / cam.scale;
export const jointTolerance = () => 20 / cam.scale; // joints are small, so be generous
export const worldAt = (e) => {
  const r = canvas.getBoundingClientRect();
  return cam.toWorld(e.clientX - r.left, e.clientY - r.top, r.width, r.height);
};
// things you can select / move / erase (not the ground, not locked challenge parts)
export const pickable = (bodies) => bodies.filter((b) => b.getUserData()?.kind !== 'ground' && !b.getUserData()?.locked);
// things you can attach pins, glue, ropes and rockets to (not water / goal / star areas)
export const solid = (bodies) => bodies.filter((b) => !SENSOR_KINDS.has(b.getUserData()?.kind));

// Track every finger so two fingers can pinch-zoom and pan.
export const pointers = new Map();

canvas.addEventListener('pointerdown', (e) => {
  sound.unlock();
  canvas.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pointers.size === 2) { cancelGesture(); startPinch(); return; }
  if (pointers.size > 2 || gesture) return;
  onDown(e);
  if (gesture) gesture.pointerId = e.pointerId;
});

canvas.addEventListener('pointermove', (e) => {
  if (!pointers.has(e.pointerId)) return;
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (gesture?.type === 'pinch') { pinchMove(); return; }
  if (gesture && gesture.pointerId === e.pointerId) onMove(e);
});

export const onUp = (e) => {
  if (!pointers.has(e.pointerId)) return;
  pointers.delete(e.pointerId);
  if (gesture?.type === 'pinch' || gesture?.type === 'none') {
    gesture = pointers.size ? { type: 'none' } : null; // wait until every finger is lifted
    return;
  }
  if (gesture && gesture.pointerId === e.pointerId) endGesture(e);
};
canvas.addEventListener('pointerup', onUp);
canvas.addEventListener('pointercancel', onUp);

export function cancelGesture() {
  if (!gesture) return;
  if (gesture.type === 'grab') physics.release();
  if (gesture.type === 'move') rebuild();
  if (gesture.type === 'resize') { state.scene = JSON.parse(gesture.before); rebuild(); }
  state.preview = null;
  gesture = null;
}

export function pinchInfo() {
  const [a, b] = [...pointers.values()];
  const r = canvas.getBoundingClientRect();
  return {
    dist: Math.hypot(a.x - b.x, a.y - b.y) || 1,
    mid: { x: (a.x + b.x) / 2 - r.left, y: (a.y + b.y) / 2 - r.top },
    w: r.width, h: r.height,
  };
}
export function startPinch() {
  const i = pinchInfo();
  state.returning = false;
  gesture = { type: 'pinch', dist: i.dist, zoom: cam.zoom, world: cam.toWorld(i.mid.x, i.mid.y, i.w, i.h) };
}
export function pinchMove() {
  const i = pinchInfo();
  cam.zoom = Math.min(5, Math.max(0.2, gesture.zoom * i.dist / gesture.dist));
  const now = cam.toWorld(i.mid.x, i.mid.y, i.w, i.h);
  cam.x += gesture.world.x - now.x;
  cam.y += gesture.world.y - now.y;
}

export function onDown(e) {
  const p = worldAt(e);
  const screen = { x: e.clientX, y: e.clientY };
  const snap = snapping(e), sp = snap ? snapPoint(p) : p; // where new things go when 📐 Snap is on

  // right / middle button always pans
  if (e.button === 1 || e.button === 2) { startPan(screen); return; }

  if (state.mode === 'run') {
    const hit = physics.bodiesAt(p, tolerance()).find((b) => b.isDynamic() && !b.getUserData()?.locked);
    if (hit) { physics.grab(hit, p); gesture = { type: 'grab' }; }
    else startPan(screen);
    return;
  }

  const hits = physics.bodiesAt(p, tolerance());
  switch (state.tool) {
    case 'hand': {
      // the blue resize dot on the selected shape
      if (state.selectedId) {
        const body = physics.bodies.get(state.selectedId);
        const hp = body && handlePoint(body);
        if (hp && Math.hypot(p.x - hp.x, p.y - hp.y) < 18 / cam.scale) {
          gesture = { type: 'resize', id: state.selectedId, before: JSON.stringify(state.scene), changed: false };
          break;
        }
      }
      // small things first (rockets, pins), then shapes, and wires only where there is no shape
      // when the finger is on a shape, a pin/rocket only wins if it's right under the finger
      const onShape = pickable(hits).length > 0, near = onShape ? tolerance() * 0.8 : jointTolerance();
      const rk = physics.rocketAt(p, near);
      const j = rk ? null : physics.jointAt(p, near);
      const wr = rk || j || onShape ? null : physics.wireAt(p, tolerance());
      if (rk || j || wr) {
        state.selectedJointId = rk ? rk.id : j ? j.getUserData().id : wr.id;
        state.selectedId = null;
        updateUI();
        break;
      }
      state.selectedJointId = null;
      const hit = pickable(hits)[0];
      if (hit) {
        const sb = hit.getUserData();
        state.selectedId = sb.id;
        const pos = hit.getPosition();
        gesture = { type: 'move', body: hit, sb, off: { x: pos.x - p.x, y: pos.y - p.y }, moved: false, start: { x: pos.x, y: pos.y }, snap };
        // a part moves as one piece
        gesture.members = groupOf(sb.id).map((id) => physics.bodies.get(id)).filter(Boolean)
          .map((b) => ({ body: b, off: { x: b.getPosition().x - p.x, y: b.getPosition().y - p.y } }));
      } else {
        state.selectedId = null;
        startPan(screen);
      }
      updateUI();
      break;
    }
    case 'circle':
    case 'box':
      gesture = { type: state.tool, start: sp, color: shapeColor(), snap };
      state.preview = previewShape(gesture, p);
      break;
    case 'pen':
      gesture = { type: 'pen', points: [p] };
      state.preview = { kind: 'line', points: gesture.points, color: '#8d6e63' };
      break;
    case 'draw':
      gesture = { type: 'draw', points: [p], color: shapeColor() };
      state.preview = { kind: 'stroke', points: gesture.points, color: gesture.color };
      break;
    case 'rocket': {
      const hit = solid(hits).find((b) => !b.getUserData().fixed);
      if (!hit) { flash('🚀 Tap on something that can move'); break; }
      gesture = { type: 'rocket', body: hit, start: p };
      state.preview = { kind: 'link', a: p, b: { x: p.x, y: p.y + 1 } };
      break;
    }
    case 'water':
    case 'wind':
    case 'goal':
      gesture = { type: 'area', kind: state.tool, start: sp, snap };
      state.preview = previewArea(gesture, p);
      break;
    case 'button':
      if (!roomFor('bodies')) break;
      commit((s) => s.bodies.push(button(sp.x, sp.y)));
      sound.press();
      flash('🔘 Button placed! Now use 🔌 Wire to connect it to a motor or rocket');
      break;
    case 'wire':
      placeWire(p, hits);
      break;
    case 'select': {
      const hit = pickable(hits)[0];
      if (!hit) { gesture = { type: 'rect', start: p }; state.preview = { kind: 'area', x: p.x, y: p.y, w: 0, h: 0, color: 'rgba(77,150,255,0.15)' }; break; }
      const ids = groupOf(hit.getUserData().id);            // machines get picked as a whole
      const already = state.multi.has(ids[0]);
      if (!already) ids.forEach((id) => state.multi.add(id));
      const pos = hit.getPosition();
      gesture = { type: 'move', body: hit, sb: hit.getUserData(), moved: false, start: { x: pos.x, y: pos.y }, toggle: already ? ids : null, snap,
        members: [...state.multi].map((id) => physics.bodies.get(id)).filter(Boolean)
          .map((b) => ({ body: b, off: { x: b.getPosition().x - p.x, y: b.getPosition().y - p.y } })) };
      updateUI();
      break;
    }
    case 'parts':
      if (!state.partId) { showParts(); break; }
      gesture = { type: 'part', p: sp, snap };
      state.preview = { kind: 'part', bodies: buildPart(state.partId, sp.x, sp.y).bodies };
      break;
    case 'star':
      if (!roomFor('bodies')) break;
      commit((s) => s.bodies.push(star(sp.x, sp.y)));
      sound.star();
      break;
    case 'hinge':
    case 'motor':
      placePin(state.tool, p, solid(hits));
      break;
    case 'glue':
      placeGlue(p, solid(hits));
      break;
    case 'spring':
    case 'rope':
      gesture = { type: 'link', kind: state.tool, start: p, startBody: solid(hits)[0] || null };
      state.preview = { kind: 'link', a: p, b: p };
      break;
    case 'eraser':
      gesture = { type: 'erase', what: null };
      eraseAt(p, gesture);
      break;
  }
}

export function startPan(screen) {
  state.returning = false;
  gesture = { type: 'pan', screen, cam: { x: cam.x, y: cam.y } };
}

export function onMove(e) {
  const raw = worldAt(e);
  const p = gesture.snap && snapping(e) && gesture.type !== 'move' ? snapPoint(raw) : raw;
  switch (gesture.type) {
    case 'pan':
      cam.x = gesture.cam.x - (e.clientX - gesture.screen.x) / cam.scale;
      cam.y = gesture.cam.y + (e.clientY - gesture.screen.y) / cam.scale;
      break;
    case 'grab': physics.drag(p); break;
    case 'move':
      gesture.moved = true;
      {
        // with 📐 Snap the grabbed thing lands on the grid and everything else keeps its distance
        const grab = gesture.members.find((m) => m.body === gesture.body) || gesture.members[0];
        let sx = 0, sy = 0;
        if (gesture.snap && snapping(e) && grab) {
          const t = { x: p.x + grab.off.x, y: p.y + grab.off.y }, s2 = snapPoint(t);
          sx = s2.x - t.x; sy = s2.y - t.y;
        }
        for (const m of gesture.members) m.body.setTransform({ x: p.x + m.off.x + sx, y: p.y + m.off.y + sy }, m.body.getAngle());
      }
      break;
    case 'rect': {
      const x0 = Math.min(p.x, gesture.start.x), y0 = Math.min(p.y, gesture.start.y);
      state.preview = { kind: 'area', x: x0 + Math.abs(p.x - gesture.start.x) / 2, y: y0 + Math.abs(p.y - gesture.start.y) / 2,
        w: Math.abs(p.x - gesture.start.x), h: Math.abs(p.y - gesture.start.y), color: 'rgba(77,150,255,0.15)' };
      break;
    }
    case 'part':
      gesture.p = p;
      state.preview = { kind: 'part', bodies: buildPart(state.partId, p.x, p.y).bodies };
      break;
    case 'circle':
    case 'box':
      state.preview = previewShape(gesture, p); break;
    case 'pen': {
      const last = gesture.points[gesture.points.length - 1];
      if (Math.hypot(p.x - last.x, p.y - last.y) > 0.3) gesture.points.push(p);
      break;
    }
    case 'link':
    case 'rocket': state.preview = { kind: 'link', a: gesture.start, b: p }; break;
    case 'draw': {
      const last = gesture.points[gesture.points.length - 1];
      if (Math.hypot(p.x - last.x, p.y - last.y) > 0.1) gesture.points.push(p);
      break;
    }
    case 'area': state.preview = previewArea(gesture, p); break;
    case 'erase': eraseAt(p, gesture); break;
    case 'resize': {
      const sb = findBody(gesture.id), body = physics.bodies.get(gesture.id);
      if (sb.kind === 'circle') {
        const c = body.getPosition();
        sb.r = clamp(Math.hypot(p.x - c.x, p.y - c.y), 0.15, 8);
      } else {
        const l = body.getLocalPoint(p);
        sb.w = clamp(2 * Math.abs(l.x), 0.15, 20);
        sb.h = clamp(2 * Math.abs(l.y), 0.15, 20);
      }
      gesture.changed = true;
      rebuild();
      break;
    }
  }
}

export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
// 📐 Snap: things land on a ½ m grid. Holding Alt places freely for a moment.
export const SNAP = 0.5;
export const snapping = (e) => state.snap && !e?.altKey;
export const snapPoint = (p) => ({ x: Math.round(p.x / SNAP) * SNAP, y: Math.round(p.y / SNAP) * SNAP });
// glass, metal, magnet… have their own look; everything else gets the next bright colour
export const shapeColor = () => MATERIALS[state.material]?.color || nextColor();

export function endGesture(e) {
  if (!gesture) return;
  const g = gesture;
  gesture = null;
  state.preview = null;
  const raw = worldAt(e);
  const p = g.snap && snapping(e) && g.type !== 'move' ? snapPoint(raw) : raw;

  switch (g.type) {
    case 'grab': physics.release(); break;
    case 'move':
      if (g.moved) {
        const pos = g.body.getPosition(), dx = pos.x - g.start.x, dy = pos.y - g.start.y;
        commit((s) => transformPieces(s, g.members.map((m) => m.body.getUserData().id), (q) => ({ x: q.x + dx, y: q.y + dy })));
      } else if (g.toggle) {                     // tapping a picked thing un-picks it
        g.toggle.forEach((id) => state.multi.delete(id));
        updateUI();
      }
      break;
    case 'rect': {
      const x0 = Math.min(p.x, g.start.x), x1 = Math.max(p.x, g.start.x), y0 = Math.min(p.y, g.start.y), y1 = Math.max(p.y, g.start.y);
      if (x1 - x0 < 0.3 && y1 - y0 < 0.3) { state.multi.clear(); updateUI(); break; }   // tap on empty space: let go
      state.multi.clear();
      for (const b of state.scene.bodies) {
        if (b.kind === 'ground' || b.locked) continue;
        if (b.x >= x0 && b.x <= x1 && b.y >= y0 && b.y <= y1) groupOf(b.id).forEach((id) => state.multi.add(id));
      }
      flash(state.multi.size ? `⬚ ${state.multi.size} picked – drag one to move them all` : '⬚ Nothing inside the box');
      updateUI();
      break;
    }
    case 'part': {
      const part = buildPart(state.partId, p.x, p.y);
      const n = state.scene.bodies.length - 1 + part.bodies.length;
      if (n > LIMITS.bodies) { flash(LIMIT_MSG.bodies); break; }
      commit((s) => {
        s.bodies.push(...part.bodies); s.joints.push(...part.joints);
        s.thrusters.push(...part.thrusters); (s.wires ||= []).push(...part.wires);
      });
      sound.pop();
      flash('🧩 Ta-da! Press ▶ Play – or tap it with ✋ to move it');
      break;
    }
    case 'circle': {
      if (!roomFor('bodies')) break;
      const pv = previewShape(g, p);
      commit((s) => s.bodies.push(circle(pv.x, pv.y, pv.r, state.material, g.color)));
      sound.pop();
      break;
    }
    case 'box': {
      if (!roomFor('bodies')) break;
      const pv = previewShape(g, p);
      commit((s) => s.bodies.push(box(pv.x, pv.y, pv.w, pv.h, state.material, g.color)));
      sound.pop();
      break;
    }
    case 'pen': {
      const pts = g.points;
      if (pts.length < 2) { flash('✏️ Drag to draw a ramp'); break; }
      if (!roomFor('bodies')) break;
      const o = pts[0];
      commit((s) => s.bodies.push(line(o.x, o.y, pts.map((q) => ({ x: q.x - o.x, y: q.y - o.y })))));
      sound.pop();
      break;
    }
    case 'link': placeLink(g, p); break;
    case 'draw': {
      const shape = strokeToShape(g.points);
      if (!shape.ok) { flash('🖍️ Draw a bigger shape (go round and come back)'); break; }
      if (!roomFor('bodies')) break;
      commit((s) => s.bodies.push(poly(shape.centre.x, shape.centre.y, shape.points, state.material, g.color)));
      sound.pop();
      break;
    }
    case 'rocket': {
      if (!roomFor('thrusters')) break;
      const dx = p.x - g.start.x, dy = p.y - g.start.y, len = Math.hypot(dx, dy);
      const dir = len < 0.3 ? { x: 0, y: 1 } : { x: dx / len, y: dy / len };
      const ld = g.body.getLocalVector(dir), lp = g.body.getLocalPoint(g.start);
      commit((s) => s.thrusters.push(rocket(g.body.getUserData().id, { x: lp.x, y: lp.y }, { x: ld.x, y: ld.y })));
      sound.click();
      flash('🚀 Rocket on! Press Play to blast off');
      break;
    }
    case 'area': {
      if (!roomFor('bodies')) break;
      const pv = previewArea(g, p);
      commit((s) => s.bodies.push(({ water, goal, wind: windZone })[g.kind](pv.x, pv.y, pv.w, pv.h)));
      sound.pop();
      break;
    }
    case 'resize':
      if (g.changed) {
        state.undo.push(g.before);
        state.redo = [];
        save();
        updateUI();
      }
      break;
  }
}
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  state.returning = false;
  const r = canvas.getBoundingClientRect();
  cam.zoomAt(Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top, r.width, r.height);
}, { passive: false });

export function previewArea(g, p) {
  const dx = p.x - g.start.x, dy = p.y - g.start.y;
  const color = { water: 'rgba(77,150,255,0.5)', goal: 'rgba(107,203,119,0.5)', wind: 'rgba(176,190,197,0.5)' }[g.kind];
  let w = Math.min(40, Math.abs(dx)), h = Math.min(20, Math.abs(dy));
  if (g.snap && Math.max(w, h) >= 0.5 && Math.min(w, h) < 0.5) {
    w = Math.max(w, 0.5); h = Math.max(h, 0.5);
    return { kind: 'area', x: g.start.x + (Math.sign(dx) || 1) * w / 2, y: g.start.y + (Math.sign(dy) || 1) * h / 2, w, h, color };
  }
  if (w < 0.4 || h < 0.4) {
    [w, h] = { water: [6, 3], goal: [3, 2.5], wind: [6, 3] }[g.kind];
    return { kind: 'area', x: g.start.x, y: g.start.y, w, h, color };
  }
  return { kind: 'area', x: g.start.x + dx / 2, y: g.start.y + dy / 2, w, h, color };
}

export function previewShape(g, p) {
  const dx = p.x - g.start.x, dy = p.y - g.start.y;
  if (g.type === 'circle') {
    let r = Math.min(8, Math.hypot(dx, dy));
    if (g.snap) r = Math.round(r * 4) / 4;
    if (r < 0.15) r = 0.5;
    return { kind: 'circle', x: g.start.x, y: g.start.y, r, color: g.color };
  }
  let w = Math.min(20, Math.abs(dx)), h = Math.min(20, Math.abs(dy));
  if (g.snap && Math.max(w, h) >= 0.5) {
    // with 📐 Snap a thin drag still makes a thin box: never thinner than one grid step
    const sw = Math.max(w, 0.5), sh = Math.max(h, 0.5);
    return { kind: 'box', x: g.start.x + (Math.sign(dx) || 1) * sw / 2, y: g.start.y + (Math.sign(dy) || 1) * sh / 2, w: sw, h: sh, color: g.color };
  }
  if (w < 0.15 || h < 0.15) return { kind: 'box', x: g.start.x, y: g.start.y, w: 1, h: 1, color: g.color };
  return { kind: 'box', x: g.start.x + dx / 2, y: g.start.y + dy / 2, w, h, color: g.color };
}

// ---------------------------------------------------------------- joint tools
export function placePin(kind, p, hits) {
  if (kind === 'motor') {
    const existing = physics.jointAt(p, jointTolerance());
    if (existing && existing.getUserData().kind === 'motor') {
      const id = existing.getUserData().id;
      commit((s) => { const j = s.joints.find((x) => x.id === id); j.speed = -(j.speed ?? -6); });
      flash('🔄 Motor flipped! (to remove it, use 🧽 Erase)');
      sound.click();
      return;
    }
  }
  if (!hits.length) { flash('👆 Tap on a shape'); return; }
  let B = hits[0], A = hits[1] || null;
  // a motor should drive the wheel, so put the round thing on side B
  if (kind === 'motor' && A && A.getUserData().kind === 'circle' && B.getUserData().kind !== 'circle') [A, B] = [B, A];
  const sbA = A?.getUserData(), sbB = B.getUserData();
  if (sbB.fixed && (!sbA || sbA.fixed)) { flash('📌 That is already stuck in place'); return; }
  if (!roomFor('joints')) return;

  commit((s) => s.joints.push(joint(
    kind,
    sbA ? sbA.id : null, A ? A.getLocalPoint(p) : { x: p.x, y: p.y },
    sbB.id, B.getLocalPoint(p),
    kind === 'motor' ? { speed: -6 } : {},
  )));
  sound.click();
  flash(kind === 'motor' ? '⚙️ Motor added – press Play!' : A ? '📍 Pinned together' : '📍 Pinned to the background');
}

// Glue: tap one shape, then another. (Tapping where two shapes overlap glues them straight away.)
// The two shapes keep their distance and move as one piece.
export function placeGlue(p, hits) {
  const first = state.glueFirst && physics.bodies.get(state.glueFirst.id);
  if (!first) {
    state.glueFirst = null;
    if (hits.length >= 2) { addGlue(hits[1], hits[1].getLocalPoint(p), hits[0], p); return; }
    if (!hits.length) { flash('🧴 Tap the first shape you want to glue'); return; }
    state.glueFirst = { id: hits[0].getUserData().id, local: hits[0].getLocalPoint(p) };
    sound.click();
    flash('🧴 Now tap the shape to glue it to');
    return;
  }
  const second = hits.find((b) => b !== first);
  if (!second) {
    state.glueFirst = null;
    flash(hits.length ? '🧴 Pick a different shape – glue cancelled' : '🧴 Glue cancelled');
    return;
  }
  addGlue(first, state.glueFirst.local, second, p);
}

export function addGlue(A, localA, B, pB) {
  state.glueFirst = null;
  const sbA = A.getUserData(), sbB = B.getUserData();
  if (sbA.fixed && sbB.fixed) { flash('📌 Both are already stuck in place'); return; }
  if (!roomFor('joints')) return;
  commit((s) => s.joints.push(joint('glue', sbA.id, { x: localA.x, y: localA.y }, sbB.id, B.getLocalPoint(pB))));
  sound.click();
  flash('🧴 Stuck together!');
}

export function placeLink(g, p) {
  const endBody = physics.bodiesAt(p, tolerance())[0] || null;
  const A = g.startBody, B = endBody;
  if (Math.hypot(p.x - g.start.x, p.y - g.start.y) < 0.3) { flash(`Drag to make the ${g.kind} longer`); return; }
  if (!A && !B) { flash('Start or end on a shape'); return; }
  if (A && A === B) { flash('Connect two different things'); return; }
  if (!roomFor('joints')) return;
  const sbA = A?.getUserData(), sbB = B?.getUserData();
  commit((s) => s.joints.push(joint(
    g.kind,
    sbA ? sbA.id : null, A ? A.getLocalPoint(g.start) : { x: g.start.x, y: g.start.y },
    sbB ? sbB.id : null, B ? B.getLocalPoint(p) : { x: p.x, y: p.y },
  )));
  sound.click();
}

// One swipe erases either joints or shapes, never both,
// so erasing a motor doesn't also wipe out the wheel under it.
export function removeJoint(id) {
  if (state.selectedJointId === id) state.selectedJointId = null;
  commit((s) => { s.joints = s.joints.filter((x) => x.id !== id); pruneWires(s); });
  sound.erase();
}
export function removeRocket(id) {
  if (state.selectedJointId === id) state.selectedJointId = null;
  commit((s) => { s.thrusters = s.thrusters.filter((x) => x.id !== id); pruneWires(s); });
  sound.erase();
}
export function removeWire(id) {
  if (state.selectedJointId === id) state.selectedJointId = null;
  commit((s) => { s.wires = s.wires.filter((x) => x.id !== id); });
  sound.erase();
}
export const removeThing = (id) => (findRocket(id) ? removeRocket(id) : findWire(id) ? removeWire(id) : removeJoint(id));

// Wire: tap a button and a motor/rocket (either order). Pressing the button then controls it.
function wireTargetAt(p) {
  const rk = physics.rocketAt(p, jointTolerance());
  if (rk) return rk.id;
  const j = physics.jointAt(p, jointTolerance());
  return j?.getUserData().kind === 'motor' ? j.getUserData().id : null;
}
export function placeWire(p, hits) {
  const btn = hits.find((b) => b.getUserData()?.kind === 'button')?.getUserData();
  const target = btn ? null : wireTargetAt(p);
  const first = state.wireFirst;
  if (!btn && !target) {
    state.wireFirst = null;
    flash(first ? '🔌 Wire cancelled' : '🔌 Tap a 🔘 button, or a ⚙️ motor / 🚀 rocket');
    return;
  }
  const picked = btn ? { kind: 'button', id: btn.id } : { kind: 'target', id: target };
  if (!first || first.kind === picked.kind) {
    state.wireFirst = picked;
    sound.click();
    flash(picked.kind === 'button' ? '🔌 Now tap the ⚙️ motor or 🚀 rocket it should control' : '🔌 Now tap the 🔘 button that controls it');
    return;
  }
  state.wireFirst = null;
  const from = picked.kind === 'button' ? picked.id : first.id, to = picked.kind === 'target' ? picked.id : first.id;
  if (state.scene.wires?.some((w) => w.from === from && w.to === to)) { flash('🔌 Those are already connected'); return; }
  if (!roomFor('joints')) return;
  commit((s) => { s.wires ||= []; s.wires.push(wire(from, to)); });
  sound.press();
  const action = findBody(from)?.action ?? 'start';
  flash({ start: '⚡ Connected! It waits until something presses the button', stop: '⚡ Connected! Pressing the button stops it', flip: '⚡ Connected! Pressing the button flips it' }[action]);
}

export function eraseAt(p, g) {
  if (g.what !== 'bodies') {
    const onShape = pickable(physics.bodiesAt(p, tolerance())).length > 0, near = onShape ? tolerance() * 0.8 : jointTolerance();
    const rk = physics.rocketAt(p, near);
    if (rk) { g.what = 'joints'; removeRocket(rk.id); return; }
    const j = physics.jointAt(p, near);
    if (j) { g.what = 'joints'; removeJoint(j.getUserData().id); return; }
    const wr = pickable(physics.bodiesAt(p, tolerance())).length ? null : physics.wireAt(p, tolerance());
    if (wr) { g.what = 'joints'; removeWire(wr.id); return; }
  }
  if (g.what === 'joints') return;
  const hit = pickable(physics.bodiesAt(p, tolerance()))[0];
  if (hit) {
    g.what = 'bodies';
    sound.erase();
    const ids = groupOf(hit.getUserData().id);   // erasing a part erases all of it
    if (ids.includes(state.selectedId)) state.selectedId = null;
    commit((s) => ids.forEach((id) => removeBody(s, id)));
  }
}
