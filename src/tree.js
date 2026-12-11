// 🌳 Inspector: a tree of everything in the world (machines → shapes → constraints), details of the
// picked item (editable while building, live numbers while playing) and automatic constraint checks.
import { $, state, physics, cam, commit, findBody, findJoint, findRocket, findWire, updateUI, onUpdateUI, flash } from './app.js';
import { MATERIALS } from './scene.js';
import { SENSOR_KINDS, BREAK_FORCE, rocketForce } from './physics.js';

const KIND = {
  circle: ['⚽', 'Ball'], box: ['📦', 'Box'], poly: ['🖍️', 'Shape'], line: ['🛝', 'Ramp'], ground: ['🟩', 'Ground'],
  water: ['💧', 'Water'], wind: ['🌬️', 'Wind'], goal: ['🎯', 'Goal'], star: ['⭐', 'Star'], button: ['🔘', 'Button'],
};
const JOINT = { hinge: ['📍', 'Pin'], motor: ['⚙️', 'Motor'], glue: ['🧴', 'Glue'], spring: ['🌀', 'Spring'], rope: ['🪢', 'Rope'] };
const short = (id) => `#${String(id).slice(-3)}`;
const kindOf = (b) => (b.rod ? ['🦴', 'Rod'] : b.gear ? ['⚙️', 'Gear'] : KIND[b.kind] || ['❔', b.kind]);
const bodyName = (b) => (b ? `${kindOf(b)[0]} ${kindOf(b)[1]} ${short(b.id)}` : '🌌 background');
const jointName = (j) => `${JOINT[j.kind][0]} ${JOINT[j.kind][1]} ${short(j.id)}`;
const fmt = (v, d = 2) => (Number.isFinite(v) ? (Math.abs(v) < 1e-9 ? 0 : v).toFixed(d) : '–');
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

let tab = 'tree';
const closed = new Set(['constraints', 'rockets', 'wires', 'areas']);
let lastChecks = [];

// ---------------------------------------------------------------- open / close
export function toggleTree(force) {
  const open = force ?? $('tree').hidden;
  $('tree').hidden = !open;
  document.body.classList.toggle('tree-open', open);
  $('btn-tree').classList.toggle('on', open);
  if (open) refresh();
}
const isOpen = () => !$('tree').hidden;

export function setupTree() {
  $('btn-tree').onclick = () => toggleTree();
  $('tree-close').onclick = () => toggleTree(false);
  $('tree').querySelectorAll('[data-tab]').forEach((b) => { b.onclick = () => { tab = b.dataset.tab; refresh(); }; });
  $('tree-search').oninput = () => renderBody();
  onUpdateUI(() => { if (isOpen()) refresh(); });
  // live numbers while playing
  setInterval(() => { if (isOpen() && state.mode === 'run') { renderDetails(); if (tab === 'checks') renderBody(); } }, 250);
}

// The tree follows what is selected on the canvas.
function syncPick() {
  if (state.selectedId) state.treePick = { type: 'body', id: state.selectedId };
  else if (state.selectedJointId) {
    const id = state.selectedJointId;
    state.treePick = { type: findRocket(id) ? 'rocket' : findWire(id) ? 'wire' : 'joint', id };
  }
}

function refresh() {
  if (state.mode === 'edit') syncPick();
  $('tree').querySelectorAll('[data-tab]').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
  $('tree-search').hidden = tab !== 'tree';
  lastChecks = checks();
  const warns = lastChecks.filter((c) => c.level === 'warn').length;
  $('tree-badge').textContent = warns ? String(warns) : lastChecks.length ? 'ℹ' : '✓';
  $('tree-badge').className = warns ? 'warn' : 'ok';
  renderBody();
  renderDetails();
}

// Pick from the tree: selects on the canvas too (while building).
function pick(sel) {
  state.treePick = sel;
  if (state.mode === 'edit') {
    state.multi.clear();
    state.tool = 'hand';
    state.selectedId = sel.type === 'body' ? sel.id : null;
    state.selectedJointId = ['joint', 'rocket', 'wire'].includes(sel.type) ? sel.id : null;
    updateUI();
  } else renderDetails();
}

// ---------------------------------------------------------------- tree
function renderBody() {
  const el = $('tree-body'), scroll = el.scrollTop;
  el.innerHTML = tab === 'tree' ? treeHTML() : checksHTML();
  el.scrollTop = scroll;
  el.querySelectorAll('[data-caret]').forEach((c) => {
    c.onclick = (e) => { e.stopPropagation(); const k = c.dataset.caret; closed.has(k) ? closed.delete(k) : closed.add(k); renderBody(); };
  });
  el.querySelectorAll('[data-pick]').forEach((n) => { n.onclick = () => pick(JSON.parse(n.dataset.pick)); });
}

function row(depth, label, { key, pickSel, kids, active, note, warn } = {}) {
  const caret = kids ? `<span class="caret" data-caret="${key}">${closed.has(key) ? '▸' : '▾'}</span>` : '<span class="caret"></span>';
  const attrs = pickSel ? ` data-pick='${esc(JSON.stringify(pickSel))}'` : '';
  const flag = warn ? '<span class="flag warn" title="See Checks">⚠</span>' : '';
  return `<div class="node${active ? ' active' : ''}${pickSel ? ' pickable' : ''}" style="padding-left:${6 + depth * 14}px"${attrs}>${caret}<span class="tl">${esc(label)}</span>${note ? `<span class="note">${esc(note)}</span>` : ''}${flag}</div>`
    + (kids && !closed.has(key) ? kids() : '');
}

function isActive(type, id) {
  const p = state.treePick;
  return p && p.type === type && p.id === id;
}

function treeHTML() {
  const s = state.scene, q = $('tree-search').value.trim().toLowerCase();
  const flagged = new Set(lastChecks.filter((c) => c.level === 'warn').flatMap((c) => c.ids || []));
  const jointsOf = (id) => s.joints.filter((j) => j.a === id || j.b === id);
  const bodyRow = (b, depth) => {
    const js = jointsOf(b.id), rs = (s.thrusters || []).filter((t) => t.body === b.id);
    const kids = js.length + rs.length ? () => js.map((j) => {
      const other = findBody(j.a === b.id ? j.b : j.a);
      return row(depth + 1, `${jointName(j)} → ${bodyName(other)}`, { pickSel: { type: 'joint', id: j.id }, active: isActive('joint', j.id), warn: flagged.has(j.id), note: j.breakable ? '💥' : '' });
    }).join('') + rs.map((t) => row(depth + 1, `🚀 Rocket ${short(t.id)}`, { pickSel: { type: 'rocket', id: t.id }, active: isActive('rocket', t.id), warn: flagged.has(t.id) })).join('') : null;
    const mat = SENSOR_KINDS.has(b.kind) || b.kind === 'line' ? '' : MATERIALS[b.material]?.label;
    return row(depth, bodyName(b), {
      key: `b-${b.id}`, kids, pickSel: { type: 'body', id: b.id }, active: isActive('body', b.id), warn: flagged.has(b.id),
      note: [b.hero ? '👑' : '', b.fixed && !SENSOR_KINDS.has(b.kind) && b.kind !== 'line' ? '📌' : '', b.locked ? '🔒' : '', mat].filter(Boolean).join(' '),
    });
  };

  if (q) { // search: flat list of matches
    const hits = [
      ...s.bodies.filter((b) => bodyName(b).toLowerCase().includes(q) || (b.groupName || '').toLowerCase().includes(q) || (MATERIALS[b.material]?.label || '').toLowerCase().includes(q)).map((b) => bodyRow(b, 0)),
      ...s.joints.filter((j) => jointName(j).toLowerCase().includes(q)).map((j) => row(0, `${jointName(j)}  ${bodyName(findBody(j.a))} ↔ ${bodyName(findBody(j.b))}`, { pickSel: { type: 'joint', id: j.id }, active: isActive('joint', j.id) })),
    ];
    return hits.join('') || '<div class="empty">Nothing found</div>';
  }

  const solids = s.bodies.filter((b) => !SENSOR_KINDS.has(b.kind) && b.kind !== 'ground');
  const areas = s.bodies.filter((b) => SENSOR_KINDS.has(b.kind));
  const groups = new Map();
  for (const b of solids) if (b.group) { if (!groups.has(b.group)) groups.set(b.group, []); groups.get(b.group).push(b); }
  const loose = solids.filter((b) => !b.group);
  const counts = `${solids.length} shapes · ${s.joints.length} constraints`;

  return row(0, `🌍 World`, {
    key: 'world', note: `${counts}${s.gravity ? '' : ' · no gravity'}`, pickSel: { type: 'world' }, active: isActive('world'),
    kids: () =>
      [...groups.entries()].map(([g, bs]) => row(1, `🧩 ${bs[0].groupName || 'Machine'}`, {
        key: `g-${g}`, note: `${bs.length} pieces`, pickSel: { type: 'body', id: bs[0].id }, kids: () => bs.map((b) => bodyRow(b, 2)).join(''),
      })).join('')
      + loose.map((b) => bodyRow(b, 1)).join('')
      + (areas.length ? row(1, `🗺️ Areas`, { key: 'areas', note: String(areas.length), kids: () => areas.map((b) => bodyRow(b, 2)).join('') }) : '')
      + row(1, `🔗 Constraints`, {
        key: 'constraints', note: String(s.joints.length),
        kids: () => s.joints.map((j) => row(2, `${jointName(j)}  ${bodyName(findBody(j.a))} ↔ ${bodyName(findBody(j.b))}`, {
          pickSel: { type: 'joint', id: j.id }, active: isActive('joint', j.id), warn: flagged.has(j.id), note: [j.breakable ? '💥' : '', j.locked ? '🔒' : ''].join(''),
        })).join('') || '<div class="empty">none</div>',
      })
      + ((s.thrusters || []).length ? row(1, '🚀 Rockets', { key: 'rockets', note: String(s.thrusters.length),
        kids: () => s.thrusters.map((t) => row(2, `🚀 Rocket ${short(t.id)} on ${bodyName(findBody(t.body))}`, { pickSel: { type: 'rocket', id: t.id }, active: isActive('rocket', t.id), warn: flagged.has(t.id) })).join('') }) : '')
      + ((s.wires || []).length ? row(1, '🔌 Wires', { key: 'wires', note: String(s.wires.length),
        kids: () => s.wires.map((w) => row(2, `🔌 ${bodyName(findBody(w.from))} → ${targetName(w.to)}`, { pickSel: { type: 'wire', id: w.id }, active: isActive('wire', w.id) })).join('') }) : ''),
  });
}

const targetName = (id) => { const j = findJoint(id); return j ? jointName(j) : findRocket(id) ? `🚀 Rocket ${short(id)}` : '❔'; };

// ---------------------------------------------------------------- details
function field(label, value, { edit, type = 'number', step = 0.1, options } = {}) {
  const ro = !edit || state.mode === 'run';
  let input;
  if (options) input = `<select data-edit="${edit}"${ro ? ' disabled' : ''}>${options.map(([v, t]) => `<option value="${v}"${v === value ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select>`;
  else if (type === 'checkbox') input = `<input type="checkbox" data-edit="${edit}"${value ? ' checked' : ''}${ro ? ' disabled' : ''}>`;
  else if (edit && !ro) input = `<input type="${type}" data-edit="${edit}" value="${esc(value)}" step="${step}">`;
  else input = `<span class="val">${esc(value)}</span>`;
  return `<div class="f"><label>${esc(label)}</label>${input}</div>`;
}
const section = (title, rows) => (rows.length ? `<div class="sec">${title}</div>${rows.join('')}` : '');
const live = () => state.mode === 'run';

function renderDetails() {
  const el = $('tree-details'), p = state.treePick;
  if (document.activeElement && el.contains(document.activeElement) && document.activeElement.tagName !== 'BUTTON') return; // don't disturb typing
  let html = '';
  if (!p) html = '<div class="empty">Tap something in the tree or on the canvas</div>';
  else if (p.type === 'world') html = worldDetails();
  else if (p.type === 'body') html = bodyDetails(findBody(p.id));
  else if (p.type === 'joint') html = jointDetails(findJoint(p.id));
  else if (p.type === 'rocket') html = rocketDetails(findRocket(p.id));
  else if (p.type === 'wire') html = wireDetails(findWire(p.id));
  el.innerHTML = html || '<div class="empty">That one is gone</div>';
  el.querySelectorAll('[data-edit]').forEach((inp) => { inp.onchange = () => applyEdit(inp); });
  el.querySelectorAll('[data-goto]').forEach((b) => { b.onclick = () => pick(JSON.parse(b.dataset.goto)); });
  el.querySelectorAll('[data-show]').forEach((b) => { b.onclick = () => showOnCanvas(JSON.parse(b.dataset.show)); });
}

const goto = (type, id, text) => `<button class="link" data-goto='${esc(JSON.stringify({ type, id }))}'>${esc(text)}</button>`;
const showBtn = (pt) => `<button class="show" data-show='${esc(JSON.stringify(pt))}'>🎯 Show</button>`;

function worldDetails() {
  const s = state.scene, solids = s.bodies.filter((b) => !SENSOR_KINDS.has(b.kind) && b.kind !== 'ground');
  const mass = physics.order.reduce((m, b) => m + (b.isDynamic() ? b.getMass() : 0), 0);
  const kinds = {};
  for (const j of s.joints) kinds[j.kind] = (kinds[j.kind] || 0) + 1;
  return `<h4>🌍 World</h4>`
    + field('Gravity', !!s.gravity, { edit: 'world.gravity', type: 'checkbox' })
    + field('Shapes', `${solids.length} / 300`) + field('Constraints', `${s.joints.length} / 300`)
    + Object.entries(kinds).map(([k, n]) => field(`  ${JOINT[k][0]} ${JOINT[k][1]}s`, n)).join('')
    + field('Rockets', `${(s.thrusters || []).length} / 40`) + field('Wires', (s.wires || []).length)
    + field('Moving mass', `${fmt(mass, 1)} kg`)
    + (s.level ? field('Challenge', s.level) : '');
}

function bodyDetails(b) {
  if (!b) return '';
  const pb = physics.bodies.get(b.id), sensor = SENSOR_KINDS.has(b.kind);
  const editable = !b.locked && b.kind !== 'ground';
  const e = (k) => (editable ? `body.${k}` : null);
  const rows = [
    field('Id', b.id), b.groupName ? field('Machine', b.groupName) : '',
    field('X (m)', fmt(b.x), { edit: e('x') }), field('Y (m)', fmt(b.y), { edit: e('y') }),
  ];
  if (!sensor && b.kind !== 'ground') rows.push(field('Angle (°)', fmt((b.angle || 0) * 180 / Math.PI, 1), { edit: e('angle'), step: 5 }));
  if (b.gear) rows.push(field('Teeth', b.gear), field('Radius (m)', fmt(b.r)));
  else if (b.kind === 'circle') rows.push(field('Radius (m)', fmt(b.r), { edit: b.group ? null : e('r'), step: 0.05 }));
  if (b.rod) rows.push(field('Length (pin to pin)', `${fmt(b.w - b.h)} m`));
  else if (['box', 'water', 'goal', 'wind'].includes(b.kind)) rows.push(field('Width (m)', fmt(b.w), { edit: b.group ? null : e('w') }), field('Height (m)', fmt(b.h), { edit: b.group ? null : e('h') }));
  const props = [];
  if (!sensor && !['line', 'ground'].includes(b.kind)) {
    props.push(field('Stuff', b.material, { edit: e('material'), options: Object.entries(MATERIALS).map(([k, m]) => [k, `${m.icon} ${m.label}`]) }));
    props.push(field('Stuck', !!b.fixed, { edit: e('fixed'), type: 'checkbox' }), field('Hero', !!b.hero, { edit: e('hero'), type: 'checkbox' }), field('✏️ Pen', !!b.pen, { edit: e('pen'), type: 'checkbox' }));
    if (pb) props.push(field('Mass', b.fixed ? 'stuck (∞)' : `${fmt(pb.getMass())} kg`));
  }
  if (b.kind === 'wind') props.push(field('Blows', b.dir, { edit: e('dir'), options: [['left', '⬅ left'], ['right', '➡ right'], ['up', '⬆ up'], ['down', '⬇ down']] }));
  if (b.kind === 'button') props.push(field('When pressed', b.action ?? 'start', { edit: e('action'), options: [['start', '▶ starts'], ['stop', '⏸ stops'], ['flip', '🔄 flips']] }));
  if (b.locked) props.push('<div class="hint">🔒 Part of the challenge – can’t be changed</div>');
  const s = state.scene;
  const links = [
    ...s.joints.filter((j) => j.a === b.id || j.b === b.id).map((j) => goto('joint', j.id, `${jointName(j)} → ${bodyName(findBody(j.a === b.id ? j.b : j.a))}`)),
    ...(s.thrusters || []).filter((t) => t.body === b.id).map((t) => goto('rocket', t.id, `🚀 Rocket ${short(t.id)}`)),
    ...(s.wires || []).filter((w) => w.from === b.id).map((w) => goto('wire', w.id, `🔌 → ${targetName(w.to)}`)),
  ];
  const liveRows = [];
  if (live()) {
    if (!pb) liveRows.push('<div class="hint warn">Gone: it fell off the world or broke</div>');
    else if (pb.isDynamic()) {
      const v = pb.getLinearVelocity(), p = pb.getPosition();
      liveRows.push(field('Position', `${fmt(p.x)}, ${fmt(p.y)}`), field('Speed', `${fmt(Math.hypot(v.x, v.y))} m/s`),
        field('Velocity', `${fmt(v.x)}, ${fmt(v.y)}`), field('Spin', `${fmt(pb.getAngularVelocity() * 60 / (2 * Math.PI), 0)} rpm`),
        field('Awake', pb.isAwake() ? 'yes' : 'sleeping'));
    }
    if (b.kind === 'button') liveRows.push(field('Pressed', physics.isPressed(b.id) ? 'yes' : 'no'));
  }
  return `<h4>${esc(bodyName(b))} ${showBtn({ x: b.x, y: b.y })}</h4>${rows.join('')}${section('Properties', props)}${section('Connected', links.map((l) => `<div class="f">${l}</div>`))}${section('● Live', liveRows)}`;
}

function anchorOf(id, local) { return physics.anchorPoint(id, local) || local; }

function jointDetails(j) {
  if (!j) return '';
  const pA = anchorOf(j.a, j.la), pB = anchorOf(j.b, j.lb);
  const rows = [
    field('Id', j.id),
    `<div class="f"><label>End A</label>${j.a ? goto('body', j.a, bodyName(findBody(j.a))) : '<span class="val">🌌 background</span>'}</div>`,
    `<div class="f"><label>End B</label>${j.b ? goto('body', j.b, bodyName(findBody(j.b))) : '<span class="val">🌌 background</span>'}</div>`,
    field(j.kind === 'spring' || j.kind === 'rope' ? 'Anchor A' : 'Anchor', `${fmt(pA.x)}, ${fmt(pA.y)}`),
  ];
  if (j.kind === 'spring' || j.kind === 'rope') rows.push(field('Anchor B', `${fmt(pB.x)}, ${fmt(pB.y)}`), field(j.kind === 'rope' ? 'Max length' : 'Rest length', `${fmt(Math.hypot(pA.x - pB.x, pA.y - pB.y))} m`));
  const edit = !j.locked;
  const props = [];
  if (j.kind === 'motor') props.push(field('Speed (rad/s)', fmt(j.speed ?? -6, 1), { edit: edit ? 'joint.speed' : null, step: 1 }), field('Direction', (j.speed ?? -6) < 0 ? '↻ clockwise' : '↺ anticlockwise'));
  props.push(field('Breakable', !!j.breakable, { edit: edit ? 'joint.breakable' : null, type: 'checkbox' }));
  if (j.breakable) props.push(field('Snaps above', `${BREAK_FORCE[j.kind]} N`));
  if (j.locked) props.push('<div class="hint">🔒 Part of the challenge</div>');
  const wires = (state.scene.wires || []).filter((w) => w.to === j.id).map((w) => goto('wire', w.id, `🔌 from ${bodyName(findBody(w.from))}`));
  const liveRows = [];
  if (live()) {
    const pj = physics.jointsById.get(j.id);
    if (physics.broken?.has(j.id)) liveRows.push('<div class="hint warn">💥 Broke during this run</div>');
    else if (!pj || !physics.bodies.has(j.a ?? '') && j.a || !physics.bodies.has(j.b ?? '') && j.b) liveRows.push('<div class="hint warn">Gone: one of its shapes is gone</div>');
    else {
      const f = pj.getReactionForce(60), force = Math.hypot(f.x, f.y);
      liveRows.push(field('Pull / push', `${fmt(force, 1)} N`));
      if (j.breakable) liveRows.push(`<div class="meter"><div style="width:${Math.min(100, (force / BREAK_FORCE[j.kind]) * 100).toFixed(0)}%"></div></div>`);
      if (j.kind === 'hinge' || j.kind === 'motor') liveRows.push(field('Turned', `${fmt(pj.getJointAngle() * 180 / Math.PI, 0)}°`), field('Turning', `${fmt(pj.getJointSpeed() * 60 / (2 * Math.PI), 0)} rpm`));
      if (j.kind === 'motor') liveRows.push(field('Motor', pj.isMotorEnabled() ? 'on' : 'off (waiting for button)'));
      if (j.kind === 'spring' || j.kind === 'rope') { const a = pj.getAnchorA(), b = pj.getAnchorB(); liveRows.push(field('Length now', `${fmt(Math.hypot(a.x - b.x, a.y - b.y))} m`)); }
    }
  }
  return `<h4>${esc(jointName(j))} ${showBtn(pA)}</h4>${rows.join('')}${section('Properties', props)}${section('Wired from', wires.map((l) => `<div class="f">${l}</div>`))}${section('● Live', liveRows)}`;
}

function rocketDetails(t) {
  if (!t) return '';
  const pose = physics.rocketPose(t), b = findBody(t.body);
  const dir = pose ? Math.atan2(pose.d.y, pose.d.x) * 180 / Math.PI : 0;
  const rows = [field('Id', t.id), `<div class="f"><label>On</label>${goto('body', t.body, bodyName(b))}</div>`,
    field('Pushes towards', `${fmt(dir, 0)}°`), field('Push', pose ? `${fmt(rocketForce(pose.body.getMass()), 1)} N` : '–')];
  if (b?.fixed) rows.push('<div class="hint warn">⚠ It is on a stuck shape, so it can’t move it</div>');
  const liveRows = live() ? [field('Firing', physics.isOn(t.id) ? (physics.flipped.has(t.id) ? 'yes (flipped)' : 'yes') : 'no (waiting for button)')] : [];
  return `<h4>🚀 Rocket ${short(t.id)} ${pose ? showBtn(pose.p) : ''}</h4>${rows.join('')}${section('● Live', liveRows)}`;
}

function wireDetails(w) {
  if (!w) return '';
  const btn = findBody(w.from);
  const target = findJoint(w.to) ? goto('joint', w.to, targetName(w.to)) : goto('rocket', w.to, targetName(w.to));
  const rows = [field('Id', w.id), `<div class="f"><label>From</label>${goto('body', w.from, bodyName(btn))}</div>`,
    `<div class="f"><label>To</label>${target}</div>`, field('When pressed', { start: '▶ starts it', stop: '⏸ stops it', flip: '🔄 flips it' }[btn?.action ?? 'start'])];
  const liveRows = live() ? [field('Button pressed', physics.isPressed(w.from) ? 'yes' : 'no'), field('Target running', physics.isOn(w.to) ? 'yes' : 'no')] : [];
  return `<h4>🔌 Wire ${short(w.id)}</h4>${rows.join('')}${section('● Live', liveRows)}`;
}

function applyEdit(inp) {
  inp.blur(); // so keys like Space and Ctrl+Z go back to the app
  const [what, key] = inp.dataset.edit.split('.');
  let v = inp.type === 'checkbox' ? inp.checked : inp.tagName === 'SELECT' ? inp.value : parseFloat(inp.value);
  if (typeof v === 'number' && !Number.isFinite(v)) { flash('😕 That is not a number'); renderDetails(); return; }
  const p = state.treePick;
  commit((s) => {
    if (what === 'world') s[key] = v;
    if (what === 'body') {
      const b = s.bodies.find((x) => x.id === p.id);
      if (key === 'angle') v = (v * Math.PI) / 180;
      if (['r', 'w', 'h'].includes(key)) v = Math.max(0.05, Math.min(key === 'r' ? 20 : 80, v));
      if (key === 'material' && MATERIALS[v]?.color) b.color = MATERIALS[v].color;
      if (key === 'pen') { if (v) b.pen = state.tapPoint?.id === b.id ? { ...state.tapPoint.local } : { x: 0, y: 0 }; else delete b.pen; }
      else if (key === 'hero' && !v) delete b.hero; else b[key] = v;
    }
    if (what === 'joint') { const j = s.joints.find((x) => x.id === p.id); j[key] = key === 'speed' ? Math.max(-50, Math.min(50, v)) : v; }
  });
  if (what === 'world') physics.setGravity(state.scene.gravity);
}

function showOnCanvas(pt) {
  state.returning = false;
  cam.x = pt.x; cam.y = pt.y;
}

// ---------------------------------------------------------------- checks
function insideShape(id, p) {
  const body = physics.bodies.get(id);
  if (!body) return false;
  // a little slack: a pin right on the edge (like between bridge planks) is fine
  const probes = [p, ...Array.from({ length: 8 }, (_, i) => ({ x: p.x + Math.cos(i * Math.PI / 4) * 0.12, y: p.y + Math.sin(i * Math.PI / 4) * 0.12 }))];
  return probes.some((q) => physics.bodiesAt(q, 0.12).includes(body));
}

export function checks() {
  const s = state.scene, out = [];
  const add = (level, text, sel, ids) => out.push({ level, text, sel, ids: ids || [sel?.id] });
  const B = (id) => findBody(id);
  const cantMove = (id) => { const b = B(id); return !id || !b || b.fixed || SENSOR_KINDS.has(b.kind) || ['ground', 'line'].includes(b.kind); };
  const seen = new Map();
  for (const j of s.joints) {
    const sel = { type: 'joint', id: j.id }, name = jointName(j);
    if (cantMove(j.a) && cantMove(j.b)) add('warn', `${name} joins two things that can’t move, so it does nothing`, sel);
    if (['hinge', 'motor', 'glue'].includes(j.kind)) {
      const p = anchorOf(j.a, j.la);
      const ends = [j.a, j.b].filter(Boolean);
      if (ends.length && !ends.some((id) => insideShape(id, p))) add('warn', `${name} is in empty air, not on ${ends.map((id) => bodyName(B(id))).join(' or ')}`, sel);
    }
    if (j.kind === 'spring' || j.kind === 'rope') {
      const a = anchorOf(j.a, j.la), b = anchorOf(j.b, j.lb);
      if (Math.hypot(a.x - b.x, a.y - b.y) < 0.1) add('warn', `${name} is too short to do anything`, sel);
    }
    const key = `${j.kind}|${[j.a ?? '-', j.b ?? '-'].sort().join('|')}`;
    if (seen.has(key)) add('info', `${name} and ${jointName(seen.get(key))} do the same job between the same shapes`, sel, [j.id, seen.get(key).id]);
    else seen.set(key, j);
  }
  for (const b of s.bodies) {
    if (b.gear && !s.joints.some((j) => (j.kind === 'hinge' || j.kind === 'motor') && (j.a === b.id || j.b === b.id)))
      add('info', `${bodyName(b)} has no pin, so it can't turn other gears – pin it at its middle`, { type: 'body', id: b.id });
  }
  for (const t of s.thrusters || []) if (B(t.body)?.fixed) add('warn', `🚀 Rocket ${short(t.id)} is on a stuck shape, so it can’t move it`, { type: 'rocket', id: t.id });
  if (state.mode === 'edit') overlapChecks(add);
  for (const b of s.bodies) {
    if (b.kind === 'ground') continue;
    if (b.y < -10 || Math.abs(b.x) > 190) add('info', `${bodyName(b)} is very far away${b.y < 0 ? ' (under the ground)' : ''}`, { type: 'body', id: b.id });
  }
  const hasGoal = s.bodies.some((b) => b.kind === 'goal'), hero = s.bodies.find((b) => b.hero);
  if (hero && !hasGoal) add('info', `There’s a 👑 hero (${bodyName(hero)}) but no 🎯 goal`, { type: 'body', id: hero.id });
  const breakable = s.joints.filter((j) => j.breakable);
  if (breakable.length) add('info', `${breakable.length} connection${breakable.length > 1 ? 's are' : ' is'} 💥 breakable`, { type: 'joint', id: breakable[0].id }, breakable.map((j) => j.id));
  if (state.mode === 'run') {
    for (const id of physics.broken || []) { const j = findJoint(id); if (j) add('warn', `💥 ${jointName(j)} broke`, { type: 'joint', id }); }
    for (const b of s.bodies) if (!physics.bodies.has(b.id) && b.kind !== 'ground') add('info', `${bodyName(b)} is gone (fell off the world or shattered)`, { type: 'body', id: b.id });
  }
  return out.sort((a, b) => (a.level === b.level ? 0 : a.level === 'warn' ? -1 : 1));
}

// Shapes that overlap at the start get pushed apart hard when Play starts.
function overlapChecks(add) {
  const linked = new Set();
  for (const j of state.scene.joints) if (j.a && j.b) linked.add([j.a, j.b].sort().join('|'));
  const bodies = physics.order.filter((b) => { const sb = b.getUserData(); return sb && !SENSOR_KINDS.has(sb.kind); });
  const box = (b) => {
    const r = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
    for (let f = b.getFixtureList(); f; f = f.getNext()) {
      for (let c = 0; c < f.getShape().getChildCount(); c++) {
        const a = f.getAABB(c);
        r.x0 = Math.min(r.x0, a.lowerBound.x); r.y0 = Math.min(r.y0, a.lowerBound.y); r.x1 = Math.max(r.x1, a.upperBound.x); r.y1 = Math.max(r.y1, a.upperBound.y);
      }
    }
    return r;
  };
  const boxes = bodies.map(box);
  let found = 0;
  for (let i = 0; i < bodies.length && found < 20; i++) {
    for (let k = i + 1; k < bodies.length && found < 20; k++) {
      const A = bodies[i], Bd = bodies[k], a = A.getUserData(), b = Bd.getUserData();
      if (!A.isDynamic() && !Bd.isDynamic()) continue;
      const ba = boxes[i], bb = boxes[k];
      if (ba.x1 < bb.x0 || bb.x1 < ba.x0 || ba.y1 < bb.y0 || bb.y1 < ba.y0) continue;
      const key = [a.id, b.id].sort().join('|');
      if (linked.has(key) || physics.passThrough?.has(key) || (a.noCollide && a.noCollide === b.noCollide)) continue;
      if (shapesOverlap(A, Bd)) {
        found++;
        add('warn', `${bodyName(a)} and ${bodyName(b)} overlap – they’ll jump apart when you press Play`, { type: 'body', id: a.id }, [a.id, b.id]);
      }
    }
  }
}

// Really overlapping, not just touching: points pulled a bit inside one shape lie inside the other.
function samples(f) {
  const sh = f.getShape(), b = f.getBody(), t = sh.getType(), pts = [];
  if (t === 'circle') {
    const c = sh.getCenter(), r = sh.getRadius() * 0.75;
    pts.push(c);
    for (let i = 0; i < 8; i++) pts.push({ x: c.x + Math.cos(i * Math.PI / 4) * r, y: c.y + Math.sin(i * Math.PI / 4) * r });
  } else if (t === 'polygon') {
    const vs = sh.m_vertices, n = sh.m_count;
    const c = vs.slice(0, n).reduce((a, v) => ({ x: a.x + v.x / n, y: a.y + v.y / n }), { x: 0, y: 0 });
    pts.push(c);
    for (let i = 0; i < n; i++) {
      const v = vs[i], w = vs[(i + 1) % n];
      pts.push({ x: c.x + (v.x - c.x) * 0.8, y: c.y + (v.y - c.y) * 0.8 });
      pts.push({ x: c.x + ((v.x + w.x) / 2 - c.x) * 0.8, y: c.y + ((v.y + w.y) / 2 - c.y) * 0.8 });
    }
  }
  return pts.map((p) => b.getWorldPoint(p));
}
function pointIn(body, p) {
  for (let f = body.getFixtureList(); f; f = f.getNext()) if (f.getShape().getType() !== 'chain' && f.testPoint(p)) return true;
  return false;
}
function shapesOverlap(A, B) {
  const hit = (X, Y) => { for (let f = X.getFixtureList(); f; f = f.getNext()) for (const p of samples(f)) if (pointIn(Y, p)) return true; return false; };
  return hit(A, B) || hit(B, A);
}

function checksHTML() {
  if (!lastChecks.length) return '<div class="empty ok">✓ No problems found</div>';
  return lastChecks.map((c, i) => `<div class="check ${c.level}" data-pick='${esc(JSON.stringify(c.sel))}' data-i="${i}">${c.level === 'warn' ? '⚠️' : 'ℹ️'} ${esc(c.text)}</div>`).join('');
}
