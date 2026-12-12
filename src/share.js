// Sharing worlds: pack a scene into a short link (compressed + base64url in the #hash),
// unpack it again safely, and draw a QR code for it.
import qrcode from './vendor/qrcode.mjs';
import { MATERIALS } from './scene.js';

// ---------- compress / encode ----------
const round = (v) => (typeof v === 'number' ? Math.round(v * 1000) / 1000 : v);
function compact(scene) {
  return JSON.stringify(scene, (k, v) => round(v));
}

async function pipe(bytes, stream) {
  const out = new Blob([bytes]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(out).arrayBuffer());
}

const toB64url = (bytes) => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const fromB64url = (str) => {
  const b = atob(str.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
};

export async function encodeScene(scene) {
  const bytes = new TextEncoder().encode(compact(scene));
  return toB64url(await pipe(bytes, new CompressionStream('deflate-raw')));
}

export async function decodeScene(str) {
  if (str.length > 200000) throw new Error('too big');
  const bytes = await pipe(fromB64url(str), new DecompressionStream('deflate-raw'));
  if (bytes.length > 2_000_000) throw new Error('too big');
  return sanitizeScene(JSON.parse(new TextDecoder().decode(bytes)));
}

export async function shareLink(scene) {
  const base = location.origin + location.pathname;
  return `${base}#w=${await encodeScene(scene)}`;
}

// The world part of an address like https://…/#w=xyz (or null).
export const worldFromHash = (hash = location.hash) => {
  const m = /^#w=([A-Za-z0-9_-]+)$/.exec(hash);
  return m ? m[1] : null;
};

// ---------- safety ----------
// A shared link can contain anything, so rebuild the scene from known fields only.
const BODY_KINDS = new Set(['ground', 'circle', 'box', 'poly', 'line', 'water', 'goal', 'star', 'button', 'wind']);
const WIND = new Set(['left', 'right', 'up', 'down']);
const ACTIONS = new Set(['start', 'stop', 'flip']);
const JOINT_KINDS = new Set(['hinge', 'motor', 'glue', 'spring', 'rope', 'pulley']);
const KEY_RE = /^(Arrow(Left|Right|Up|Down)|[a-z0-9])$/;
const KEY_MODES = new Set(['hold', 'brake', 'toggle']);
// a motor's or rocket's control keys, if they are sensible ones
function keysOf(src, out) {
  if (typeof src.key === 'string' && KEY_RE.test(src.key)) out.key = src.key;
  if (typeof src.keyBack === 'string' && KEY_RE.test(src.keyBack)) out.keyBack = src.keyBack;
  if ((out.key || out.keyBack) && KEY_MODES.has(src.keyMode)) out.keyMode = src.keyMode;
  return out;
}
const num = (v, lo, hi, def = 0) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : def);
const pt = (p) => ({ x: num(p?.x, -2000, 2000), y: num(p?.y, -2000, 2000) });
const id = (v) => String(v ?? '').slice(0, 40);
const color = (c) => (typeof c === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(c) ? c : '#9e9e9e');
const text = (t, n) => (typeof t === 'string' ? t.slice(0, n) : undefined);

export function sanitizeScene(raw) {
  if (!raw || !Array.isArray(raw.bodies)) throw new Error('not a Physix world');
  const bodies = [];
  const ids = new Set();
  for (const b of raw.bodies.slice(0, 600)) {
    if (!BODY_KINDS.has(b?.kind)) continue;
    const sb = {
      id: id(b.id), kind: b.kind,
      x: num(b.x, -2000, 2000), y: num(b.y, -2000, 2000), angle: num(b.angle, -1e4, 1e4),
      fixed: !!b.fixed, material: Object.hasOwn(MATERIALS, b.material) ? b.material : 'normal', color: color(b.color),
    };
    if (!sb.id || ids.has(sb.id)) continue;
    if (b.kind === 'circle') sb.r = num(b.r, 0.05, 20, 0.5);
    if (['box', 'water', 'goal', 'wind'].includes(b.kind)) { sb.w = num(b.w, 0.05, 80, 1); sb.h = num(b.h, 0.05, 80, 1); }
    if (b.kind === 'wind') sb.dir = WIND.has(b.dir) ? b.dir : 'right';
    if (b.kind === 'poly' || b.kind === 'line' || b.kind === 'ground') {
      if (!Array.isArray(b.points) || b.points.length < 2) continue;
      sb.points = b.points.slice(0, 200).map(pt);
      if (b.kind === 'poly' && sb.points.length < 3) continue;
    }
    if (b.head === true) sb.head = true;
    if (b.kind === 'line' && b.fill === true) sb.fill = true;
    if (b.kind === 'button') { sb.w = 1.2; sb.h = 0.4; sb.action = ACTIONS.has(b.action) ? b.action : 'start'; }
    if (b.kind === 'box' && b.rod) sb.rod = true;
    for (const [k, lo, hi] of [['density', 0.01, 20], ['friction', 0, 2], ['restitution', 0, 1], ['gravityScale', -5, 5], ['vx', -100, 100], ['vy', -100, 100]]) {
      if (typeof b[k] === 'number' && Number.isFinite(b[k])) sb[k] = num(b[k], lo, hi, 0);
    }
    if (b.kind === 'circle' && b.gear) sb.gear = Math.round(num(b.gear, 6, 80, 12));
    if (b.pen && typeof b.pen === 'object') sb.pen = pt(b.pen);
    if (b.hero) sb.hero = true;
    if (b.group) sb.group = id(b.group);
    if (b.group && typeof b.groupName === 'string') sb.groupName = b.groupName.slice(0, 40);
    if (b.noCollide) sb.noCollide = id(b.noCollide);
    if (b.locked) sb.locked = true;
    ids.add(sb.id);
    bodies.push(sb);
  }
  const ref = (v) => (v == null ? null : ids.has(id(v)) ? id(v) : undefined);
  const joints = [];
  for (const j of (Array.isArray(raw.joints) ? raw.joints : []).slice(0, 600)) {
    if (!JOINT_KINDS.has(j?.kind)) continue;
    const a = ref(j.a), b = ref(j.b);
    if (a === undefined || b === undefined) continue;
    const sj = { id: id(j.id), kind: j.kind, a, la: pt(j.la), b, lb: pt(j.lb) };
    if (j.kind === 'motor') sj.speed = num(j.speed, -110, 110, -6);
    if (j.kind === 'motor') keysOf(j, sj);
    if (j.kind === 'motor' && typeof j.torque === 'number') sj.torque = num(j.torque, 1, 100000, 600);
    if (j.kind === 'spring' && typeof j.stiffness === 'number') sj.stiffness = num(j.stiffness, 0.1, 30, 2.5);
    if (j.kind === 'spring' && typeof j.damping === 'number') sj.damping = num(j.damping, 0, 1, 0.15);
    if ((j.kind === 'spring' || j.kind === 'rope') && typeof j.length === 'number') sj.length = num(j.length, 0.05, 100, 1);
    if (j.kind === 'pulley') { if (!a || !b) continue; sj.p = pt(j.p); sj.r = num(j.r, 0.1, 3, 0.35); }
    if (j.breakable) sj.breakable = true;
    if ((j.kind === 'hinge' || j.kind === 'motor') && Array.isArray(j.limit) && j.limit.length === 2) {
      const lo = num(j.limit[0], -6.3, 6.3), hi = num(j.limit[1], -6.3, 6.3);
      sj.limit = [Math.min(lo, hi), Math.max(lo, hi)];
    }
    if ((j.kind === 'hinge' || j.kind === 'glue') && j.quiet) sj.quiet = true;
    if ((j.kind === 'hinge' || j.kind === 'motor') && j.spring > 0) { sj.spring = num(j.spring, 0.5, 20, 4); sj.springDamp = num(j.springDamp, 0, 1, 0.7); }
    if (j.kind === 'motor' && j.lean > 0) sj.lean = num(j.lean, 0, 5000, 0);
    if (j.kind === 'hinge' && j.stiff > 0) sj.stiff = num(j.stiff, 0, 10000);
    if (j.locked) sj.locked = true;
    joints.push(sj);
  }
  const thrusters = [];
  for (const t of (Array.isArray(raw.thrusters) ? raw.thrusters : []).slice(0, 100)) {
    if (!ids.has(id(t?.body))) continue;
    const d = pt(t.dir), len = Math.hypot(d.x, d.y) || 1;
    thrusters.push(keysOf(t, { id: id(t.id), body: id(t.body), local: pt(t.local), dir: { x: d.x / len, y: d.y / len }, power: num(t.power, 0, 5, 1) }));
  }
  const buttons = new Set(bodies.filter((b) => b.kind === 'button').map((b) => b.id));
  const targets = new Set([...joints.filter((j) => j.kind === 'motor').map((j) => j.id), ...thrusters.map((t) => t.id)]);
  const wires = [];
  for (const w of (Array.isArray(raw.wires) ? raw.wires : []).slice(0, 300)) {
    if (buttons.has(id(w?.from)) && targets.has(id(w?.to))) wires.push({ id: id(w.id), from: id(w.from), to: id(w.to), ...(w.locked ? { locked: true } : {}) });
  }
  const scene = { version: 1, gravity: raw.gravity !== false, bodies, joints, thrusters, wires };
  if (ids.has(id(raw.followId))) scene.followId = id(raw.followId);
  if (raw.odometer === true) scene.odometer = true;
  if (text(raw.level, 40)) scene.level = text(raw.level, 40);
  if (text(raw.goalText, 200)) scene.goalText = text(raw.goalText, 200);
  if (Array.isArray(raw.blockedTools)) scene.blockedTools = raw.blockedTools.filter((t) => typeof t === 'string').slice(0, 30).map((t) => t.slice(0, 20));
  return scene;
}

// ---------- QR ----------
// Draws the QR code on a canvas. Returns false if the link is too long for a QR code.
export function drawQR(canvas, link) {
  let qr;
  try {
    qr = qrcode(0, 'L');
    qr.addData(link, 'Byte');
    qr.make();
  } catch {
    return false;
  }
  const n = qr.getModuleCount(), margin = 3, cell = Math.max(2, Math.floor(260 / (n + margin * 2)));
  const size = (n + margin * 2) * cell;
  canvas.width = canvas.height = size;
  const c = canvas.getContext('2d');
  c.fillStyle = '#fff';
  c.fillRect(0, 0, size, size);
  c.fillStyle = '#1a1a2e';
  for (let r = 0; r < n; r++) for (let col = 0; col < n; col++) {
    if (qr.isDark(r, col)) c.fillRect((col + margin) * cell, (r + margin) * cell, cell, cell);
  }
  return true;
}
