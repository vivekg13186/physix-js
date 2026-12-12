// The Properties panel: exact physical properties of the selected thing(s) – mass, density, friction, bounciness,
// gravity scale and the speed it starts with. Values not set here come from the thing's material.
//
// Physix is flat (2D). Density is shown in kg/m³ (water = 1000, so lighter things float); mass in kg is
// density × the shape's area, as if every shape were a slab 1.2 mm thick. Typing a mass sets the density.
import { $, state, physics, commit, findBody, findJoint, findRocket, flash, onUpdateUI, transformPieces, keyLabel, normKey, CONTROL_KEY } from './app.js';
import { MATERIALS, gearRadius, gearTeethFor } from './scene.js';
import { gearAxlesFollow } from './input.js';
import { SENSOR_KINDS, propsOf, MOTOR_TORQUE, SPRING, BREAK_FORCE, WATER_DENSITY } from './physics.js';
import { signedArea } from './geometry.js';

// shown density in kg/m³: scaled so Physix water reads 1000, as real water does (lighter floats, heavier sinks)
const KG_M3 = 1000 / WATER_DENSITY;
const OWN = ['density', 'friction', 'restitution', 'gravityScale', 'vx', 'vy'];

// What the panel edits: everything picked with Select, or the one selected thing.
function targets() {
  if (state.mode !== 'edit') return [];
  const ids = state.tool === 'select' && state.multi.size ? [...state.multi] : state.selectedId ? [state.selectedId] : [];
  return ids.map(findBody).filter((b) => b && !b.locked && !SENSOR_KINDS.has(b.kind) && b.kind !== 'ground');
}
const solid = (b) => b.kind !== 'line'; // ramps only have friction and bounciness

// Area in m² (from the physics shapes, so a gear's teeth and a drawn shape's outline count).
function areaOf(sb) {
  const body = physics.bodies.get(sb.id);
  if (body?.isDynamic() && body.getMass() > 0) return body.getMass() / propsOf(sb).density;
  if (sb.kind === 'circle') return Math.PI * sb.r * sb.r;
  if (sb.kind === 'box') return sb.w * sb.h;
  if (sb.points) return Math.abs(signedArea(sb.points));
  return 1;
}

const fmt = (v, d = 2) => (Math.abs(v) < 1e-9 ? 0 : +v.toFixed(d)).toString();
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

function row(key, label, value, { min, max, step, unit = '', slider = false, own = false, from = '' } = {}) {
  const tag = own ? '<span class="own" title="Set for this thing">●</span>' : from ? `<span class="from">${esc(from)}</span>` : '';
  const sl = slider ? `<input type="range" data-key="${key}" min="${min}" max="${max}" step="${step}" value="${value}">` : '';
  return `<div class="prop${slider ? ' has-slider' : ''}"><label>${label} ${tag}</label>${sl}
    <span class="num"><input type="number" data-key="${key}" min="${min}" max="${max}" step="${step}" value="${value}"><em>${unit}</em></span></div>`;
}

let shownFor = '';
// ---------------------------------------------------------------- joints and rockets
const RPM = 60 / (2 * Math.PI); // motor speed is kept in radians per second, shown in turns per minute
function jointTarget() {
  if (state.mode !== 'edit' || !state.selectedJointId) return null;
  const j = findJoint(state.selectedJointId);
  if (j) return j.locked ? null : { type: 'joint', j };
  const t = findRocket(state.selectedJointId);
  return t ? { type: 'rocket', t } : null;
}
// ⌨️ the keys that work a motor or rocket while it plays
const MODES = [['hold', 'Hold – rolls free'], ['brake', 'Hold – stays put'], ['toggle', 'Tap: on / off']];
function keySection(x, isMotor) {
  const keyRow = (field, label) => `<div class="prop"><label>${label}</label><span class="keyset">`
    + `<button class="key-btn${x[field] ? ' set' : ''}" data-keyfor="${field}">${x[field] ? keyLabel(x[field]) : 'Set key'}</button>`
    + (x[field] ? `<button class="text-btn key-clear" data-keyclear="${field}" title="No key">×</button>` : '') + '</span></div>';
  const modes = isMotor ? MODES : MODES.filter(([m]) => m !== 'brake');
  const mode = x.keyMode || 'hold';
  return '<div class="sec">Keys</div>'
    + keyRow('key', isMotor ? 'Key' : 'Key')
    + keyRow('keyBack', isMotor ? 'Back key' : 'Back key')
    + ((x.key || x.keyBack) && isMotor ? row('lean', 'Tip when driving', fmt(x.lean ?? 0, 0), { min: 0, max: 500, step: 1, unit: 'N·m', own: x.lean > 0 }) : '')
    + ((x.key || x.keyBack) ? `<div class="prop"><label>How</label><select data-key="keyMode">${modes.map(([m, l]) => `<option value="${m}"${m === mode ? ' selected' : ''}>${l}</option>`).join('')}</select></div>` : '')
    + `<p class="panel-help">Press Play, then hold the key to make it ${isMotor ? 'turn (the back key turns it the other way)' : 'push (the back key pushes the other way)'}.
      ${isMotor ? '<b>Tip when driving</b> also tips the shape it is on (nose up with the key, down with the back key), to balance a car in the air. ' : ''}${isMotor ? '<b>Rolls free</b>: when you let go it turns freely, like a car coasting. <b>Stays put</b>: when you let go it holds still, good for arms and cranes. ' : ''}<b>On / off</b>: each press switches it.
      On a tablet, buttons for the keys show up at the bottom. Arrow keys, letters and numbers work.</p>`;
}
// waiting for the next key press to set one
let catching = null;
function catchKey(field, btn, apply) {
  stopCatching();
  btn.textContent = 'Press a key…';
  btn.classList.add('catching');
  const onKey = (e) => {
    e.preventDefault(); e.stopImmediatePropagation();
    const k = normKey(e.key);
    if (k === 'Escape') { stopCatching(); renderProps(true); return; }
    if (k === 'Backspace' || k === 'Delete') { stopCatching(); apply(field, null); return; }
    if (!CONTROL_KEY.test(k)) { flash('⌨️ Use an arrow key, a letter or a number (Space starts and pauses)'); return; }
    stopCatching(); apply(field, k);
  };
  const onDown = (e) => { if (e.target !== btn) { stopCatching(); renderProps(true); } };
  window.addEventListener('keydown', onKey, true);
  window.addEventListener('pointerdown', onDown, true);
  catching = () => { window.removeEventListener('keydown', onKey, true); window.removeEventListener('pointerdown', onDown, true); };
}
function stopCatching() { catching?.(); catching = null; }
function setKey(x, field, k) {
  if (k) x[field] = k; else delete x[field];
  if (!x.key && !x.keyBack) delete x.keyMode;
}

const distOf = (j) => {
  const a = physics.anchorPoint(j.a, j.la), b = physics.anchorPoint(j.b, j.lb);
  return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 1;
};

function renderJoint(box, tgt, force) {
  const key = JSON.stringify(tgt.j || tgt.t);
  if (!force && key === shownFor) return;
  shownFor = key;
  let html = '';
  if (tgt.type === 'rocket') {
    const t = tgt.t;
    html = `<div class="props-head"><b>Rocket</b></div><div class="sec">Push</div>`
      + row('power', 'Power', fmt(t.power ?? 1), { min: 0, max: 5, step: 0.1, slider: true, own: t.power != null && t.power !== 1 })
      + '<p class="panel-help">1 pushes with 1.5× the weight of the shape it is on – enough to lift off. 0 is off, 5 is very strong.</p>'
      + keySection(t, false);
  } else {
    const j = tgt.j, names = { hinge: 'Pin', motor: 'Motor', glue: 'Glue', spring: 'Spring', rope: 'Rope', pulley: 'Pulley' };
    html = `<div class="props-head"><b>${names[j.kind] || 'Joint'}</b></div>`;
    if (j.kind === 'spring') {
      html += '<div class="sec">Spring</div>'
        + row('stiffness', 'Stiffness', fmt(j.stiffness ?? SPRING.stiffness, 1), { min: 0.2, max: 10, step: 0.1, unit: 'Hz', slider: true, own: j.stiffness != null })
        + row('damping', 'Damping', fmt(j.damping ?? SPRING.damping), { min: 0, max: 1, step: 0.05, slider: true, own: j.damping != null })
        + row('length', 'Rest length', fmt(j.length ?? distOf(j)), { min: 0.05, max: 50, step: 0.1, unit: 'm', own: j.length != null })
        + `<p class="panel-help">Stiffness: how many times a second it bounces – higher is stiffer. Damping: 0 keeps bouncing,
          1 stops without bouncing. Rest length: how long it wants to be (now it is ${fmt(distOf(j))} m).</p>`;
    }
    if (j.kind === 'rope') {
      html += '<div class="sec">Rope</div>'
        + row('length', 'Length', fmt(j.length ?? distOf(j)), { min: 0.05, max: 50, step: 0.1, unit: 'm', own: j.length != null })
        + `<p class="panel-help">A rope can be slack but never longer than this. The ends are ${fmt(distOf(j))} m apart now.</p>`;
    }
    if (j.kind === 'motor') {
      const sp = j.speed ?? -6;
      html += '<div class="sec">Motor</div>'
        + row('rpm', 'Speed', fmt(Math.abs(sp) * RPM, 0), { min: 0, max: 480, step: 5, unit: 'rpm', slider: true, own: j.speed != null })
        + `<div class="prop"><label>Turns</label><select data-key="dir"><option value="cw"${sp < 0 ? ' selected' : ''}>clockwise ↻</option><option value="ccw"${sp >= 0 ? ' selected' : ''}>anticlockwise ↺</option></select></div>`
        + row('torque', 'Strength', fmt(j.torque ?? MOTOR_TORQUE, 0), { min: 10, max: 10000, step: 10, unit: 'N·m', own: j.torque != null })
        + '<p class="panel-help">Speed in turns per minute. Strength is how hard it can turn: a weak motor stalls on a hill.</p>'
        + keySection(j, true);
    }
    if (j.kind === 'hinge') {
      const lim = Array.isArray(j.limit);
      html += '<div class="sec">Bending</div>'
        + `<label class="check"><input type="checkbox" data-key="limited"${lim ? ' checked' : ''}> Limit how far it bends</label>`
        + (lim ? row('lo', 'Back to', fmt((j.limit[0] * 180) / Math.PI, 0), { min: -360, max: 0, step: 5, unit: '°' })
              + row('hi', 'Forward to', fmt((j.limit[1] * 180) / Math.PI, 0), { min: 0, max: 360, step: 5, unit: '°' }) : '')
        + row('stiff', 'Stiffness', fmt(j.stiff ?? 0, 1), { min: 0, max: 50, step: 0.5, unit: 'N·m', slider: true, own: j.stiff > 0 })
        + `<p class="panel-help">Limits stop it bending past an angle, measured from how it is now – like a knee or an elbow.
          Stiffness makes it hard to turn: 0 swings freely, higher holds its pose.</p>`;
    }
    if (j.kind === 'hinge' || j.kind === 'motor') {
      const springy = j.spring > 0;
      html += '<div class="sec">Suspension</div>'
        + `<label class="check"><input type="checkbox" data-key="springy"${springy ? ' checked' : ''}> Springy – the wheel can bounce up and down</label>`
        + (springy ? row('spring', 'Stiffness', fmt(j.spring, 1), { min: 0.5, max: 20, step: 0.5, unit: 'Hz', slider: true })
            + row('springDamp', 'Damping', fmt(j.springDamp ?? 0.7), { min: 0, max: 1, step: 0.05, slider: true })
            + '<p class="panel-help">Like a car\'s shock absorbers: the wheel can move up and down along the shape\'s own “up”. Stiffness: higher is harder. Damping: 0 keeps bouncing, 1 stops at once. (A springy pin ignores bend limits.)</p>' : '');
    }
    if (j.kind === 'glue' || j.kind === 'pulley') html += '<p class="panel-help">Nothing to tune here except whether it can break.</p>';
    html += `<div class="sec">Breaking</div><label class="check"><input type="checkbox" data-key="breakable"${j.breakable ? ' checked' : ''}> Breakable – snaps above ${BREAK_FORCE[j.kind] ?? 150} N</label>`;
    if (j.kind === 'spring' || j.kind === 'rope' || j.kind === 'motor') html += `<div class="props-foot"><button id="props-reset" class="text-btn">Reset to normal</button></div>`;
  }
  box.innerHTML = html;
  wireInputs(box, applyJoint);
  box.querySelector('select[data-key="dir"]')?.addEventListener('change', (e) => applyJoint('dir', e.target.value));
  box.querySelector('input[data-key="breakable"]')?.addEventListener('change', (e) => applyJoint('breakable', e.target.checked));
  box.querySelector('input[data-key="limited"]')?.addEventListener('change', (e) => applyJoint('limited', e.target.checked));
  box.querySelector('input[data-key="springy"]')?.addEventListener('change', (e) => applyJoint('springy', e.target.checked));
  box.querySelector('select[data-key="keyMode"]')?.addEventListener('change', (e) => applyJoint('keyMode', e.target.value));
  box.querySelectorAll('[data-keyfor]').forEach((b) => { b.onclick = () => catchKey(b.dataset.keyfor, b, applyJoint); });
  box.querySelectorAll('[data-keyclear]').forEach((b) => { b.onclick = () => applyJoint(b.dataset.keyclear, null); });
  const reset = $('props-reset');
  if (reset) reset.onclick = () => { commit(() => { const j = findJoint(tgt.j.id); ['stiffness', 'damping', 'length', 'torque'].forEach((k) => delete j[k]); if (j.kind === 'motor') j.speed = Math.sign(j.speed ?? -6) * 6 || -6; }); renderProps(true); };
}

function applyJoint(key, v) {
  const tgt = jointTarget();
  if (!tgt) return;
  commit((s) => {
    const x = tgt.type === 'rocket' ? s.thrusters.find((t) => t.id === tgt.t.id) : s.joints.find((jj) => jj.id === tgt.j.id);
    if (key === 'key' || key === 'keyBack') { setKey(x, key, v); return; }
    if (key === 'keyMode') { x.keyMode = v; return; }
    if (tgt.type === 'rocket') { if (key === 'power') x.power = clamp(v, 0, 5); return; }
    const j = x;
    if (key === 'stiffness') j.stiffness = clamp(v, 0.1, 30);
    if (key === 'damping') j.damping = clamp(v, 0, 1);
    if (key === 'length') j.length = clamp(v, 0.05, 100);
    if (key === 'rpm') j.speed = (Math.sign(j.speed ?? -6) || -1) * clamp(v, 0, 1000) / RPM;
    if (key === 'dir') j.speed = Math.abs(j.speed ?? -6) * (v === 'cw' ? -1 : 1);
    if (key === 'torque') j.torque = clamp(v, 1, 100000);
    if (key === 'breakable') { if (v) j.breakable = true; else delete j.breakable; }
    if (key === 'limited') { if (v) j.limit = [-Math.PI / 2, Math.PI / 2]; else delete j.limit; }
    if ((key === 'lo' || key === 'hi') && j.limit) {
      const a = (clamp(v, -360, 360) * Math.PI) / 180;
      if (key === 'lo') j.limit[0] = Math.min(a, j.limit[1]); else j.limit[1] = Math.max(a, j.limit[0]);
    }
    if (key === 'springy') { if (v) { j.spring = 4; j.springDamp = 0.6; } else { delete j.spring; delete j.springDamp; } }
    if (key === 'spring') j.spring = clamp(v, 0.5, 20);
    if (key === 'springDamp') j.springDamp = clamp(v, 0, 1);
    if (key === 'lean') { if (v > 0) j.lean = clamp(v, 0, 5000); else delete j.lean; }
    if (key === 'stiff') { if (v > 0) j.stiff = clamp(v, 0, 10000); else delete j.stiff; }
  });
  renderProps(true);
}

function wireInputs(box, fn) {
  box.querySelectorAll('input[type=range]').forEach((r) => {
    r.oninput = () => { box.querySelector(`input[type=number][data-key="${r.dataset.key}"]`).value = r.value; };
    r.onchange = () => fn(r.dataset.key, parseFloat(r.value));
  });
  box.querySelectorAll('input[type=number]').forEach((n) => {
    n.onchange = () => { const v = parseFloat(n.value); if (Number.isFinite(v)) fn(n.dataset.key, v); else renderProps(true); };
    n.onkeydown = (e) => { if (e.key === 'Enter') n.blur(); };
  });
}

export function renderProps(force = false) {
  const box = $('props'), jt = jointTarget();
  if (jt) {
    $('new-stuff').hidden = true;
    box.hidden = false;
    if (!force && box.contains(document.activeElement) && document.activeElement.tagName === 'INPUT') return;
    renderJoint(box, jt, force);
    return;
  }
  const list = targets();
  $('new-stuff').hidden = list.length > 0;
  box.hidden = !list.length;
  if (!list.length) { shownFor = ''; return; }
  // don't redraw under the finger while a value is being typed or dragged
  if (!force && box.contains(document.activeElement) && document.activeElement.tagName === 'INPUT') return;
  const sb = list[0], p = propsOf(sb), m = MATERIALS[sb.material] || MATERIALS.normal;
  const key = JSON.stringify(list.map((b) => [b.id, b.material, b.fixed, b.x, b.y, b.angle, b.r, b.w, b.h, ...OWN.map((k) => b[k])]));
  if (!force && key === shownFor) return;
  shownFor = key;
  const many = list.length > 1, all = (k) => list.every((b) => b[k] != null);
  const name = many ? `${list.length} things picked` : `${sb.rod ? 'Rod' : sb.gear ? 'Gear' : { circle: 'Ball', box: 'Box', poly: 'Shape', line: 'Ramp' }[sb.kind] || 'Thing'}`;
  let html = `<div class="props-head"><b>${esc(name)}</b>${many ? '<span class="from">changes go to all of them</span>' : ''}</div>`;
  if (solid(sb)) {
    html += `<div class="prop"><label>Material</label><select data-key="material">${Object.entries(MATERIALS).map(([id, mm]) =>
      `<option value="${id}"${id === sb.material ? ' selected' : ''}>${esc(mm.label)}</option>`).join('')}</select></div>`;
    const mass = sb.fixed ? null : p.density * areaOf(sb);
    // where it is and how big
    html += `<div class="sec">Position and size</div>`;
    html += row('x', many ? 'X (moves all)' : 'X', fmt(sb.x), { min: -1000, max: 1000, step: 0.1, unit: 'm' });
    html += row('y', many ? 'Y (moves all)' : 'Y', fmt(sb.y), { min: -1000, max: 1000, step: 0.1, unit: 'm' });
    if (!many) html += row('angle', 'Angle', fmt(((sb.angle || 0) * 180) / Math.PI, 1), { min: -3600, max: 3600, step: 5, unit: '°' });
    if (sb.kind === 'circle') html += sb.gear ? row('teeth', 'Teeth', String(sb.gear), { min: 6, max: 80, step: 1, unit: '' }) + `<div class="note">Radius ${fmt(sb.r)} m – a gear's size follows its teeth.</div>`
      : row('r', 'Radius', fmt(sb.r), { min: 0.05, max: 20, step: 0.05, unit: 'm' });
    if (sb.kind === 'box' && !sb.rod) html += row('w', 'Width', fmt(sb.w), { min: 0.05, max: 80, step: 0.1, unit: 'm' }) + row('h', 'Height', fmt(sb.h), { min: 0.05, max: 80, step: 0.1, unit: 'm' });
    if (sb.rod) html += `<div class="note">Rod length ${fmt(sb.w - sb.h)} m pin to pin – drag its blue end dots to change it.</div>`;
    html += `<div class="sec">Weight</div>`;
    html += row('mass', 'Mass', mass == null ? '' : fmt(mass, 3), { min: 0.001, max: 100000, step: 0.1, unit: 'kg', own: all('density') });
    html += row('density', 'Density', fmt(p.density * KG_M3, 0), { min: 10, max: 20000, step: 10, unit: 'kg/m³', own: all('density'), from: sb.density == null ? m.label : '' });
    if (sb.fixed) html += '<div class="note">It is stuck in place, so its mass doesn’t matter until it is unstuck.</div>';
  }
  html += `<div class="sec">Surface</div>`;
  html += row('friction', 'Friction', fmt(p.friction), { min: 0, max: 1.5, step: 0.05, slider: true, own: all('friction'), from: sb.friction == null ? m.label : '' });
  html += row('restitution', 'Bounciness <small>(restitution)</small>', fmt(p.restitution), { min: 0, max: 1, step: 0.05, slider: true, own: all('restitution'), from: sb.restitution == null ? m.label : '' });
  if (solid(sb)) {
    html += `<div class="sec">Motion</div>`;
    html += row('gravityScale', 'Gravity scale', fmt(sb.gravityScale ?? 1), { min: -2, max: 3, step: 0.1, slider: true, own: all('gravityScale') });
    html += row('vx', 'Start speed →', fmt(sb.vx || 0), { min: -50, max: 50, step: 0.5, unit: 'm/s', own: all('vx') });
    html += row('vy', 'Start speed ↑', fmt(sb.vy || 0), { min: -50, max: 50, step: 0.5, unit: 'm/s', own: all('vy') });
    html += `<label class="check"><input type="checkbox" data-key="fixed"${sb.fixed ? ' checked' : ''}> Stuck in place</label>`;
  }
  html += `<div class="props-foot"><button id="props-reset" class="text-btn">Reset to ${esc(many ? 'materials' : m.label)}</button></div>`;
  html += `<p class="panel-help">Friction: 0 slides like ice, 1 grips. Bounciness: 0 lands with a thud, 1 bounces back as high.
    Gravity scale: 1 is normal, 0 floats, below 0 falls up. Start speed: how fast it is already moving when you press Play.</p>`;
  box.innerHTML = html;
  wireInputs(box, apply);
  box.querySelector('select[data-key="material"]')?.addEventListener('change', (e) => apply('material', e.target.value));
  box.querySelector('input[data-key="fixed"]')?.addEventListener('change', (e) => apply('fixed', e.target.checked));
  $('props-reset').onclick = () => {
    commit(() => list.forEach((b) => OWN.forEach((k) => { delete findBody(b.id)[k]; })));
    flash('Back to what the material says');
    renderProps(true);
  };
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

function apply(key, v) {
  const list = targets();
  if (!list.length) return;
  const areas = new Map(list.map((b) => [b.id, areaOf(b)]));
  if (key === 'x' || key === 'y') { // moving keeps pins to the background and gear axles with it
    const first = findBody(list[0].id), d = v - first[key];
    const ids = [...new Set(list.map((b) => b.id))];
    commit((s) => { transformPieces(s, ids, (q) => ({ x: q.x + (key === 'x' ? d : 0), y: q.y + (key === 'y' ? d : 0) })); gearAxlesFollow(s, ids); });
    renderProps(true);
    return;
  }
  commit(() => list.forEach((sb0) => {
    const b = findBody(sb0.id);
    if (key === 'material') {
      b.material = v;
      if (MATERIALS[v]?.color) b.color = MATERIALS[v].color;
      delete b.density; delete b.friction; delete b.restitution; // the new material decides those
    }
    if (key === 'mass' && solid(b)) b.density = clamp(v / areas.get(b.id), 0.01, 20);
    if (key === 'density' && solid(b)) b.density = clamp(v / KG_M3, 0.01, 20);
    if (key === 'friction') b.friction = clamp(v, 0, 2);
    if (key === 'restitution') b.restitution = clamp(v, 0, 1);
    if (key === 'gravityScale' && solid(b)) { if (Math.abs(v - 1) < 1e-9) delete b.gravityScale; else b.gravityScale = clamp(v, -5, 5); }
    if ((key === 'vx' || key === 'vy') && solid(b)) { if (!v) delete b[key]; else b[key] = clamp(v, -100, 100); }
    if (key === 'fixed') b.fixed = v;
    if (key === 'angle') b.angle = (v * Math.PI) / 180;
    if (key === 'r' && b.kind === 'circle' && !b.gear) b.r = clamp(v, 0.05, 20);
    if (key === 'teeth' && b.gear) { b.gear = Math.round(clamp(v, 6, 80)); b.r = gearRadius(b.gear); }
    if ((key === 'w' || key === 'h') && b.kind === 'box' && !b.rod) b[key] = clamp(v, 0.05, 80);
  }));
  renderProps(true);
}

export function setupProps() {
  onUpdateUI(() => { if (state.panel === 'stuff' && state.screen === 'editor') renderProps(); });
}
