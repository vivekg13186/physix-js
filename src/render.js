// Canvas renderer. Draws whatever is in the Planck world (edit mode = frozen world).
export const PX_PER_M = 40;

export class Camera {
  constructor() { this.reset(); }
  reset() { this.x = 0; this.y = 5; this.zoom = 1; }
  get scale() { return PX_PER_M * this.zoom; }
  toWorld(sx, sy, w, h) {
    return { x: (sx - w / 2) / this.scale + this.x, y: -(sy - h / 2) / this.scale + this.y };
  }
  zoomAt(factor, sx, sy, w, h) {
    const before = this.toWorld(sx, sy, w, h);
    this.zoom = Math.min(5, Math.max(0.2, this.zoom * factor));
    const after = this.toWorld(sx, sy, w, h);
    this.x += before.x - after.x;
    this.y += before.y - after.y;
  }
}

function darker(hex, k = 0.7) {
  const n = parseInt(hex.slice(1), 16);
  const r = Math.round(((n >> 16) & 255) * k), g = Math.round(((n >> 8) & 255) * k), b = Math.round((n & 255) * k);
  return `rgb(${r},${g},${b})`;
}

export function render(ctx, canvas, cam, physics, state) {
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.width / dpr, h = canvas.height / dpr;
  const s = cam.scale;

  // sky
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const sky = ctx.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, '#bfe6ff');
  sky.addColorStop(1, '#eef9ff');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);

  // world transform: metres, y up
  ctx.setTransform(dpr * s, 0, 0, -dpr * s, dpr * (w / 2 - cam.x * s), dpr * (h / 2 + cam.y * s));
  const px = 1 / s; // one screen pixel in metres

  if (state.mode === 'edit') drawGrid(ctx, cam, w, h, px, state.snap);
  // a selected part is highlighted as a whole
  state.selGroup = state.mode === 'edit' && state.selectedId ? physics.bodies.get(state.selectedId)?.getUserData()?.group : null;
  if (state.trailsOn && state.trails.size) drawTrails(ctx, state.trails, px, state.time);
  if (state.pens?.size) drawPens(ctx, state.pens, px);

  for (const body of physics.order) if (body.getUserData()?.kind === 'goal') drawGoal(ctx, body.getUserData(), px, state);
  for (const body of physics.order) if (body.getUserData()?.kind === 'wind') drawWind(ctx, body.getUserData(), px, state);
  for (const body of physics.order) drawBody(ctx, body, px, state);
  for (const body of physics.order) {
    const sb = body.getUserData();
    if (sb?.kind === 'circle' && sb.r >= 0.25 && !physics.jointed.has(sb.id) && !sb.fixed && !sb.gear) drawFace(ctx, body, sb, px, state.time);
  }
  for (const t of physics.scene.thrusters) drawRocket(ctx, physics, t, px, state);
  for (const body of physics.order) if (body.getUserData()?.kind === 'button') drawButton(ctx, body.getUserData(), px, state, physics);
  for (const w of physics.scene.wires || []) drawWire(ctx, physics, w, px, state);
  for (const body of physics.order) if (body.getUserData()?.kind === 'water') drawWater(ctx, body.getUserData(), px, state.time, state.selectedId);
  for (const body of physics.order) {
    const sb = body.getUserData();
    if (sb?.kind === 'star' && !(state.mode === 'run' && state.collected.has(sb.id))) drawStar(ctx, sb, px, state.time);
  }
  for (let j = physics.world.getJointList(); j; j = j.getNext()) drawJoint(ctx, j, px, state, physics);
  drawKeyBadges(ctx, physics, px);
  if (state.forcesOn && state.mode === 'run') drawForces(ctx, physics, px);
  if (state.preview) drawPreview(ctx, state.preview, px);

  if (state.mode === 'edit' && state.selectedId) {
    const body = physics.bodies.get(state.selectedId);
    const sb = body?.getUserData();
    if (sb?.rod && !sb.locked) { // end handles: drag to stretch or turn the rod
      const h = (sb.w - sb.h) / 2;
      ctx.fillStyle = '#4d96ff'; ctx.strokeStyle = '#fff'; ctx.lineWidth = 3 * px;
      for (const x of [-h, h]) { const q = body.getWorldPoint({ x, y: 0 }); ctx.beginPath(); ctx.arc(q.x, q.y, 9 * px, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
    }
    const hp = body && handlePoint(body);
    if (hp) {
      ctx.fillStyle = '#4d96ff'; ctx.strokeStyle = '#fff'; ctx.lineWidth = 3 * px;
      ctx.beginPath(); ctx.arc(hp.x, hp.y, 10 * px, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
  }
}

// Where the resize dot sits for a selected ball or box (null for other shapes).
export function handlePoint(body) {
  const sb = body.getUserData();
  if (sb?.group || sb?.rod) return null; // parts are resized as a whole only by taking them apart first; rods keep their pins
  if (sb?.kind === 'circle') {
    const p = body.getPosition();
    return { x: p.x + sb.r * Math.SQRT1_2, y: p.y - sb.r * Math.SQRT1_2 };
  }
  if (['box', 'water', 'goal', 'wind'].includes(sb?.kind)) return body.getWorldPoint({ x: sb.w / 2, y: -sb.h / 2 });
  return null;
}

function drawPens(ctx, pens, px) {
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  for (const t of pens.values()) {
    if (t.points.length < 2) continue;
    ctx.strokeStyle = darker(t.color); ctx.lineWidth = 3 * px; ctx.globalAlpha = 0.85;
    ctx.beginPath(); ctx.moveTo(t.points[0].x, t.points[0].y);
    for (const q of t.points) ctx.lineTo(q.x, q.y);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

// A rod: a rounded bar with a hole at each end
function drawRod(ctx, sb, px, selected) {
  const half = sb.w / 2, r = sb.h / 2, hole = (sb.w - sb.h) / 2;
  ctx.fillStyle = sb.color;
  ctx.strokeStyle = selected ? '#1a1a2e' : darker(sb.color);
  ctx.lineWidth = (selected ? 4 : 2) * px;
  if (selected) ctx.setLineDash([8 * px, 6 * px]);
  if (sb.material === 'glass') ctx.globalAlpha = 0.6;
  ctx.beginPath();
  ctx.moveTo(-half + r, -r); ctx.lineTo(half - r, -r); ctx.arc(half - r, 0, r, -Math.PI / 2, Math.PI / 2);
  ctx.lineTo(-half + r, r); ctx.arc(-half + r, 0, r, Math.PI / 2, Math.PI * 1.5);
  ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.setLineDash([]); ctx.globalAlpha = 1;
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  for (const hx of [-hole, hole]) { ctx.beginPath(); ctx.arc(hx, 0, r * 0.42, 0, Math.PI * 2); ctx.fill(); }
}

// ⚙️ A gear: teeth all round (lined up with the gear it meshes with), a hub and spokes so you can see it turn
function drawGear(ctx, sb, phase, px) {
  const n = sb.gear, step = (2 * Math.PI) / n, m = 0.4 / Math.PI; // tooth size from the shared pitch
  const tip = sb.r + m, root = sb.r - m * 1.15;
  ctx.beginPath();
  for (let k = 0; k < n; k++) {
    const c = phase + k * step;
    for (const [rad, da] of [[root, -0.3], [tip, -0.16], [tip, 0.16], [root, 0.3]]) {
      const a = c + da * step, x = rad * Math.cos(a), y = rad * Math.sin(a);
      if (k === 0 && da === -0.3) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    const a2 = c + 0.5 * step; ctx.lineTo(root * Math.cos(a2), root * Math.sin(a2));
  }
  ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.setLineDash([]);
  const hub = Math.min(0.28, sb.r * 0.35);
  ctx.lineWidth = Math.max(2.5 * px, sb.r * 0.07);
  for (let k = 0; k < 3; k++) { // spokes
    const a = (k * 2 * Math.PI) / 3;
    ctx.beginPath(); ctx.moveTo(hub * Math.cos(a), hub * Math.sin(a)); ctx.lineTo(root * 0.8 * Math.cos(a), root * 0.8 * Math.sin(a)); ctx.stroke();
  }
  ctx.lineWidth = 2 * px;
  ctx.fillStyle = 'rgba(255,255,255,0.5)';
  ctx.beginPath(); ctx.arc(0, 0, hub, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
}

// The little ✏️ pen tip on a shape
function drawPenTip(ctx, q, px) {
  ctx.fillStyle = '#263238'; ctx.strokeStyle = '#fff'; ctx.lineWidth = 2 * px;
  ctx.beginPath(); ctx.arc(q.x, q.y, 5 * px, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
}

function drawTrails(ctx, trails, px, time) {
  ctx.lineCap = 'round';
  ctx.lineWidth = 4 * px;
  for (const t of trails.values()) {
    const pts = t.points;
    for (let i = 1; i < pts.length; i++) {
      ctx.globalAlpha = Math.max(0, 1 - (time - pts[i].t) / 2.5) * 0.6;
      ctx.strokeStyle = t.color;
      ctx.beginPath(); ctx.moveTo(pts[i - 1].x, pts[i - 1].y); ctx.lineTo(pts[i].x, pts[i].y); ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;
}

const hash = (id) => { let h = 0; for (const c of id) h = (h * 31 + c.charCodeAt(0)) % 1000; return h / 1000; };

// Googly eyes that look where the ball is going, plus a smile (or an "O!" when fast).
function drawFace(ctx, body, sb, px, time) {
  const p = body.getPosition(), v = body.getLinearVelocity();
  const r = sb.r, sp = Math.hypot(v.x, v.y);
  const look = sp > 0.3 ? { x: v.x / sp, y: v.y / sp } : { x: 0, y: 0 };
  const er = r * 0.22, ex = r * 0.33, ey = r * 0.2;
  const blink = (time * 0.8 + hash(sb.id) * 4) % 4 < 0.12;
  ctx.lineCap = 'round';
  for (const side of [-1, 1]) {
    const cx = p.x + side * ex, cy = p.y + ey;
    ctx.strokeStyle = '#263238';
    if (blink) {
      ctx.lineWidth = 2 * px;
      ctx.beginPath(); ctx.moveTo(cx - er, cy); ctx.lineTo(cx + er, cy); ctx.stroke();
      continue;
    }
    ctx.fillStyle = '#fff'; ctx.lineWidth = 1.2 * px;
    ctx.beginPath(); ctx.arc(cx, cy, er, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#263238';
    ctx.beginPath(); ctx.arc(cx + look.x * er * 0.45, cy + look.y * er * 0.45, er * (sp > 8 ? 0.35 : 0.5), 0, Math.PI * 2); ctx.fill();
  }
  ctx.strokeStyle = '#263238'; ctx.lineWidth = 2 * px;
  ctx.beginPath();
  if (sp > 8) ctx.arc(p.x, p.y - r * 0.35, r * 0.12, 0, Math.PI * 2);
  else ctx.arc(p.x, p.y - r * 0.12, r * 0.3, Math.PI * 1.2, Math.PI * 1.8);
  ctx.stroke();
}

function drawGrid(ctx, cam, w, h, px, snap) {
  const tl = cam.toWorld(0, 0, w, h), br = cam.toWorld(w, h, w, h);
  ctx.lineWidth = px;
  if (snap && cam.zoom > 0.45) {           // finer ½ m lines show where things will snap
    ctx.strokeStyle = 'rgba(70,120,170,0.07)';
    ctx.beginPath();
    for (let x = Math.floor(tl.x) + 0.5; x <= br.x; x++) { ctx.moveTo(x, br.y); ctx.lineTo(x, tl.y); }
    for (let y = Math.floor(br.y) + 0.5; y <= tl.y; y++) { ctx.moveTo(tl.x, y); ctx.lineTo(br.x, y); }
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(70,120,170,0.12)';
  ctx.beginPath();
  for (let x = Math.floor(tl.x); x <= br.x; x++) { ctx.moveTo(x, br.y); ctx.lineTo(x, tl.y); }
  for (let y = Math.floor(br.y); y <= tl.y; y++) { ctx.moveTo(tl.x, y); ctx.lineTo(br.x, y); }
  ctx.stroke();
}

function drawBody(ctx, body, px, state) {
  const sb = body.getUserData();
  if (!sb || sb.kind === 'water' || sb.kind === 'goal' || sb.kind === 'star' || sb.kind === 'button' || sb.kind === 'wind') return;
  const pos = body.getPosition();
  const selected = (state.selectedId === sb.id || state.glueFirst?.id === sb.id || state.pulleyStep?.a === sb.id || (state.selGroup && sb.group === state.selGroup) || state.multi?.has(sb.id)) && state.mode === 'edit';

  if (sb.kind === 'ground') {
    ctx.fillStyle = '#a1785a';
    ctx.fillRect(-1000, -100, 2000, 100);
    ctx.fillStyle = sb.color;
    ctx.fillRect(-1000, -0.35, 2000, 0.35);
    return;
  }

  ctx.save();
  ctx.translate(pos.x, pos.y);
  ctx.rotate(body.getAngle());
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  if (sb.hero) { ctx.shadowColor = '#ffc300'; ctx.shadowBlur = 18; }

  if (sb.kind === 'poly') {
    // draw the outline the child drew, not the triangles inside
    ctx.fillStyle = sb.color;
    ctx.strokeStyle = selected ? '#1a1a2e' : darker(sb.color);
    ctx.lineWidth = (selected ? 4 : 2.5) * px;
    if (selected) ctx.setLineDash([8 * px, 6 * px]);
    if (sb.material === 'glass') ctx.globalAlpha = 0.6;
    ctx.beginPath();
    sb.points.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.setLineDash([]);
    const xs = sb.points.map((q) => q.x), ys = sb.points.map((q) => q.y);
    materialDetail(ctx, sb.material, { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) }, px);
    if (sb.fixed) drawPin(ctx, 0, 0, px);
    if (sb.pen) drawPenTip(ctx, sb.pen, px);
    ctx.restore();
    return;
  }

  if (sb.rod) {
    drawRod(ctx, sb, px, selected);
    if (sb.fixed) drawPin(ctx, 0, 0, px);
    if (sb.pen) drawPenTip(ctx, sb.pen, px);
    ctx.restore();
    return;
  }

  for (let f = body.getFixtureList(); f; f = f.getNext()) {
    const shape = f.getShape();
    const type = shape.getType();
    ctx.fillStyle = sb.color;
    ctx.strokeStyle = selected ? '#1a1a2e' : darker(sb.color);
    ctx.lineWidth = (selected ? 4 : 2.5) * px;
    if (selected) ctx.setLineDash([8 * px, 6 * px]);

    if (sb.material === 'glass') ctx.globalAlpha = 0.6;
    if (type === 'circle' && sb.gear) {
      drawGear(ctx, sb, body.gearPhase || 0, px);
    } else if (type === 'circle') {
      const r = shape.m_radius, c = shape.m_p;
      ctx.beginPath(); ctx.arc(c.x, c.y, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      materialDetail(ctx, sb.material, { x: c.x - r, y: c.y - r, w: 2 * r, h: 2 * r }, px);
      ctx.setLineDash([]);
      // spoke so you can see it spin
      ctx.beginPath(); ctx.moveTo(c.x, c.y); ctx.lineTo(c.x + r * 0.85, c.y); ctx.stroke();
    } else if (type === 'polygon') {
      const v = shape.m_vertices;
      ctx.beginPath(); ctx.moveTo(v[0].x, v[0].y);
      for (let i = 1; i < shape.m_count; i++) ctx.lineTo(v[i].x, v[i].y);
      ctx.closePath(); ctx.fill(); ctx.stroke();
      if (sb.kind !== 'shard') {
        const xs = v.slice(0, shape.m_count).map((q) => q.x), ys = v.slice(0, shape.m_count).map((q) => q.y);
        const x0 = Math.min(...xs), y0 = Math.min(...ys);
        materialDetail(ctx, sb.material, { x: x0, y: y0, w: Math.max(...xs) - x0, h: Math.max(...ys) - y0 }, px);
      }
    } else if (type === 'chain') {
      const v = shape.m_vertices;
      if (sb.fill) {
        // 🏔️ filled hills: earth down to the ground, grass on top
        const bottom = -pos.y - 0.4, n = shape.m_count;
        ctx.beginPath(); ctx.moveTo(v[0].x, bottom);
        for (let i = 0; i < n; i++) ctx.lineTo(v[i].x, v[i].y);
        ctx.lineTo(v[n - 1].x, bottom); ctx.closePath();
        ctx.fillStyle = '#a1785a'; ctx.fill();
      }
      ctx.beginPath(); ctx.moveTo(v[0].x, v[0].y);
      for (let i = 1; i < shape.m_count; i++) ctx.lineTo(v[i].x, v[i].y);
      ctx.strokeStyle = selected ? '#1a1a2e' : sb.color;
      ctx.lineWidth = sb.fill ? 0.35 : 0.22;
      ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
  }

  if (sb.fixed && sb.kind !== 'line') drawPin(ctx, 0, 0, px);
  if (sb.pen) drawPenTip(ctx, sb.pen, px);
  ctx.restore();
}

function drawGoal(ctx, sb, px, state) {
  const x0 = sb.x - sb.w / 2, y0 = sb.y - sb.h / 2;
  ctx.save();
  ctx.fillStyle = 'rgba(107,203,119,0.18)';
  ctx.fillRect(x0, y0, sb.w, sb.h);
  ctx.strokeStyle = state.selectedId === sb.id ? '#1a1a2e' : '#3e9b4f';
  ctx.lineWidth = 3 * px;
  ctx.setLineDash([10 * px, 7 * px]);
  ctx.strokeRect(x0, y0, sb.w, sb.h);
  ctx.setLineDash([]);
  // flag
  const fx = x0 + 0.25, fy = y0 + sb.h;
  ctx.strokeStyle = '#5d4037'; ctx.lineWidth = 3 * px;
  ctx.beginPath(); ctx.moveTo(fx, y0); ctx.lineTo(fx, fy + 0.9); ctx.stroke();
  const wave = Math.sin(state.time * 4) * 0.08;
  ctx.fillStyle = state.won ? '#ffc300' : '#ff6b6b';
  ctx.beginPath(); ctx.moveTo(fx, fy + 0.9); ctx.lineTo(fx + 0.8, fy + 0.68 + wave); ctx.lineTo(fx, fy + 0.45); ctx.fill();
  ctx.restore();
}

function drawWater(ctx, sb, px, time, selectedId) {
  const x0 = sb.x - sb.w / 2, x1 = sb.x + sb.w / 2, y0 = sb.y - sb.h / 2, y1 = sb.y + sb.h / 2;
  ctx.save();
  ctx.fillStyle = 'rgba(77,150,255,0.38)';
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  for (let x = x0; x <= x1 + 1e-6; x += 0.25) ctx.lineTo(x, y1 + Math.sin(x * 2 + time * 3) * 0.06);
  ctx.lineTo(x1, y0);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = selectedId === sb.id ? '#1a1a2e' : 'rgba(255,255,255,0.8)';
  ctx.lineWidth = 3 * px;
  ctx.beginPath();
  for (let x = x0; x <= x1 + 1e-6; x += 0.25) {
    const y = y1 + Math.sin(x * 2 + time * 3) * 0.06;
    x === x0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
  }
  ctx.stroke();
  ctx.restore();
}

function starPath(ctx, cx, cy, R, r, rot) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = rot + Math.PI / 2 + (i * Math.PI) / 5, rad = i % 2 ? r : R;
    const x = cx + Math.cos(a) * rad, y = cy + Math.sin(a) * rad;
    i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
  }
  ctx.closePath();
}

function drawStar(ctx, sb, px, time) {
  const bob = Math.sin(time * 2 + sb.x) * 0.08;
  ctx.save();
  ctx.shadowColor = '#ffe066'; ctx.shadowBlur = 14;
  ctx.fillStyle = '#ffc300'; ctx.strokeStyle = '#b8860b'; ctx.lineWidth = 2 * px;
  starPath(ctx, sb.x, sb.y + bob, 0.45, 0.2, Math.sin(time * 1.5) * 0.3);
  ctx.fill(); ctx.stroke();
  ctx.restore();
}

// ⌨️ a little key cap beside each motor or rocket worked by keys (lit while its key is held)
const KEY_GLYPH = { ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓' };
function drawKeyBadges(ctx, physics, px) {
  for (const c of physics.controlled()) {
    const at = c.body ? physics.rocketPose(c)?.p : physics.jointsById.get(c.id)?.getAnchorB();
    if (!at) continue;
    const keys = [c.key, c.keyBack].filter(Boolean);
    const ord = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'];
    const text = [...keys].sort((a, b) => (ord.indexOf(a) + 9) % 9 - (ord.indexOf(b) + 9) % 9).map((k) => KEY_GLYPH[k] || k.toUpperCase()).join(' ');
    const lit = keys.some((k) => physics.keysDown.has(k));
    ctx.save();
    ctx.translate(at.x, at.y); ctx.scale(px, -px); // screen pixels, y down, centred on the pin
    ctx.font = '700 13px Inter, system-ui, sans-serif';
    const w = ctx.measureText(text).width + 12, h = 20, x = 14, y = -34;
    ctx.fillStyle = lit ? '#2563eb' : 'rgba(255,255,255,0.92)'; ctx.strokeStyle = lit ? '#1e40af' : '#94a3b8'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x, y, w, h, 6) : ctx.rect(x, y, w, h); ctx.fill(); ctx.stroke();
    ctx.fillStyle = lit ? '#fff' : '#0f172a'; ctx.textBaseline = 'middle';
    ctx.fillText(text, x + 6, y + h / 2 + 1);
    ctx.restore();
  }
}

function drawRocket(ctx, physics, t, px, state) {
  const r = physics.rocketPose(t);
  if (!r) return;
  const { p } = r;
  const flip = physics.flipped.has(t.id) ? -1 : 1;
  const d = { x: r.d.x * flip, y: r.d.y * flip };
  const on = physics.isOn(t.id);
  const n = { x: -d.y, y: d.x };
  const back = { x: p.x - d.x * 0.3, y: p.y - d.y * 0.3 };
  // flame comes out of the back while running
  if (state.mode === 'run' && !state.paused && on) {
    const len = 0.5 + Math.random() * 0.35;
    for (const [col, wid, l] of [['#ff9f45', 0.16, len], ['#ffd93d', 0.08, len * 0.6]]) {
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.moveTo(back.x + n.x * wid, back.y + n.y * wid);
      ctx.lineTo(back.x - d.x * l, back.y - d.y * l);
      ctx.lineTo(back.x - n.x * wid, back.y - n.y * wid);
      ctx.fill();
    }
  }
  // body of the rocket: a little capsule pointing where it pushes
  ctx.fillStyle = '#eceff1'; ctx.strokeStyle = state.selectedJointId === t.id ? '#4d96ff' : '#455a64';
  ctx.lineWidth = (state.selectedJointId === t.id ? 4 : 2) * px;
  const tip = { x: p.x + d.x * 0.3, y: p.y + d.y * 0.3 };
  ctx.beginPath();
  ctx.moveTo(tip.x, tip.y);
  ctx.lineTo(p.x + n.x * 0.15, p.y + n.y * 0.15);
  ctx.lineTo(back.x + n.x * 0.15, back.y + n.y * 0.15);
  ctx.lineTo(back.x - n.x * 0.15, back.y - n.y * 0.15);
  ctx.lineTo(p.x - n.x * 0.15, p.y - n.y * 0.15);
  ctx.closePath();
  ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#ff6b6b';
  ctx.beginPath(); ctx.arc(p.x, p.y, 0.06, 0, Math.PI * 2); ctx.fill();
}

// A red push-button on a grey base; it sinks in while something touches it.
function drawButton(ctx, sb, px, state, physics) {
  const down = state.mode === 'run' && physics.isPressed(sb.id);
  const picked = state.mode === 'edit' && (state.selectedId === sb.id || state.wireFirst?.id === sb.id);
  ctx.save();
  ctx.translate(sb.x, sb.y);
  ctx.rotate(sb.angle || 0);
  ctx.fillStyle = '#78909c'; ctx.strokeStyle = '#37474f'; ctx.lineWidth = 2 * px;
  ctx.beginPath(); ctx.rect(-0.6, -0.2, 1.2, 0.16); ctx.fill(); ctx.stroke();
  const top = down ? 0.02 : 0.18;
  ctx.fillStyle = down ? '#c62828' : sb.color || '#ff6b6b';
  ctx.beginPath(); ctx.moveTo(-0.42, -0.04); ctx.lineTo(-0.42, top - 0.06);
  ctx.quadraticCurveTo(0, top + 0.1, 0.42, top - 0.06); ctx.lineTo(0.42, -0.04); ctx.closePath();
  ctx.fill(); ctx.stroke();
  if (picked) {
    ctx.strokeStyle = '#1a1a2e'; ctx.setLineDash([8 * px, 6 * px]); ctx.lineWidth = 3 * px;
    ctx.strokeRect(-0.7, -0.28, 1.4, 0.62); ctx.setLineDash([]);
  }
  // small white mark showing what pressing it does: ▶ start, ⏸ stop, ↻ flip
  const cy = top - 0.05, action = sb.action ?? 'start';
  ctx.fillStyle = '#fff'; ctx.strokeStyle = '#fff'; ctx.lineWidth = 2.5 * px;
  if (action === 'start') {
    ctx.beginPath(); ctx.moveTo(-0.07, cy - 0.08); ctx.lineTo(0.1, cy); ctx.lineTo(-0.07, cy + 0.08); ctx.closePath(); ctx.fill();
  } else if (action === 'stop') {
    ctx.fillRect(-0.09, cy - 0.07, 0.06, 0.14); ctx.fillRect(0.03, cy - 0.07, 0.06, 0.14);
  } else {
    ctx.beginPath(); ctx.arc(0, cy, 0.08, 0.4, Math.PI * 1.7); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0.08 * Math.cos(0.4) + 0.05, cy + 0.08 * Math.sin(0.4)); ctx.lineTo(0.08 * Math.cos(0.4) - 0.04, cy + 0.08 * Math.sin(0.4) + 0.05);
    ctx.lineTo(0.08 * Math.cos(0.4) - 0.03, cy + 0.08 * Math.sin(0.4) - 0.06); ctx.closePath(); ctx.fill();
  }
  ctx.restore();
}

// Dashed yellow cable from a button to the motor or rocket it controls.
function drawWire(ctx, physics, w, px, state) {
  const e = physics.wireEnds(w);
  if (!e) return;
  const sel = state.selectedJointId === w.id && state.mode === 'edit';
  ctx.save();
  ctx.globalAlpha = state.mode === 'run' ? 0.45 : 1;
  ctx.strokeStyle = sel ? '#4d96ff' : '#f9a825';
  ctx.lineWidth = (sel ? 5 : 3) * px;
  ctx.setLineDash([9 * px, 6 * px]);
  ctx.beginPath(); ctx.moveTo(e.a.x, e.a.y); ctx.lineTo(e.b.x, e.b.y); ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = physics.isOn(w.to) || state.mode === 'edit' ? '#ffd93d' : '#9e9e9e';
  ctx.strokeStyle = '#8d6e00'; ctx.lineWidth = 1.5 * px;
  ctx.beginPath(); ctx.arc(e.b.x, e.b.y, 5 * px, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  ctx.restore();
}

// Forces view: arrows from the middle of every moving thing. Lengths are compared with the thing's
// own weight (the red gravity arrow is always the same length), so kids can see "water pushes up as
// hard as gravity pulls down" or "the rocket is stronger than gravity".
export const FORCE_COLORS = { gravity: '#e53935', water: '#1e88e5', rocket: '#fb8c00', wind: '#78909c', magnet: '#8e24aa', speed: '#43a047' };
function drawForces(ctx, physics, px) {
  const g = -physics.world.getGravity().y;
  const UNIT = 1.2; // metres of arrow for a force equal to the object's weight
  for (const b of physics.order) {
    const m = b.getMass();
    if (!b.isDynamic() || !m) continue;
    const c = b.getWorldCenter(), weight = m * 10;
    const arrows = [];
    if (g > 0) arrows.push(['gravity', { x: 0, y: -UNIT }]);
    const log = physics.forceLog.get(b);
    for (const k of ['water', 'rocket', 'wind', 'magnet']) {
      const f = log?.[k];
      if (f) arrows.push([k, { x: (f.x / weight) * UNIT, y: (f.y / weight) * UNIT }]);
    }
    const v = b.getLinearVelocity();
    arrows.push(['speed', { x: v.x * 0.25, y: v.y * 0.25 }]);
    for (const [k, d] of arrows) arrow(ctx, c, d, FORCE_COLORS[k], px);
  }
}

function arrow(ctx, from, d, color, px) {
  let len = Math.hypot(d.x, d.y);
  if (len < 0.08) return;
  const max = 4;
  if (len > max) { d = { x: (d.x / len) * max, y: (d.y / len) * max }; len = max; }
  const ux = d.x / len, uy = d.y / len, to = { x: from.x + d.x, y: from.y + d.y }, head = Math.min(0.3, len * 0.4);
  ctx.save();
  ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = 4 * px; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(from.x, from.y); ctx.lineTo(to.x - ux * head * 0.8, to.y - uy * head * 0.8); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(to.x, to.y);
  ctx.lineTo(to.x - ux * head - uy * head * 0.55, to.y - uy * head + ux * head * 0.55);
  ctx.lineTo(to.x - ux * head + uy * head * 0.55, to.y - uy * head - ux * head * 0.55);
  ctx.closePath(); ctx.fill();
  ctx.restore();
}

// Little extras that show what something is made of (inside the shape, in its own coordinates).
function materialDetail(ctx, material, r, px) {
  if (!['glass', 'metal', 'magnet', 'sticky', 'rubber'].includes(material)) return;
  ctx.save();
  ctx.lineCap = 'round';
  const cx = r.x + r.w / 2, cy = r.y + r.h / 2, s = Math.min(r.w, r.h);
  if (material === 'glass') {          // shine
    ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 3 * px;
    ctx.beginPath(); ctx.moveTo(cx - s * 0.25, cy + s * 0.05); ctx.lineTo(cx - s * 0.05, cy + s * 0.28); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(cx - s * 0.08, cy - s * 0.02); ctx.lineTo(cx + s * 0.05, cy + s * 0.12); ctx.stroke();
  } else if (material === 'metal') {   // bolts in the corners
    ctx.fillStyle = 'rgba(55,71,79,0.7)';
    for (const [fx, fy] of [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]]) {
      ctx.beginPath(); ctx.arc(r.x + r.w * fx, r.y + r.h * fy, Math.max(2.5 * px, s * 0.06), 0, Math.PI * 2); ctx.fill();
    }
  } else if (material === 'magnet') {  // north/south halves
    ctx.fillStyle = 'rgba(30,136,229,0.85)';
    ctx.beginPath(); ctx.rect(r.x + r.w * 0.5, r.y + r.h * 0.2, r.w * 0.3, r.h * 0.6); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.beginPath(); ctx.rect(r.x + r.w * 0.2, r.y + r.h * 0.2, r.w * 0.3, r.h * 0.6); ctx.fill();
  } else if (material === 'sticky') {  // drips
    ctx.fillStyle = 'rgba(255,143,0,0.9)';
    for (const fx of [0.3, 0.55, 0.75]) {
      ctx.beginPath(); ctx.ellipse(r.x + r.w * fx, r.y + s * 0.08, s * 0.06, s * (0.1 + fx * 0.1), 0, 0, Math.PI * 2); ctx.fill();
    }
  } else if (material === 'rubber') {  // tread lines
    ctx.strokeStyle = 'rgba(255,255,255,0.25)'; ctx.lineWidth = 3 * px;
    for (const f of [0.3, 0.5, 0.7]) { ctx.beginPath(); ctx.moveTo(r.x + r.w * f, r.y + r.h * 0.2); ctx.lineTo(r.x + r.w * f, r.y + r.h * 0.8); ctx.stroke(); }
  }
  ctx.restore();
}

// Wind zone: pale area with streaks drifting in the wind direction.
function drawWind(ctx, sb, px, state) {
  const x0 = sb.x - sb.w / 2, y0 = sb.y - sb.h / 2;
  const d = { right: [1, 0], left: [-1, 0], up: [0, 1], down: [0, -1] }[sb.dir] || [1, 0];
  ctx.save();
  ctx.fillStyle = 'rgba(176,190,197,0.18)';
  ctx.fillRect(x0, y0, sb.w, sb.h);
  ctx.strokeStyle = state.selectedId === sb.id && state.mode === 'edit' ? '#1a1a2e' : 'rgba(120,144,156,0.7)';
  ctx.lineWidth = 2 * px; ctx.setLineDash([6 * px, 6 * px]);
  ctx.strokeRect(x0, y0, sb.w, sb.h); ctx.setLineDash([]);
  ctx.beginPath(); ctx.rect(x0, y0, sb.w, sb.h); ctx.clip();
  ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 3 * px; ctx.lineCap = 'round';
  const along = d[0] ? sb.w : sb.h, across = d[0] ? sb.h : sb.w;
  const lanes = Math.max(2, Math.round(across / 0.8)), t = state.time * 3;
  for (let i = 0; i < lanes; i++) {
    for (let k = 0; k < Math.ceil(along / 2.5) + 1; k++) {
      const pos = ((k * 2.5 + t + i * 0.9) % (along + 2.5)) - 1.25;
      const off = (i + 0.5) * (across / lanes);
      const [ax, ay] = d[0] ? [d[0] > 0 ? x0 + pos : x0 + sb.w - pos, y0 + off] : [x0 + off, d[1] > 0 ? y0 + pos : y0 + sb.h - pos];
      ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(ax + d[0] * 0.8, ay + d[1] * 0.8); ctx.stroke();
    }
  }
  ctx.restore();
}

function drawPin(ctx, x, y, px) {
  ctx.fillStyle = '#e53935';
  ctx.strokeStyle = '#7f0000';
  ctx.lineWidth = 1.5 * px;
  ctx.beginPath(); ctx.arc(x, y, 6 * px, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
}

function drawJoint(ctx, j, px, state, physics) {
  const sj = j.getUserData();
  if (!sj) return;
  // a springy axle's pin rides with the wheel (anchor B), not with the car body
  const a = sj.spring > 0 && (sj.kind === 'hinge' || sj.kind === 'motor') ? j.getAnchorB() : j.getAnchorA(), b = j.getAnchorB();
  ctx.lineCap = 'round';

  if (state.mode === 'edit' && state.selectedJointId === sj.id) {
    ctx.fillStyle = 'rgba(77,150,255,0.35)';
    const ends = sj.kind === 'glue' ? [physics.anchorPoint(sj.a, sj.la) || a, physics.anchorPoint(sj.b, sj.lb) || a]
      : (sj.kind === 'spring' || sj.kind === 'rope' || sj.kind === 'pulley') ? [a, b] : [a];
    for (const q of ends) { ctx.beginPath(); ctx.arc(q.x, q.y, 20 * px, 0, Math.PI * 2); ctx.fill(); }
  }

  if (sj.breakable) ctx.setLineDash([6 * px, 4 * px]);
  switch (sj.kind) {
    case 'hinge':
      // a ragdoll's joints are small dots while building and hidden while it plays
      if (sj.quiet) { if (state.mode === 'edit') { ctx.fillStyle = 'rgba(38,50,56,0.55)'; ctx.beginPath(); ctx.arc(a.x, a.y, 2.5 * px, 0, Math.PI * 2); ctx.fill(); } break; }
      ring(ctx, a, 7 * px, '#ffffff', '#263238', px); break;
    case 'motor': {
      ring(ctx, a, 8 * px, '#ffb300', '#5d4037', px);
      // little arrow showing spin direction
      const r = 14 * px, cw = (sj.speed ?? -6) < 0;
      ctx.strokeStyle = '#5d4037'; ctx.lineWidth = 2.5 * px;
      const s0 = 0.3, s1 = Math.PI * 1.4;
      ctx.beginPath(); ctx.arc(a.x, a.y, r, s0, s1); ctx.stroke();
      const end = cw ? s0 : s1;
      const ex = a.x + r * Math.cos(end), ey = a.y + r * Math.sin(end);
      const dir = cw ? -1 : 1; // tangent direction
      const tx = -Math.sin(end) * dir, ty = Math.cos(end) * dir;
      const nx = Math.cos(end), ny = Math.sin(end);
      ctx.fillStyle = '#5d4037';
      ctx.beginPath();
      ctx.moveTo(ex + tx * 6 * px, ey + ty * 6 * px);
      ctx.lineTo(ex + nx * 4 * px, ey + ny * 4 * px);
      ctx.lineTo(ex - nx * 4 * px, ey - ny * 4 * px);
      ctx.fill();
      break;
    }
    case 'glue': {
      if (sj.quiet) break; // glue inside a ready-made vehicle isn't drawn
      // a purple glue stick between the two spots that were tapped
      const pa = physics.anchorPoint(sj.a, sj.la) || a, pb = physics.anchorPoint(sj.b, sj.lb) || a;
      if (Math.hypot(pa.x - pb.x, pa.y - pb.y) > 0.05) {
        ctx.strokeStyle = '#ab47bc'; ctx.lineWidth = 5 * px;
        ctx.beginPath(); ctx.moveTo(pa.x, pa.y); ctx.lineTo(pb.x, pb.y); ctx.stroke();
      }
      ctx.fillStyle = '#ab47bc'; ctx.strokeStyle = '#4a148c'; ctx.lineWidth = 1.5 * px;
      for (const q of [pa, pb]) { ctx.beginPath(); ctx.rect(q.x - 5 * px, q.y - 5 * px, 10 * px, 10 * px); ctx.fill(); ctx.stroke(); }
      break;
    }
    case 'spring':
      zigzag(ctx, a, b, px); dot(ctx, a, px); dot(ctx, b, px); break;
    case 'sticky':
      ctx.fillStyle = 'rgba(255, 179, 0, 0.85)';
      ctx.beginPath(); ctx.arc(a.x, a.y, 6 * px, 0, Math.PI * 2); ctx.fill();
      break;
    case 'rope':
      ctx.strokeStyle = '#6d4c41'; ctx.lineWidth = 3 * px;
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      dot(ctx, a, px); dot(ctx, b, px); break;
    case 'pulley': {
      // rope from each thing up over the wheel; the wheel hangs from a little bracket
      const gA = j.getGroundAnchorA(), gB = j.getGroundAnchorB(), w = sj.p, r = sj.r ?? 0.35;
      ctx.strokeStyle = '#6d4c41'; ctx.lineWidth = 3 * px;
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(gA.x, gA.y);
      ctx.arc(w.x, w.y, r, gA.x < w.x ? Math.PI : 0, gA.x < w.x ? 0 : Math.PI, gA.x >= w.x);
      ctx.lineTo(b.x, b.y); ctx.stroke();
      ctx.strokeStyle = '#455a64'; ctx.lineWidth = 3 * px;
      ctx.beginPath(); ctx.moveTo(w.x, w.y); ctx.lineTo(w.x, w.y + r + 0.35); ctx.stroke();
      ring(ctx, w, r, '#cfd8dc', '#455a64', px);
      dot(ctx, a, px); dot(ctx, b, px);
      break;
    }
  }
  ctx.setLineDash([]);
}

function ring(ctx, p, r, fill, stroke, px) {
  ctx.fillStyle = fill; ctx.strokeStyle = stroke; ctx.lineWidth = 2 * px;
  ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  ctx.fillStyle = stroke;
  ctx.beginPath(); ctx.arc(p.x, p.y, r * 0.3, 0, Math.PI * 2); ctx.fill();
}

function dot(ctx, p, px) {
  ctx.fillStyle = '#37474f';
  ctx.beginPath(); ctx.arc(p.x, p.y, 3.5 * px, 0, Math.PI * 2); ctx.fill();
}

function zigzag(ctx, a, b, px) {
  const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1e-6;
  const ux = dx / len, uy = dy / len, nx = -uy, ny = ux;
  const n = 12, amp = 7 * px;
  ctx.strokeStyle = '#00897b'; ctx.lineWidth = 2.5 * px;
  ctx.beginPath(); ctx.moveTo(a.x, a.y);
  for (let i = 1; i < n; i++) {
    const t = i / n, side = i % 2 ? 1 : -1;
    ctx.lineTo(a.x + dx * t + nx * amp * side, a.y + dy * t + ny * amp * side);
  }
  ctx.lineTo(b.x, b.y); ctx.stroke();
}

function drawPreview(ctx, pv, px) {
  ctx.save();
  ctx.globalAlpha = 0.6;
  ctx.fillStyle = pv.color || '#999';
  ctx.strokeStyle = '#263238';
  ctx.lineWidth = 2 * px;
  ctx.setLineDash([6 * px, 5 * px]);
  ctx.lineCap = 'round';
  if (pv.kind === 'circle') {
    ctx.beginPath(); ctx.arc(pv.x, pv.y, pv.r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  } else if (pv.kind === 'box') {
    ctx.beginPath(); ctx.rect(pv.x - pv.w / 2, pv.y - pv.h / 2, pv.w, pv.h); ctx.fill(); ctx.stroke();
  } else if (pv.kind === 'line' && pv.points.length) {
    ctx.setLineDash([]);
    ctx.strokeStyle = pv.color; ctx.lineWidth = 0.22;
    ctx.beginPath(); ctx.moveTo(pv.points[0].x, pv.points[0].y);
    for (const p of pv.points) ctx.lineTo(p.x, p.y);
    ctx.stroke();
  } else if (pv.kind === 'area') {
    ctx.fillStyle = pv.color;
    ctx.beginPath(); ctx.rect(pv.x - pv.w / 2, pv.y - pv.h / 2, pv.w, pv.h); ctx.fill(); ctx.stroke();
  } else if (pv.kind === 'stroke' && pv.points.length) {
    ctx.setLineDash([]);
    ctx.fillStyle = pv.color;
    ctx.beginPath(); ctx.moveTo(pv.points[0].x, pv.points[0].y);
    for (const p of pv.points) ctx.lineTo(p.x, p.y);
    ctx.closePath(); ctx.fill(); ctx.stroke();
  } else if (pv.kind === 'part') {
    ctx.setLineDash([]);
    for (const b of pv.bodies) {
      ctx.save();
      ctx.translate(b.x, b.y); ctx.rotate(b.angle || 0);
      ctx.fillStyle = b.color; ctx.beginPath();
      if (b.kind === 'circle') ctx.arc(0, 0, b.r, 0, Math.PI * 2);
      else if (b.points) b.points.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
      else ctx.rect(-b.w / 2, -b.h / 2, b.w, b.h);
      ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.restore();
    }
  } else if (pv.kind === 'link') {
    ctx.beginPath(); ctx.moveTo(pv.a.x, pv.a.y); ctx.lineTo(pv.b.x, pv.b.y); ctx.stroke();
  } else if (pv.kind === 'pulleyWheel') {
    ctx.setLineDash([]);
    ring(ctx, pv.p, pv.r, 'rgba(207,216,220,.8)', '#455a64', px);
  } else if (pv.kind === 'pinDrag') {
    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(77,150,255,0.35)';
    ctx.beginPath(); ctx.arc(pv.p.x, pv.p.y, 18 * px, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.strokeStyle = '#263238'; ctx.lineWidth = 2.5 * px;
    ctx.beginPath(); ctx.arc(pv.p.x, pv.p.y, 7 * px, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  } else if (pv.kind === 'rod') {
    ctx.setLineDash([]);
    ctx.globalAlpha = 0.7; ctx.strokeStyle = pv.color; ctx.lineWidth = 0.3;
    ctx.beginPath(); ctx.moveTo(pv.a.x, pv.a.y); ctx.lineTo(pv.b.x, pv.b.y); ctx.stroke();
    ctx.globalAlpha = 1;
    // show which ends will be pinned
    for (const [q, on] of [[pv.a, pv.pinA], [pv.b, pv.pinB]]) {
      ctx.fillStyle = on ? '#ffffff' : 'rgba(255,255,255,0.5)'; ctx.strokeStyle = on ? '#263238' : '#90a4ae'; ctx.lineWidth = 2 * px;
      ctx.beginPath(); ctx.arc(q.x, q.y, (on ? 7 : 5) * px, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
  }
  ctx.restore();
}
