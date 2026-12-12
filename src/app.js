// Shared state and the core actions every other file uses: undo/redo, play/stop, the hint bubble, limits.
import * as sound from './sound.js';
import { Physics } from './physics.js';
import { Camera } from './render.js';
import { clone, emptyScene } from './scene.js';
import { createProject, nextProjectName, rememberLast, saveProjectScene } from './projects.js';
import { findPart } from './parts.js';

// ---------------------------------------------------------------- state
// Where you are: the start page or the editor. `nav` is filled in by home.js (keeps this file free of UI imports).
export const nav = { home: () => {}, editor: () => {} };
export const STEP = 1 / 60;
export const MAX_STEPS_PER_FRAME = 4;  // if a frame was slow, don't try to catch up forever (that makes it slower)
// Limits keep the app fast on tablets: beyond these, kids get a friendly message instead of a frozen screen.
export const LIMITS = { bodies: 300, joints: 300, thrusters: 40 };
export const LIMIT_MSG = {
  bodies: '🧱 Wow, that is a lot of things! Erase some to make more',
  joints: '🔗 That is a lot of connections! Erase some to add more',
  thrusters: '🚀 That is a lot of rockets! Erase some to add more',
};
export function roomFor(kind) {
  const n = kind === 'bodies' ? state.scene.bodies.length - 1 : (state.scene[kind] || []).length;
  if (n < LIMITS[kind]) return true;
  flash(LIMIT_MSG[kind]);
  return false;
}

// Tools are shown in groups on the left bar (a group with one tool is a plain button).
export const GROUPS = [
  { id: 'move', label: 'Move', tools: ['hand'] },
  { id: 'select', label: 'Select', tools: ['select'] },
  { id: 'shapes', label: 'Shapes', tools: ['circle', 'box', 'peg', 'triangle', 'draw'] },
  { id: 'structures', label: 'Structures', tools: ['wall', 'platform', 'pen'] },
  { id: 'mechanical', label: 'Mechanical', tools: ['gear', 'pulley', 'lever', 'spring', 'hinge', 'rope', 'rod', 'glue', 'marker'] },
  { id: 'vehicles', label: 'Vehicles', tools: ['car', 'bike', 'ragdoll', 'wheel', 'motor', 'rocket'] },
  { id: 'forces', label: 'Forces', tools: ['magnet', 'wind', 'water'], actions: ['gravity'] },
  { id: 'materials', label: 'Materials', tools: [], materials: true },
  { id: 'game', label: 'Game', tools: ['goal', 'star', 'button', 'wire'] },
  { id: 'parts', label: 'Parts', tools: ['parts'] },
  { id: 'erase', label: 'Erase', tools: ['eraser'] },
];

export const TOOLS = [
  { id: 'hand',   icon: '✋', label: 'Move', ic: 'hand', desc: 'Move things, tap to change them',   key: 'm', alt: '1', hint: 'Drag shapes to move them · tap one to change or resize it', runHint: 'Grab things and throw them!' },
  { id: 'select', icon: '⬚', label: 'Select', ic: 'select', desc: 'Pick several things at once', key: 's', alt: 'q', hint: 'Drag a box around things to pick them all · tap to add or remove one' },
  { id: 'parts',  icon: '🧩', label: 'Parts', ic: 'puzzle', desc: 'Ready-made machines: car, gears, walker…',  key: 'p', hint: 'Pick a ready-made machine to drop in' },
  { id: 'circle', icon: '⚽', label: 'Ball', ic: 'circle', desc: 'Tap for a ball, drag for a bigger one',   key: '2', hint: 'Tap for a ball, or drag to make it bigger' },
  { id: 'box',    icon: '📦', label: 'Box', ic: 'square', desc: 'Tap for a box, drag to draw one',    key: 'b', alt: '3', hint: 'Tap for a box, or drag to draw one' },
  { id: 'peg',    icon: '⚪', label: 'Circle', ic: 'disc', desc: 'A round peg that stays put', key: '', hint: 'Tap for a circle that stays in place (great as pegs and bumpers), drag for a bigger one' },
  { id: 'triangle', icon: '🔺', label: 'Triangle', ic: 'triangle', desc: 'Tap for a triangle, drag for a bigger one', key: 'a', hint: 'Tap for a triangle, or drag to make it bigger' },
  { id: 'wall',   icon: '🧱', label: 'Wall', ic: 'wall', desc: 'A tall wall that stays put', key: '', hint: 'Tap for a wall, or drag to draw one (it stays put)' },
  { id: 'platform', icon: '▭', label: 'Platform', ic: 'platform', desc: 'A flat shelf that stays put', key: 'f', hint: 'Tap for a platform, or drag to draw one (it stays put)' },
  { id: 'gear',   icon: '⚙️', label: 'Gear', ic: 'cog', desc: 'Turns on a pin; gears that touch turn each other', key: 'c', hint: 'Tap for a gear (drag for a bigger one) – put it right next to another gear and they mesh' },
  { id: 'pulley', icon: '🛞', label: 'Pulley', ic: 'pulley', desc: 'A rope over a wheel: one side up, one side down', key: 'o', hint: 'Tap the first thing, then where the wheel hangs, then the second thing' },
  { id: 'lever',  icon: '⚖️', label: 'Lever', ic: 'lever', desc: 'A plank that tips on a pivot', key: 'j', hint: 'Drag to draw the plank – it tips on a pivot under its middle' },
  { id: 'car',    icon: '🚗', label: 'Car', ic: 'car', desc: 'A jeep you drive with the arrow keys', key: '', hint: 'Tap where the car should go – then press Play and hold → to drive (← → also tip it in the air)' },
  { id: 'bike',   icon: '🏍️', label: 'Bike', ic: 'bike', desc: 'A dirt bike you ride with the arrow keys', key: '', hint: 'Tap where the bike should go – then press Play and hold → to ride (← → lean it)' },
  { id: 'ragdoll', icon: '🧍', label: 'Ragdoll', ic: 'ragdoll', desc: 'A floppy person to drop, throw and crash', key: 'u', hint: 'Tap where the ragdoll should stand – then press Play and fling it with ✋' },
  { id: 'wheel',  icon: '🛞', label: 'Wheel', ic: 'wheel', desc: 'Tap a shape to give it a wheel on an axle', key: 'h', hint: 'Tap on a shape to put a wheel there (drag for a bigger wheel) – add a Motor to make it drive' },
  { id: 'magnet', icon: '🧲', label: 'Magnet', ic: 'magnet', desc: 'A magnet block: pulls metal', key: 'z', hint: 'Tap for a magnet (drag to size it) – it pulls metal and other magnets' },
  { id: 'draw',   icon: '🖍️', label: 'Draw', ic: 'brush', desc: 'Any shape you draw falls and rolls',   key: 'd', alt: '4', hint: 'Draw any shape with your finger – it will fall and roll!' },
  { id: 'pen',    icon: '🛝', label: 'Ramp', ic: 'ramp', desc: 'A fixed line: ramps, slides, bowls',   key: '5', hint: 'Draw a ramp, a slide or a bowl (it stays put)' },
  { id: 'rod',    icon: '🦴', label: 'Rod', ic: 'rod', desc: 'A bar with pin holes – build linkages',    key: 'l', hint: 'Drag to make a rod. Its ends pin onto whatever they touch – join rods end to end to build a linkage' },
  { id: 'marker', icon: '✏️', label: 'Pen', ic: 'pen-line', desc: 'Draws the path of a spot while playing',    key: 'k', hint: 'Tap a shape where the pen should go – press ▶ Play and it draws the path of that spot. Tap the pen again to take it off' },
  { id: 'hinge',  icon: '📍', label: 'Pin', ic: 'pin', desc: 'Pins a shape – it can still turn',    key: '6', hint: 'Tap a shape to pin it – it can still spin around the pin' },
  { id: 'motor',  icon: '⚙️', label: 'Motor', ic: 'motor', desc: 'A pin that turns by itself',  key: '7', hint: 'Tap a wheel to make it spin by itself · tap a motor to flip it' },
  { id: 'glue',   icon: '🧴', label: 'Glue', ic: 'link', desc: 'Sticks two shapes into one piece',   key: '8', hint: 'Tap one shape, then the other, to glue them together' },
  { id: 'spring', icon: '🌀', label: 'Spring', ic: 'spring', desc: 'A boingy spring between two things', key: '9', hint: 'Drag from one thing to another for a boingy spring' },
  { id: 'rope',   icon: '🪢', label: 'Rope', ic: 'rope', desc: 'Ties two things together',   key: '0', hint: 'Drag from one thing to another to tie a rope' },
  { id: 'rocket', icon: '🚀', label: 'Rocket', ic: 'rocket', desc: 'Pushes a shape in one direction', key: 'r', hint: 'Drag on a shape in the direction it should fly (tap = up)' },
  { id: 'water',  icon: '💧', label: 'Water', ic: 'waves', desc: 'A pool – light things float',  key: 'w', hint: 'Drag to fill a pool of water – light things float!' },
  { id: 'wind',   icon: '🌬️', label: 'Wind', ic: 'wind', desc: 'An area where the wind blows',   key: 'v', hint: 'Drag to make a windy area – tap it with ✋ to change the direction' },
  { id: 'goal',   icon: '🎯', label: 'Goal', ic: 'flag', desc: 'Bring the hero here to win',   key: 'g', hint: 'Drag to make a goal. Bring the 👑 hero (or anything) into it to win' },
  { id: 'star',   icon: '⭐', label: 'Star', ic: 'star', desc: 'A bonus star to collect',   key: 't', hint: 'Tap to place a star to collect' },
  { id: 'button', icon: '🔘', label: 'Button', ic: 'circle-dot', desc: 'When something touches it…', key: 'n', hint: 'Tap to place a button. Then use 🔌 Wire to connect it to a motor or rocket' },
  { id: 'wire',   icon: '🔌', label: 'Wire', ic: 'cable', desc: '…it starts, stops or flips a motor or rocket',   key: 'x', hint: 'Tap a 🔘 button, then a ⚙️ motor or 🚀 rocket – the button will control it' },
  { id: 'eraser', icon: '🧽', label: 'Erase', ic: 'eraser', desc: 'Tap or swipe to delete',  key: 'e', hint: 'Tap or swipe over things to erase them' },
];

export const state = {
  scene: emptyScene(),
  screen: 'home',        // 'home' (start page) | 'editor'
  projectId: null,       // the project being edited (null = not saved yet, or a challenge)
  projectName: '',       // its name (shown in the top bar)
  // right-hand panel: 'stuff' | 'inspector' | null (closed); remembered, open by default on wide screens
  panel: (() => { try { const v = localStorage.getItem('physix.panel'); if (v) return v === 'none' ? null : v; } catch { /* ignore */ } return window.innerWidth > 1100 ? 'stuff' : null; })(),
  mode: 'edit',          // 'edit' | 'run'
  paused: false,
  slow: false,
  tool: 'hand',
  material: 'normal',
  selectedId: null,
  selectedJointId: null,
  trailsOn: false,
  trails: new Map(),     // body id -> { color, points: [{x, y, t}] }
  pens: new Map(),       // body id -> { color, points: [{x, y}] }: lines drawn by ✏️ pens while playing
  tapPoint: null,        // { id, local }: where the selected shape was last tapped (a ✏️ pen goes there)
  time: 0,
  camHome: null,         // camera before Play, restored on Stop
  returning: false,
  preview: null,
  glueFirst: null,       // first shape picked with the Glue tool: { id, local }
  wireFirst: null,       // first thing picked with the Wire tool: { kind: 'button' | 'target', id }
  pulleyStep: null,      // Pulley tool in progress: { a, la } after the first tap, + { wheel } after the second
  partId: null,          // which ready-made part the 🧩 tool places
  multi: new Set(),      // ids picked with the ⬚ Select tool
  snap: (() => { try { return localStorage.getItem('physix.snap') === '1'; } catch { return false; } })(), // 📐 snap to a ½ m grid
  alignOpen: false,      // the 📏 Line up buttons are showing
  forcesOn: false,       // show force arrows while playing
  graphId: null,         // shape whose speed and height are graphed
  graphData: [],         // [{ t, speed, height }] for the last few seconds
  treePick: null,        // what the 🌳 Inspector shows: { type: 'world'|'body'|'joint'|'rocket'|'wire', id }
  collected: new Set(),  // stars picked up during this run
  won: false,
  goalTimer: 0,
  undo: [],
  redo: [],
};

export const physics = new Physics();
export const cam = new Camera();
export const canvas = document.getElementById('canvas');
export const ctx = canvas.getContext('2d');
export const $ = (id) => document.getElementById(id);

// ---------------------------------------------------------------- scene changes
export function rebuild() { physics.build(state.scene); }

// Autosave: the project being edited is saved after every change. A world opened from an example or a
// link becomes a project the first time it is changed. Challenges are not projects (only stars are kept).
let warnedFull = false;
export function save() {
  if (state.screen !== 'editor' || state.scene.level) return;
  try {
    if (!state.projectId) {
      state.projectName = state.projectName || nextProjectName();
      state.projectId = createProject(state.projectName, state.scene);
    } else saveProjectScene(state.projectId, state.scene);
    warnedFull = false;
  } catch {
    if (!warnedFull) flash('😕 No room left to save – delete an old project on the start page');
    warnedFull = true;
  }
}

// Open a world in the editor without counting it as a change (so it isn't saved until you change it).
export function openScene(scene, { projectId = null, name = '' } = {}) {
  if (state.mode === 'run') stop();
  state.scene = clone(scene);
  state.odoBest = 0;
  state.projectId = projectId;
  state.projectName = name;
  if (projectId) rememberLast(projectId);
  state.undo = []; state.redo = [];
  state.selectedId = null; state.selectedJointId = null; state.multi.clear();
  state.glueFirst = null; state.wireFirst = null; state.partId = null; state.tool = 'hand';
  state.graphId = null; state.treePick = null; state.camHome = null;
  cam.reset();
  rebuild();
  updateUI();
}

// Every edit goes through here so undo/redo + autosave just work.
export function commit(fn, { rebuildWorld = true } = {}) {
  state.undo.push(JSON.stringify(state.scene));
  if (state.undo.length > 200) state.undo.shift();
  state.redo = [];
  fn(state.scene);
  save();
  if (rebuildWorld) rebuild();
  updateUI();
}

export function setScene(scene) { commit((s) => { Object.keys(s).forEach((k) => delete s[k]); Object.assign(s, clone(scene)); }); }

export function undo() {
  if (state.mode === 'run') stop();
  if (!state.undo.length) return;
  state.redo.push(JSON.stringify(state.scene));
  state.scene = JSON.parse(state.undo.pop());
  afterHistory();
}
export function redo() {
  if (state.mode === 'run') stop();
  if (!state.redo.length) return;
  state.undo.push(JSON.stringify(state.scene));
  state.scene = JSON.parse(state.redo.pop());
  afterHistory();
}
export function afterHistory() {
  if (!state.scene.bodies.some((b) => b.id === state.selectedId)) state.selectedId = null;
  if (!findJoint(state.selectedJointId) && !findRocket(state.selectedJointId)) state.selectedJointId = null;
  save(); rebuild(); updateUI();
}

export const findBody = (id) => state.scene.bodies.find((b) => b.id === id);

export function removeBody(scene, id) {
  if (scene.followId === id) scene.followId = null;
  scene.bodies = scene.bodies.filter((b) => b.id !== id);
  scene.joints = scene.joints.filter((j) => j.a !== id && j.b !== id);
  scene.thrusters = (scene.thrusters || []).filter((t) => t.body !== id);
  pruneWires(scene);
}

// Drop wires whose button, motor or rocket is gone.
export function pruneWires(scene) {
  const buttons = new Set(scene.bodies.filter((b) => b.kind === 'button').map((b) => b.id));
  const targets = new Set([...scene.joints.filter((j) => j.kind === 'motor').map((j) => j.id), ...(scene.thrusters || []).map((t) => t.id)]);
  scene.wires = (scene.wires || []).filter((w) => buttons.has(w.from) && targets.has(w.to));
}
// Parts placed together share a `group`: they move, turn, copy and get deleted as one.
export const groupOf = (id) => {
  const b = findBody(id);
  return b?.group ? state.scene.bodies.filter((x) => x.group === b.group).map((x) => x.id) : [id];
};
const partNames = {};
export const registerPartNames = (parts) => parts.forEach((p) => { partNames[p.id] = `${p.icon} ${p.title}`; });
const partName = (id) => { const p = findPart(id); return p ? `${p.icon} ${p.title}` : 'part'; };

// Move or turn some bodies (by id) in the scene, taking ropes/pins to the background along.
export function transformPieces(scene, ids, fn) {
  const set = new Set(ids);
  for (const b of scene.bodies) if (set.has(b.id)) { const p = fn({ x: b.x, y: b.y }); b.x = p.x; b.y = p.y; b.angle = (b.angle || 0) + (fn.turn || 0); }
  for (const j of scene.joints) {
    if (!j.a && set.has(j.b)) j.la = fn(j.la);
    if (!j.b && set.has(j.a)) j.lb = fn(j.lb);
    if (j.p && set.has(j.a) && set.has(j.b)) j.p = fn(j.p); // a pulley's wheel comes along when both ends move
  }
}
export const findWire = (id) => (state.scene.wires || []).find((w) => w.id === id);

export const findRocket = (id) => (state.scene.thrusters || []).find((t) => t.id === id);
export const findJoint = (id) => state.scene.joints.find((j) => j.id === id);

export function resetRun() {
  state.collected.clear();
  state.won = false;
  state.goalTimer = 0;
  state.trails.clear();
  state.pens.clear();
  state.graphData = [];
  $('win').hidden = true;
}

// ---------------------------------------------------------------- ⌨️ control keys
// keys are stored as KeyboardEvent.key: arrows by name, letters and digits in lower case
export const normKey = (k) => (k.length === 1 ? k.toLowerCase() : k);
export const keyLabel = (k) => ({ ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓' }[k] || String(k).toUpperCase());
export const CONTROL_KEY = /^(Arrow(Left|Right|Up|Down)|[a-z0-9])$/;

// ---------------------------------------------------------------- play / stop
export function togglePlay() {
  if (state.mode === 'edit') {
    rebuild();               // fresh world from the saved setup
    state.camHome = { x: cam.x, y: cam.y, zoom: cam.zoom };
    state.returning = false;
    resetRun();
    sound.play();
    state.mode = 'run';
    state.paused = false;
    state.selectedId = null;
    state.selectedJointId = null;
    const followed = state.scene.followId && physics.bodies.get(state.scene.followId);
    state.odoStart = followed ? followed.getPosition().x : 0; // 📏 the distance meter counts from here
    state.odoCrashAt = null;
    const keys = physics.controlKeys();
    if (keys.length) flash(`⌨️ Hold ${keys.map(keyLabel).join(' ')} to drive – or tap the buttons below`);
  } else {
    state.paused = !state.paused;
  }
  updateUI();
}

export function stop() {
  physics.release();
  state.mode = 'edit';
  state.paused = false;
  resetRun();
  state.returning = !!state.camHome;  // glide the camera back to where you were building
  sound.stop();
  sound.hum(0);
  sound.roar(0);
  rebuild();                 // snap back to the setup
  updateUI();
}

// ---------------------------------------------------------------- hint bubble
export let flashTimer = 0;
export function flash(msg) {
  if (state.screen === 'home') { toast(msg); return; }
  $('hint').textContent = msg;
  clearTimeout(flashTimer);
  flashTimer = setTimeout(updateHint, 2200);
}
let toastTimer = 0;
function toast(msg) {
  let t = $('toast');
  if (!t) { t = document.createElement('div'); t.id = 'toast'; document.body.appendChild(t); }
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 3500);
}
export function updateHint() {
  const t = TOOLS.find((x) => x.id === state.tool);
  let msg = t.hint;
  if (t.id === 'select' && state.multi.size) msg = `${state.multi.size} picked · drag one to move them all · tap empty space to let go`;
  if (t.id === 'parts' && state.partId) msg = `Tap where the ${partName(state.partId)} should go (drag to aim) · 🧩 to pick another`;
  if (t.id === 'hand' && state.selectedJointId) {
    const j = findJoint(state.selectedJointId);
    if (j && !j.locked) msg = j.kind === 'hinge' || j.kind === 'motor' ? 'Drag the pin to move it' : 'Drag an end to move it to another spot';
  }
  if (t.id === 'hand' && state.selectedId && findBody(state.selectedId)?.rod) msg = 'Drag a blue dot at the end to stretch or turn the rod';
  if (state.mode === 'run') {
    const keys = physics.controlKeys();
    msg = state.paused ? '⏸ Paused – press Play to keep going'
      : keys.length ? `⌨️ Hold ${keys.map(keyLabel).join(' ')} to control it` : TOOLS[0].runHint;
  }
  $('hint').textContent = msg;
}

// Screens that need refreshing after a change register here (keeps this file free of UI imports).
export const uiRenderers = [];
export function onUpdateUI(fn) { uiRenderers.push(fn); }
export function updateUI() { for (const fn of uiRenderers) fn(); }
