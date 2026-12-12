// Mouse and touch: every tool on the canvas, pinch-zoom, panning, previews, joints, erasing.
import * as sound from './sound.js';
import { strokeToShape } from './geometry.js';
import { SENSOR_KINDS } from './physics.js';
import { handlePoint } from './render.js';
import { MATERIALS, box, button, circle, gear, gearRadius, gearTeethFor, goal, joint, line, nextColor, poly, rocket, rod, rodEnds, star, toLocal, toWorld, uid, water, windZone, wire } from './scene.js';
import { LIMITS, LIMIT_MSG, cam, canvas, commit, findBody, findJoint, findRocket, findWire, flash, groupOf, physics, pruneWires, rebuild, removeBody, roomFor, save, state, transformPieces, updateUI } from './app.js';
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
    // tap one of your own 🔘 buttons to press it (a challenge's buttons have to be pressed by things)
    const btn = physics.bodiesAt(p, tolerance()).map((b) => b.getUserData()).find((sb) => sb?.kind === 'button' && !sb.locked);
    if (btn) { physics.buttonTouched(btn, +1); gesture = { type: 'press', btn }; return; }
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
      // the two end handles of a selected 🦴 rod: drag one to stretch or turn the rod
      const selRod = state.selectedId && findBody(state.selectedId);
      if (selRod?.rod && !selRod.locked) {
        const ends = rodEnds(selRod).map((q) => toWorld(selRod, q));
        const i = ends.findIndex((q) => Math.hypot(p.x - q.x, p.y - q.y) < 18 / cam.scale);
        if (i >= 0) { gesture = { type: 'rodEnd', id: selRod.id, end: i, fixed: ends[1 - i], color: selRod.color, moved: false }; break; }
      }
      // small things first (rockets, pins), then shapes, and wires only where there is no shape
      // when the finger is on a shape, a pin/rocket only wins if it's right under the finger
      const onShape = pickable(hits).length > 0, near = onShape ? tolerance() * 0.8 : jointTolerance();
      const rk = physics.rocketAt(p, near);
      const j = rk ? null : physics.jointAt(p, near);
      const wr = rk || j || onShape ? null : physics.wireAt(p, tolerance());
      // a pin sitting on a shape: pressing there drags the shape (a tap still picks the pin);
      // once the pin is picked, dragging it moves the pin
      const shapeUnder = pickable(hits)[0];
      const tapPicks = j && shapeUnder && state.selectedJointId !== j.getUserData().id ? j.getUserData().id : null;
      if (rk || (j && !tapPicks) || wr) {
        state.selectedJointId = rk ? rk.id : j ? j.getUserData().id : wr.id;
        state.selectedId = null;
        // drag a pin to move it, or a rope / spring / glue by one of its ends
        if (j) {
          const sj = j.getUserData();
          let end = 'pin', fixedEnd = null;
          if (sj.kind === 'spring' || sj.kind === 'rope' || sj.kind === 'glue' || sj.kind === 'pulley') {
            const pa = physics.anchorPoint(sj.a, sj.la), pb = physics.anchorPoint(sj.b, sj.lb);
            const da = Math.hypot(p.x - pa.x, p.y - pa.y), db = Math.hypot(p.x - pb.x, p.y - pb.y);
            end = Math.min(da, db) < jointTolerance() ? (da <= db ? 'a' : 'b') : null;
            fixedEnd = end === 'a' ? pb : pa;
            if (sj.kind === 'pulley') {
              fixedEnd = sj.p;
              if (Math.hypot(p.x - sj.p.x, p.y - sj.p.y) < (sj.r ?? 0.35) + jointTolerance() * 0.5) end = 'wheel';
            }
          }
          if (end) gesture = { type: 'jointDrag', id: sj.id, kind: sj.kind, end, fixed: fixedEnd, start: p, moved: false, snap };
        }
        updateUI();
        break;
      }
      state.selectedJointId = null;
      const hit = pickable(hits)[0];
      if (hit) {
        const sb = hit.getUserData();
        state.selectedId = sb.id;
        const lp = hit.getLocalPoint(p);
        state.tapPoint = { id: sb.id, local: { x: lp.x, y: lp.y } }; // a ✏️ pen goes where you tapped
        const pos = hit.getPosition();
        gesture = { type: 'move', body: hit, sb, off: { x: pos.x - p.x, y: pos.y - p.y }, moved: false, start: { x: pos.x, y: pos.y }, snap, tapPicks };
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
    case 'peg': case 'wheel': case 'gear': // round things: tap for the usual size, drag for bigger
      gesture = { type: 'circle', tool: state.tool, start: sp, color: state.tool === 'peg' ? '#8d6e63' : state.tool === 'wheel' ? '#37474f' : shapeColor(), snap };
      state.preview = previewShape(gesture, p);
      break;
    case 'wall': case 'platform': case 'magnet': // boxes with a ready-made size and stuff
      gesture = { type: 'box', preset: state.tool, start: sp, color: PRESET[state.tool].color, snap };
      state.preview = previewShape(gesture, p);
      break;
    case 'triangle':
      gesture = { type: 'tri', start: sp, color: shapeColor(), snap };
      state.preview = previewTri(gesture, p);
      break;
    case 'lever':
      gesture = { type: 'lever', start: sp, snap };
      state.preview = { kind: 'rod', a: sp, b: sp, color: '#c08a55', pinA: false, pinB: false };
      break;
    case 'pulley':
      placePulley(sp, solid(hits));
      break;
    case 'car':
    case 'bike':
    case 'ragdoll':
      state.partId = state.tool;
      gesture = { type: 'part', p: sp, snap };
      state.preview = { kind: 'part', bodies: buildPart(state.tool, sp.x, sp.y).bodies };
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
    case 'marker': placePen(p, hits); break;
    case 'rod': {
      const start = rodEndAt(p, e), color = shapeColor();
      gesture = { type: 'rod', start, color };
      state.preview = { kind: 'rod', a: start.p, b: start.p, color, pinA: !!start.body, pinB: false };
      break;
    }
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
    case 'tri': state.preview = previewTri(gesture, p); break;
    case 'lever': state.preview = { kind: 'rod', a: gesture.start, b: p, color: '#c08a55', pinA: false, pinB: false }; break;
    case 'pen': {
      const last = gesture.points[gesture.points.length - 1];
      if (Math.hypot(p.x - last.x, p.y - last.y) > 0.3) gesture.points.push(p);
      break;
    }
    case 'link':
    case 'rocket': state.preview = { kind: 'link', a: gesture.start, b: p }; break;
    case 'jointDrag':
      if (Math.hypot(p.x - gesture.start.x, p.y - gesture.start.y) > 0.1) gesture.moved = true;
      if (gesture.moved) state.preview = gesture.end === 'pin' ? { kind: 'pinDrag', p } : gesture.end === 'wheel' ? { kind: 'pulleyWheel', p, r: 0.35 } : { kind: 'link', a: gesture.fixed, b: p };
      break;
    case 'rodEnd': {
      const end = rodEndAt(raw, e, gesture.id);
      gesture.moved = true;
      state.preview = { kind: 'rod', a: gesture.fixed, b: end.p, color: gesture.color, pinA: false, pinB: !!end.body };
      break;
    }
    case 'rod': {
      const end = rodEndAt(raw, e);
      state.preview = { kind: 'rod', a: gesture.start.p, b: end.p, color: gesture.color, pinA: !!gesture.start.body, pinB: !!end.body };
      break;
    }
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
        if (sb.gear) { sb.gear = gearTeethFor(sb.r); sb.r = gearRadius(sb.gear); } // gears grow a whole tooth at a time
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
    case 'press': physics.buttonTouched(g.btn, -1); break;
    case 'move':
      if (g.moved) {
        const pos = g.body.getPosition();
        let dx = pos.x - g.start.x, dy = pos.y - g.start.y;
        const ids = g.members.map((m) => m.body.getUserData().id);
        const mesh = g.members.length === 1 && g.sb.gear ? meshSpot(g.sb, { x: pos.x, y: pos.y }) : null;
        if (mesh) { dx = mesh.x - g.start.x; dy = mesh.y - g.start.y; }
        commit((s) => { transformPieces(s, ids, (q) => ({ x: q.x + dx, y: q.y + dy })); gearAxlesFollow(s, ids); });
        if (mesh) { flash('⚙️ Gears meshed – turn one and the other turns too'); sound.click(); }
      } else if (g.tapPicks) {                   // a tap (no drag) on a pin picks the pin
        state.selectedId = null;
        state.selectedJointId = g.tapPicks;
        updateUI();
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
      const pv = previewShape(g, p), tapped = Math.hypot(p.x - g.start.x, p.y - g.start.y) < 0.15;
      if (g.tool === 'wheel') { placeWheel(g.start, pv.r); break; }
      if (g.tool === 'gear') { placeGear(g.start, tapped ? 12 : gearTeethFor(pv.r)); break; }
      const c = circle(pv.x, pv.y, pv.r, g.tool === 'peg' ? 'normal' : state.material, g.color);
      if (g.tool === 'peg') c.fixed = true;
      commit((s) => s.bodies.push(c));
      sound.pop();
      break;
    }
    case 'box': {
      if (!roomFor('bodies')) break;
      const pv = previewShape(g, p), pre = g.preset && PRESET[g.preset];
      const b = box(pv.x, pv.y, pv.w, pv.h, pre ? pre.material : state.material, g.color);
      if (pre?.fixed) b.fixed = true;
      commit((s) => s.bodies.push(b));
      sound.pop();
      if (g.preset === 'magnet') flash('🧲 A magnet – it pulls metal and other magnets while playing');
      break;
    }
    case 'tri': {
      if (!roomFor('bodies')) break;
      const pv = previewTri(g, p);
      commit((s) => s.bodies.push(poly(g.start.x, g.start.y, pv.points.map((q) => ({ x: q.x - g.start.x, y: q.y - g.start.y })), state.material, g.color)));
      sound.pop();
      break;
    }
    case 'lever': placeLever(g.start, p); break;
    case 'pen': {
      const pts = g.points;
      if (pts.length < 2) { flash('🛝 Drag to draw a ramp'); break; }
      if (!roomFor('bodies')) break;
      const o = pts[0];
      commit((s) => s.bodies.push(line(o.x, o.y, pts.map((q) => ({ x: q.x - o.x, y: q.y - o.y })))));
      sound.pop();
      break;
    }
    case 'link': placeLink(g, p); break;
    case 'rod': placeRod(g, rodEndAt(raw, e)); break;
    case 'jointDrag':
      if (!g.moved) break;
      if (g.end === 'pin') movePin(g.id, p);
      else if (g.end === 'wheel') { commit((s) => { s.joints.find((j) => j.id === g.id).p = { x: p.x, y: p.y }; }); sound.click(); }
      else moveJointEnd(g.id, g.end, p);
      break;
    case 'rodEnd':
      if (g.moved) stretchRod(g.id, g.end, rodEndAt(raw, e, g.id));
      break;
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

// Ready-made boxes: walls stand on the spot you tap, platforms and magnets sit around it.
const PRESET = {
  wall: { w: 0.4, h: 3, material: 'wood', color: '#a1887f', fixed: true, standsOn: true },
  platform: { w: 4, h: 0.4, material: 'wood', color: '#a1887f', fixed: true },
  magnet: { w: 1, h: 0.5, material: 'magnet', color: '#e53935' },
};

// A triangle around the spot you tap (drag to make it bigger)
export function previewTri(g, p) {
  const d = Math.hypot(p.x - g.start.x, p.y - g.start.y);
  let s = d < 0.15 ? 1.2 : Math.min(12, Math.max(0.4, d * 1.7));
  if (g.snap) s = Math.max(0.5, Math.round(s * 2) / 2);
  const h = (s * Math.sqrt(3)) / 2, { x, y } = g.start;
  return { kind: 'stroke', color: g.color, points: [{ x: x - s / 2, y: y - h / 3 }, { x: x + s / 2, y: y - h / 3 }, { x, y: y + (2 * h) / 3 }] };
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
  if (w < 0.15 || h < 0.15) {
    const pre = g.preset && PRESET[g.preset];
    if (pre) return { kind: 'box', x: g.start.x, y: g.start.y + (pre.standsOn ? pre.h / 2 : 0), w: pre.w, h: pre.h, color: g.color };
    return { kind: 'box', x: g.start.x, y: g.start.y, w: 1, h: 1, color: g.color };
  }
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
    if (existing && existing.getUserData().kind === 'hinge' && !existing.getUserData().locked) {
      // a pin (e.g. at the end of a rod) becomes a motor: that's how you drive a linkage
      const id = existing.getUserData().id;
      commit((s) => { const j = s.joints.find((x) => x.id === id); j.kind = 'motor'; j.speed = -6; });
      flash('⚙️ The pin is now a motor – press Play!');
      sound.click();
      return;
    }
  }
  if (!hits.length) { flash('👆 Tap on a shape'); return; }
  let B = hits[0], A = hits[1] || null;
  // a gear (or anything with one on top) turns on its centre
  const gearHit = hits.find((b) => b.getUserData()?.gear);
  if (gearHit) { B = gearHit; A = hits.find((b) => b !== gearHit) || null; const c = gearHit.getPosition(); p = { x: c.x, y: c.y }; }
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

// ---------------------------------------------------------------- 🦴 rods (linkages)
// Where a rod end goes: it hops onto a nearby pin hole or pin, so linkages join up exactly.
// `body` is what that end will be pinned to (null = a free end).
export function rodEndAt(raw, e, skipId = null) {
  let best = null, bd = jointTolerance();
  for (const b of physics.order) {
    const sb = b.getUserData();
    if (!sb?.rod || sb.locked || sb.id === skipId) continue;
    for (const q of rodEnds(sb)) {
      const w = b.getWorldPoint(q), d = Math.hypot(w.x - raw.x, w.y - raw.y);
      if (d < bd) { bd = d; best = { p: { x: w.x, y: w.y }, body: b }; }
    }
  }
  for (let j = physics.world.getJointList(); j; j = j.getNext()) {
    const sj = j.getUserData();
    if (sj?.kind !== 'hinge' && sj?.kind !== 'motor') continue;
    if (skipId && (sj.a === skipId || sj.b === skipId)) continue;
    const w = j.getAnchorA(), d = Math.hypot(w.x - raw.x, w.y - raw.y);
    if (d < bd) { bd = d; best = { p: { x: w.x, y: w.y }, body: j.getBodyB().getUserData() ? j.getBodyB() : j.getBodyA() }; }
  }
  if (best) return best;
  const p = snapping(e) ? snapPoint(raw) : raw;
  const under = solid(physics.bodiesAt(p, tolerance() * 0.5))
    .filter((b) => (!b.getUserData()?.locked || b.getUserData()?.kind === 'ground') && b.getUserData()?.id !== skipId);
  return { p, body: under[0] || null };
}

export function placeRod(g, end) {
  const a = g.start.p, b = end.p;
  if (Math.hypot(b.x - a.x, b.y - a.y) < 0.4) { flash('🦴 Drag to make the rod longer'); return; }
  if (!roomFor('bodies')) return;
  const r = rod(a.x, a.y, b.x, b.y, state.material, g.color);
  const [ea, eb] = rodEnds(r);
  const pins = [];
  for (const [body, p, local] of [[g.start.body, a, ea], [end.body, b, eb]]) {
    if (!body) continue;
    const lp = body.getLocalPoint(p);
    pins.push(joint('hinge', body.getUserData().id, { x: lp.x, y: lp.y }, r.id, local));
  }
  const room = Math.max(0, LIMITS.joints - state.scene.joints.length);
  if (pins.length > room) { flash(LIMIT_MSG.joints); pins.length = room; }
  commit((s) => { s.bodies.push(r); s.joints.push(...pins); });
  sound.click();
  flash(pins.length === 2 ? '🦴 Rod pinned at both ends' : pins.length ? '🦴 Rod pinned at one end – the other end is free'
    : '🦴 A loose rod. Start or end a rod on a shape or a pin hole to pin it there');
}

// ---------------------------------------------------------------- vehicles and machines
const shapesUnder = (p) => solid(physics.bodiesAt(p, 0.05)).filter((b) => { const sb = b.getUserData(); return sb && !sb.locked && !['ground', 'line'].includes(sb.kind); });

// A wheel on an axle: tapped on a shape, it is pinned there and can turn (add a Motor to drive it).
export function placeWheel(at, r) {
  const target = shapesUnder(at)[0] || null;
  const w = circle(at.x, at.y, Math.max(0.2, r), 'rubber', '#37474f');
  if (target && !roomFor('joints')) return;
  commit((s) => {
    s.bodies.push(w);
    if (target) { const l = target.getLocalPoint(at); s.joints.push(joint('hinge', target.getUserData().id, { x: l.x, y: l.y }, w.id, { x: 0, y: 0 })); }
  });
  sound.pop();
  flash(target ? '🛞 Wheel on an axle – add a Motor (Vehicles) to make it drive' : '🛞 A loose wheel – tap on a shape to give it an axle');
}

// A gear turns on a pin at its middle (into the shape under it, or the background).
// Close to another gear, it slides over so the teeth mesh.
export function placeGear(at, teeth) {
  const r = gearRadius(teeth), spot = meshSpot({ id: null, r }, at) || at;
  const g = gear(spot.x, spot.y, teeth, state.material, shapeColor());
  const pivot = shapesUnder(spot).find((b) => !b.getUserData().gear) || null;
  if (!roomFor('joints')) return;
  commit((s) => {
    s.bodies.push(g);
    const l = pivot ? pivot.getLocalPoint(spot) : spot;
    s.joints.push(joint('hinge', pivot ? pivot.getUserData().id : null, { x: l.x, y: l.y }, g.id, { x: 0, y: 0 }));
  });
  sound.click();
  flash(spot !== at ? '⚙️ Gears meshed – turn one and the other turns too' : `⚙️ A gear with ${teeth} teeth, on a pin – put another gear right next to it`);
}

// A lever: a plank that tips on a pivot under its middle.
export function placeLever(a, b) {
  let len = Math.hypot(b.x - a.x, b.y - a.y), ang = Math.atan2(b.y - a.y, b.x - a.x);
  let mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  if (len < 1) { len = 4; ang = 0; mid = a; }
  if (state.scene.bodies.length + 1 > LIMITS.bodies || !roomFor('joints')) { flash(LIMIT_MSG.bodies); return; }
  const group = uid(), ghost = uid();
  const plank = { ...box(mid.x, mid.y, len, 0.25, 'wood', '#c08a55', ang), group, groupName: 'Lever', noCollide: ghost };
  const fulcrum = { ...poly(mid.x, mid.y, [{ x: 0, y: 0 }, { x: -0.5, y: -0.9 }, { x: 0.5, y: -0.9 }], 'normal', '#6d4c41'), fixed: true, group, groupName: 'Lever', noCollide: ghost };
  commit((s) => { s.bodies.push(fulcrum, plank); s.joints.push(joint('hinge', fulcrum.id, { x: 0, y: 0 }, plank.id, { x: 0, y: 0 })); });
  sound.click();
  flash('⚖️ A lever – drop something heavy on one end and the other end goes up');
}

// Pulley: tap the first thing, then where the wheel hangs, then the second thing.
export function placePulley(p, hits) {
  const st = state.pulleyStep;
  const body = hits.find((b) => { const sb = b.getUserData(); return sb && !['ground', 'line'].includes(sb.kind); }) || null;
  if (!st) {
    if (!body) { flash('🛞 Tap the first thing that should hang on the pulley'); return; }
    const l = body.getLocalPoint(p);
    state.pulleyStep = { a: body.getUserData().id, la: { x: l.x, y: l.y } };
    sound.click();
    flash('🛞 Now tap where the pulley wheel hangs – above both things');
    updateUI();
    return;
  }
  if (!st.wheel) {
    st.wheel = { x: p.x, y: p.y };
    state.preview = { kind: 'pulleyWheel', p: st.wheel, r: 0.35 };
    sound.click();
    flash('🛞 Now tap the second thing');
    return;
  }
  if (!body || body.getUserData().id === st.a) { flash('🛞 Tap a different thing for the other end of the rope'); return; }
  if (!roomFor('joints')) return;
  const l = body.getLocalPoint(p);
  state.pulleyStep = null;
  state.preview = null;
  commit((s) => s.joints.push(joint('pulley', st.a, st.la, body.getUserData().id, { x: l.x, y: l.y }, { p: st.wheel, r: 0.35 })));
  sound.click();
  flash('🛞 Pulley ready – the heavier side goes down and pulls the other one up');
}

// ---------------------------------------------------------------- ⚙️ gears
// Dropped close to another gear, a gear slides to exactly touching it, so the teeth mesh.
export function meshSpot(sb, at) {
  let best = null, bd = 0.6;
  for (const o of state.scene.bodies) {
    if (!o.gear || o.id === sb.id) continue;
    const d = Math.hypot(at.x - o.x, at.y - o.y), want = o.r + sb.r, off = Math.abs(d - want);
    if (off < bd && d > 1e-6) { bd = off; best = { x: o.x + ((at.x - o.x) / d) * want, y: o.y + ((at.y - o.y) / d) * want }; }
  }
  return best;
}
// A moved gear takes its axle along: a pin at its centre into something that didn't move is re-attached there.
export function gearAxlesFollow(s, ids) {
  const moved = new Set(ids);
  for (const id of ids) {
    const g = s.bodies.find((b) => b.id === id);
    if (!g?.gear) continue;
    for (const j of s.joints) {
      if (j.kind !== 'hinge' && j.kind !== 'motor') continue;
      const side = j.a === id ? 'a' : j.b === id ? 'b' : null;
      if (!side) continue;
      const mine = side === 'a' ? j.la : j.lb, other = side === 'a' ? j.b : j.a, okey = side === 'a' ? 'lb' : 'la';
      if (Math.hypot(mine.x, mine.y) > 0.05 || !other || moved.has(other)) continue;
      const ob = s.bodies.find((b) => b.id === other);
      if (ob) j[okey] = toLocal(ob, { x: g.x, y: g.y });
    }
  }
}

// ---------------------------------------------------------------- ✏️ pen tool
// Tap a shape: its pen goes there (one pen per shape). Tap the pen again: it comes off.
export function placePen(p, hits) {
  const body = solid(hits).find((b) => ['circle', 'box', 'poly'].includes(b.getUserData()?.kind) && !b.getUserData().locked);
  if (!body) { flash('✏️ Tap on a shape to give it a pen'); return; }
  const sb = body.getUserData();
  if (sb.pen) {
    const tip = body.getWorldPoint(sb.pen);
    if (Math.hypot(tip.x - p.x, tip.y - p.y) < jointTolerance()) {
      commit((s) => { delete s.bodies.find((b) => b.id === sb.id).pen; });
      sound.erase();
      flash('✏️ Pen taken off');
      return;
    }
  }
  let at = body.getLocalPoint(p);
  if (sb.rod) { // on a rod, a tap near an end hole puts the pen right on the hole
    const hole = rodEnds(sb).find((q) => Math.hypot(q.x - at.x, q.y - at.y) < jointTolerance());
    if (hole) at = hole;
  }
  const had = !!sb.pen;
  commit((s) => { s.bodies.find((b) => b.id === sb.id).pen = { x: +at.x.toFixed(3), y: +at.y.toFixed(3) }; });
  sound.click();
  flash(had ? '✏️ Pen moved' : '✏️ Pen on! Press ▶ Play – it draws where that spot goes');
}

// ---------------------------------------------------------------- moving joints after placing them
const shapesAt = (p) => solid(physics.bodiesAt(p, tolerance())).filter((b) => !b.getUserData()?.locked || b.getUserData()?.kind === 'ground');
const localOf = (body, p) => { const l = body.getLocalPoint(p); return { x: l.x, y: l.y }; };

// A pin or motor dropped somewhere new: it stays on the same two things if they are both there,
// otherwise it pins whatever is under it (like placing a new one). Motor speed and 💥 stay.
export function movePin(id, p) {
  const sj = findJoint(id);
  if (!sj) return;
  const hits = shapesAt(p), ids = hits.map((b) => b.getUserData().id);
  let A, B;
  if ((!sj.a || ids.includes(sj.a)) && (!sj.b || ids.includes(sj.b))) {
    A = sj.a ? physics.bodies.get(sj.a) : null; B = sj.b ? physics.bodies.get(sj.b) : null;
  } else {
    if (!hits.length) { flash('👆 Drop the pin on a shape'); return; }
    B = hits[0]; A = hits[1] || null;
    if (sj.kind === 'motor' && A && A.getUserData().kind === 'circle' && B.getUserData().kind !== 'circle') [A, B] = [B, A];
  }
  if ((!A || A.getUserData().fixed) && (!B || B.getUserData().fixed)) { flash('📌 That is already stuck in place'); return; }
  commit((s) => {
    const j = s.joints.find((x) => x.id === id);
    j.a = A ? A.getUserData().id : null; j.la = A ? localOf(A, p) : { x: p.x, y: p.y };
    j.b = B ? B.getUserData().id : null; j.lb = B ? localOf(B, p) : { x: p.x, y: p.y };
  });
  sound.click();
  flash(JOINT_WORD[sj.kind] + ' moved');
}
const JOINT_WORD = { hinge: '📍 Pin', motor: '⚙️ Motor', glue: '🧴 Glue', spring: '🌀 Spring', rope: '🪢 Rope', pulley: '🛞 Pulley' };

// One end of a rope, spring or glue dropped somewhere new: it attaches to the shape there
// (ropes and springs may also hang from the background).
export function moveJointEnd(id, end, p) {
  const sj = findJoint(id);
  if (!sj) return;
  const other = end === 'a' ? sj.b : sj.a;
  const hit = shapesAt(p).find((b) => b.getUserData().id !== other) || null;
  if ((sj.kind === 'glue' || sj.kind === 'pulley') && !hit) { flash(sj.kind === 'glue' ? '🧴 Glue has to sit on a shape' : '🛞 A pulley rope has to hang on a shape'); return; }
  if (!hit && !other) { flash('Keep at least one end on a shape'); return; }
  if (!hit && shapesAt(p).length) { flash('Connect two different things'); return; }
  if (sj.kind === 'glue' && hit.getUserData().fixed && findBody(other)?.fixed) { flash('📌 Both are already stuck in place'); return; }
  commit((s) => {
    const j = s.joints.find((x) => x.id === id);
    j[end] = hit ? hit.getUserData().id : null;
    j[end === 'a' ? 'la' : 'lb'] = hit ? localOf(hit, p) : { x: p.x, y: p.y };
  });
  sound.click();
  flash(`${JOINT_WORD[sj.kind]} moved`);
}

// Drag one end of a 🦴 rod: the other end stays put; things pinned at the moved end come off,
// and the end pins onto whatever it is dropped on (a motor stays a motor).
export function stretchRod(id, end, target) {
  const old = findBody(id);
  if (!old) return;
  const ends = rodEnds(old).map((q) => toWorld(old, q)), moved = ends[end], fixed = ends[1 - end], q = target.p;
  if (Math.hypot(q.x - fixed.x, q.y - fixed.y) < 0.4) { flash('🦴 That would make the rod too short'); return; }
  const near = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) < 0.05;
  let reuse = null;
  commit((s) => {
    const r = s.bodies.find((b) => b.id === id), was = { ...r };
    const [p0, p1] = end === 1 ? [fixed, q] : [q, fixed];
    r.x = (p0.x + p1.x) / 2; r.y = (p0.y + p1.y) / 2;
    r.angle = Math.atan2(p1.y - p0.y, p1.x - p0.x);
    r.w = Math.hypot(p1.x - p0.x, p1.y - p0.y) + r.h;
    const newEnd = rodEnds(r)[end];
    s.joints = s.joints.filter((j) => {
      for (const side of ['a', 'b']) {
        if (j[side] !== id) continue;
        const key = side === 'a' ? 'la' : 'lb', w = toWorld(was, j[key]);
        if (near(w, moved)) {
          if ((j.kind === 'hinge' || j.kind === 'motor') && !reuse) { reuse = j; continue; } // the pin at the moved end goes along
          if (j.kind === 'hinge' || j.kind === 'motor') return false;                      // (extra pins there come off)
          j[key] = { ...newEnd };                                                          // ropes etc. ride along
        } else j[key] = toLocal(r, w);                                                     // everything else stays where it is
      }
      return true;
    });
    for (const t of s.thrusters || []) if (t.body === id) t.local = toLocal(r, toWorld(was, t.local));
    const onto = target.body && target.body.getUserData()?.id !== id ? target.body : null;
    if (onto && reuse) { // same pin (keeps its motor, 💥 and wires), now holding the new spot
      reuse.a = onto.getUserData().id; reuse.la = localOf(onto, q); reuse.b = id; reuse.lb = { ...newEnd };
    } else if (onto) s.joints.push(joint('hinge', onto.getUserData().id, localOf(onto, q), id, { ...newEnd }));
    else if (reuse) { s.joints = s.joints.filter((j) => j !== reuse); pruneWires(s); }
  });
  sound.click();
  flash(target.body ? '🦴 Rod end moved and pinned' : '🦴 Rod end moved – that end is free now');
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
