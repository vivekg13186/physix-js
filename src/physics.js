// PhysicsAdapter: the only file that knows about Planck.js.
// Builds a Planck world from the scene model, runs the extra "toy" forces
// (rockets, water, breakable joints) and answers hit-test questions.
import {
  World, Circle, Box, Chain, Polygon,
  RevoluteJoint, WeldJoint, DistanceJoint, RopeJoint, MouseJoint,
} from 'planck';
import { MATERIALS } from './scene.js';
import { triangulate, signedArea, centroid } from './geometry.js';

export const MOTOR_TORQUE = 600;
export const SENSOR_KINDS = new Set(['water', 'goal', 'star', 'button']);
const WATER_DENSITY = 1.2;  // a bit denser than "Normal", so normal stuff just floats
const BREAK_FORCE = { glue: 140, rope: 110, spring: 140, hinge: 180, motor: 220 };
export const rocketForce = (mass) => 15 * mass; // 1.5× its own weight: enough to lift off

export class Physics {
  constructor() {
    this.world = null;
    this.scene = null;
    this.anchor = null;      // static body used for "pinned to the background"
    this.bodies = new Map(); // scene id -> planck body
    this.order = [];         // planck bodies in scene order (last = drawn on top)
    this.mouseJoint = null;
    this.jointed = new Set(); // ids of bodies held by a pin, motor or glue
    // event hooks, set by the app
    this.onImpact = null;    // (speedChange m/s, bodyA, bodyB)
    this.onSensor = null;    // (sensor scene body, other planck body) when something enters water/goal/star
    this.onBreak = null;     // (scene joint, world point)
    this.onButton = null;    // (button scene body) when it gets pressed
    // "when → then" logic, reset on every build:
    this.jointsById = new Map(); // scene joint id -> planck joint
    this.off = new Set();        // motors/rockets that are switched off
    this.flipped = new Set();    // motors/rockets running the other way
    this.pressCount = new Map(); // button id -> how many things are touching it
    this.forceLog = new Map();   // planck body -> { rocket: {x,y}, water: {x,y} } from the last step
  }
  logForce(b, kind, f) {
    let e = this.forceLog.get(b);
    if (!e) { e = { rocket: { x: 0, y: 0 }, water: { x: 0, y: 0 } }; this.forceLog.set(b, e); }
    e[kind].x += f.x; e[kind].y += f.y;
  }

  build(scene) {
    this.scene = scene;
    scene.thrusters ||= [];
    scene.wires ||= [];
    this.jointsById.clear();
    this.off.clear();
    this.flipped.clear();
    this.pressCount.clear();
    this.world = new World({ gravity: { x: 0, y: scene.gravity ? -10 : 0 } });
    this.anchor = this.world.createBody();
    this.bodies.clear();
    this.order = [];
    this.mouseJoint = null;

    // Report each new collision once, with how hard it hit; report sensor entries.
    const fresh = new WeakSet();
    this.world.on('begin-contact', (c) => {
      const fA = c.getFixtureA(), fB = c.getFixtureB();
      if (fA.isSensor() || fB.isSensor()) {
        const sensor = fA.isSensor() ? fA : fB, other = sensor === fA ? fB : fA;
        if (!other.isSensor() && other.getBody().isDynamic()) {
          const sb = sensor.getBody().getUserData();
          if (sb?.kind === 'button') this.buttonTouched(sb, +1);
          this.onSensor?.(sb, other.getBody());
        }
        return;
      }
      fresh.add(c);
    });
    this.world.on('end-contact', (c) => {
      const fA = c.getFixtureA(), fB = c.getFixtureB();
      if (fA.isSensor() === fB.isSensor()) return;
      const sensor = fA.isSensor() ? fA : fB, other = sensor === fA ? fB : fA;
      const sb = sensor.getBody().getUserData();
      if (sb?.kind === 'button' && other.getBody().isDynamic()) this.buttonTouched(sb, -1);
    });
    this.world.on('post-solve', (c, imp) => {
      if (!fresh.has(c) || !this.onImpact) return;
      fresh.delete(c);
      const n = Math.max(imp.normalImpulses[0] || 0, imp.normalImpulses[1] || 0);
      const A = c.getFixtureA().getBody(), B = c.getFixtureB().getBody();
      const mA = A.getMass(), mB = B.getMass();
      const m = mA && mB ? Math.min(mA, mB) : (mA || mB);
      if (m) this.onImpact(n / m, A, B);
    });

    for (const sb of scene.bodies) {
      const sensor = SENSOR_KINDS.has(sb.kind);
      const body = this.world.createBody({
        type: sb.fixed || sensor ? 'static' : 'dynamic',
        position: { x: sb.x, y: sb.y },
        angle: sb.angle || 0,
      });
      const m = MATERIALS[sb.material] || MATERIALS.normal;
      const fx = { density: m.density, friction: m.friction, restitution: m.restitution };
      switch (sb.kind) {
        case 'circle': body.createFixture({ shape: new Circle(sb.r), ...fx }); break;
        case 'box': body.createFixture({ shape: new Box(sb.w / 2, sb.h / 2), ...fx }); break;
        case 'poly':
          for (const t of triangulate(sb.points)) {
            try { body.createFixture({ shape: new Polygon(t), ...fx }); } catch { /* skip a bad sliver */ }
          }
          break;
        case 'line':
        case 'ground': body.createFixture({ shape: new Chain(sb.points, false), ...fx }); break;
        case 'water':
        case 'goal': body.createFixture({ shape: new Box(sb.w / 2, sb.h / 2), isSensor: true }); break;
        case 'star': body.createFixture({ shape: new Circle(0.45), isSensor: true }); break;
        case 'button': body.createFixture({ shape: new Box(0.6, 0.25, { x: 0, y: 0.05 }), isSensor: true }); break;
      }
      body.setUserData(sb);
      this.bodies.set(sb.id, body);
      this.order.push(body);
    }

    // wheels and pinned things don't get faces (ropes and springs are fine)
    this.jointed = new Set(scene.joints.filter((j) => j.kind === 'hinge' || j.kind === 'motor' || j.kind === 'glue')
      .flatMap((j) => [j.a, j.b]).filter(Boolean));
    for (const sj of scene.joints) {
      try { this.createJoint(sj); } catch (e) { console.warn('Skipping joint', sj, e); }
    }

    // things wired to a "start" button wait until it is pressed
    for (const w of scene.wires) {
      const btn = this.bodies.get(w.from)?.getUserData();
      if (btn?.kind === 'button' && (btn.action ?? 'start') === 'start') this.off.add(w.to);
    }
    for (const id of this.jointsById.keys()) this.refreshMotor(id);
  }

  // ---------- "when → then" ----------
  buttonTouched(sb, delta) {
    const n = Math.max(0, (this.pressCount.get(sb.id) || 0) + delta);
    this.pressCount.set(sb.id, n);
    if (delta > 0 && n === 1) this.press(sb);
  }

  press(sb) {
    const action = sb.action ?? 'start';
    for (const w of this.scene.wires) {
      if (w.from !== sb.id) continue;
      if (action === 'start') this.off.delete(w.to);
      else if (action === 'stop') this.off.add(w.to);
      else if (action === 'flip') this.flipped.has(w.to) ? this.flipped.delete(w.to) : this.flipped.add(w.to);
      this.refreshMotor(w.to);
    }
    this.onButton?.(sb);
  }

  isPressed(id) { return (this.pressCount.get(id) || 0) > 0; }
  isOn(id) { return !this.off.has(id); }

  refreshMotor(id) {
    const j = this.jointsById.get(id), sj = j?.getUserData();
    if (!sj || sj.kind !== 'motor') return;
    j.enableMotor(!this.off.has(id));
    j.setMotorSpeed((sj.speed ?? -6) * (this.flipped.has(id) ? -1 : 1));
    j.getBodyA().setAwake(true); j.getBodyB().setAwake(true);
  }

  // Where a wire ends: the motor's pin or the rocket.
  wireEnds(w) {
    const btn = this.bodies.get(w.from);
    if (!btn) return null;
    let to = null;
    const j = this.jointsById.get(w.to);
    if (j) to = j.getAnchorA();
    else {
      const t = this.scene.thrusters.find((x) => x.id === w.to);
      const r = t && this.rocketPose(t);
      if (r) to = r.p;
    }
    return to ? { a: btn.getPosition(), b: to } : null;
  }

  wireAt(p, tol) {
    let best = null, bestD = tol;
    for (const w of this.scene.wires) {
      if (w.locked) continue;
      const e = this.wireEnds(w);
      if (!e) continue;
      const d = distToSegment(p, e.a, e.b);
      if (d < bestD) { best = w; bestD = d; }
    }
    return best;
  }

  activeRockets() { return this.scene.thrusters.filter((t) => this.isOn(t.id) && this.bodies.has(t.body)).length; }

  // World position of a joint anchor stored in the scene.
  anchorPoint(bodyId, local) {
    if (!bodyId) return { x: local.x, y: local.y };
    const b = this.bodies.get(bodyId);
    return b ? b.getWorldPoint(local) : null;
  }

  createJoint(sj) {
    const A = sj.a ? this.bodies.get(sj.a) : this.anchor;
    const B = sj.b ? this.bodies.get(sj.b) : this.anchor;
    if (!A || !B || A === B) return;
    const pA = this.anchorPoint(sj.a, sj.la);
    const pB = this.anchorPoint(sj.b, sj.lb);
    let j;
    switch (sj.kind) {
      case 'hinge':
        j = new RevoluteJoint({}, A, B, pA); break;
      case 'motor':
        j = new RevoluteJoint({ enableMotor: true, motorSpeed: sj.speed ?? -6, maxMotorTorque: MOTOR_TORQUE }, A, B, pA); break;
      case 'glue':
        j = new WeldJoint({}, A, B, pA); break;
      case 'spring':
        j = new DistanceJoint({ frequencyHz: 2.5, dampingRatio: 0.15, collideConnected: true }, A, B, pA, pB); break;
      case 'rope': {
        const len = Math.hypot(pA.x - pB.x, pA.y - pB.y);
        j = new RopeJoint({
          bodyA: A, bodyB: B, collideConnected: true,
          localAnchorA: A.getLocalPoint(pA), localAnchorB: B.getLocalPoint(pB), maxLength: len,
        });
        break;
      }
      default: return;
    }
    j.setUserData(sj);
    this.world.createJoint(j);
    this.jointsById.set(sj.id, j);
  }

  setGravity(on) { this.world.setGravity({ x: 0, y: on ? -10 : 0 }); }

  step(dt) {
    this.forceLog.clear();
    // remember where everything was, so drawing can glide smoothly between physics steps
    for (const b of this.order) {
      if (!b.isDynamic()) continue;
      const p = b.getPosition();
      b.prevPose = { x: p.x, y: p.y, a: b.getAngle() };
    }
    this.applyRockets();
    this.applyWater();
    this.world.step(dt, 8, 3);
    this.checkBreaks(dt);
    this.removeLost();
  }

  // Run `fn` (drawing, camera) with every moving body shown `alpha` of the way between its previous
  // and current physics step. Screens redraw at 60–144 Hz but physics ticks at a steady 60 Hz;
  // without this, moving things (and a following camera) judder and look blurry.
  withSmoothPoses(alpha, fn) {
    const saved = [];
    if (alpha < 1) {
      for (const b of this.order) {
        const pr = b.prevPose;
        if (!pr || !b.isDynamic()) continue;
        const xf = b.m_xf, sw = b.m_sweep;
        saved.push([b, xf.p.x, xf.p.y, xf.q.s, xf.q.c, sw.a]);
        const a = pr.a + (sw.a - pr.a) * alpha;
        xf.p.x = pr.x + (xf.p.x - pr.x) * alpha;
        xf.p.y = pr.y + (xf.p.y - pr.y) * alpha;
        xf.q.s = Math.sin(a); xf.q.c = Math.cos(a);
        sw.a = a;
      }
    }
    try { fn(); } finally {
      for (const [b, x, y, s, c, a] of saved) {
        const xf = b.m_xf;
        xf.p.x = x; xf.p.y = y; xf.q.s = s; xf.q.c = c; b.m_sweep.a = a;
      }
    }
  }

  // ---------- toys ----------
  rocketPose(t) {
    const b = this.bodies.get(t.body);
    if (!b) return null;
    return { body: b, p: b.getWorldPoint(t.local), d: b.getWorldVector(t.dir) };
  }

  applyRockets() {
    for (const t of this.scene.thrusters) {
      const r = this.rocketPose(t);
      if (!r || !r.body.isDynamic() || this.off.has(t.id)) continue;
      const f = rocketForce(r.body.getMass()) * (t.power ?? 1) * (this.flipped.has(t.id) ? -1 : 1);
      r.body.applyForce({ x: r.d.x * f, y: r.d.y * f }, r.p, true);
      this.logForce(r.body, 'rocket', { x: r.d.x * f, y: r.d.y * f });
    }
  }

  // Buoyancy + drag. Each shape's outline is clipped against the water box; the part underwater
  // pushes up at its own centre, which is what makes boats float level and turn upright again.
  applyWater() {
    const waters = this.order.filter((b) => b.getUserData()?.kind === 'water').map((b) => b.getUserData());
    if (!waters.length) return;
    const g = -this.world.getGravity().y;
    for (const b of this.order) {
      if (!b.isDynamic()) continue;
      const polys = [];
      for (let f = b.getFixtureList(); f; f = f.getNext()) if (!f.isSensor()) polys.push(fixtureOutline(b, f));
      let totalArea = 0;
      for (const ws of waters) {
        const x0 = ws.x - ws.w / 2, x1 = ws.x + ws.w / 2, y0 = ws.y - ws.h / 2, y1 = ws.y + ws.h / 2;
        for (const poly of polys) {
          const wet = clipToRect(poly, x0, y0, x1, y1);
          if (wet.length < 3) continue;
          const A = Math.abs(signedArea(wet));
          if (A < 1e-6) continue;
          const c = centroid(wet);
          totalArea += A;
          if (g > 0) { b.applyForce({ x: 0, y: WATER_DENSITY * A * g }, c, true); this.logForce(b, 'water', { x: 0, y: WATER_DENSITY * A * g }); }
          // drag acts on the middle of the body, so a rocket doesn't flip boats over
          const v = b.getLinearVelocity(), k = 1.6 * WATER_DENSITY * A;
          b.applyForceToCenter({ x: -v.x * k, y: -v.y * k }, true);
          this.logForce(b, 'water', { x: -v.x * k, y: -v.y * k });
        }
      }
      if (totalArea) b.applyTorque(-b.getAngularVelocity() * Math.min(1, totalArea) * 0.8, true);
    }
  }

  checkBreaks(dt) {
    for (let j = this.world.getJointList(); j;) {
      const next = j.getNext();
      const sj = j.getUserData();
      if (sj?.breakable) {
        const f = j.getReactionForce(1 / dt);
        if (Math.hypot(f.x, f.y) > (BREAK_FORCE[sj.kind] ?? 150)) {
          const at = j.getAnchorA();
          const point = { x: at.x, y: at.y };
          this.world.destroyJoint(j);
          this.onBreak?.(sj, point);
        }
      }
      j = next;
    }
  }

  // Things that fell off the edge of the world are removed (until Stop) so they don't cost time.
  removeLost() {
    for (let i = this.order.length - 1; i >= 0; i--) {
      const b = this.order[i];
      if (!b.isDynamic() || b.getPosition().y > -60) continue;
      if (this.mouseJoint && this.mouseJoint.getBodyB() === b) this.mouseJoint = null;
      this.world.destroyBody(b);
      this.order.splice(i, 1);
      this.bodies.delete(b.getUserData().id);
    }
  }

  // ---------- hit testing ----------
  // Bodies under a world point, top-most first. `tol` is in metres (for thin lines).
  bodiesAt(p, tol = 0.15) {
    const hits = [];
    for (let i = this.order.length - 1; i >= 0; i--) {
      const body = this.order[i];
      for (let f = body.getFixtureList(); f; f = f.getNext()) {
        const shape = f.getShape();
        if (shape.getType() === 'chain') {
          const v = shape.m_vertices;
          let hit = false;
          for (let k = 0; k < shape.m_count - 1 && !hit; k++) {
            const a = body.getWorldPoint(v[k]), b = body.getWorldPoint(v[k + 1]);
            hit = distToSegment(p, a, b) < tol;
          }
          if (hit) { hits.push(body); break; }
        } else if (f.testPoint(p)) { hits.push(body); break; }
      }
    }
    // solid things first, water/goal/star areas last
    return hits.sort((a, b) => SENSOR_KINDS.has(a.getUserData()?.kind) - SENSOR_KINDS.has(b.getUserData()?.kind));
  }

  // Joint near a world point (for the eraser / motor flip).
  jointAt(p, tol) {
    let best = null, bestD = tol;
    for (let j = this.world.getJointList(); j; j = j.getNext()) {
      const sj = j.getUserData();
      if (!sj || sj.locked) continue;
      let a = j.getAnchorA(), b = j.getAnchorB();
      if (sj.kind === 'glue') { a = this.anchorPoint(sj.a, sj.la) || a; b = this.anchorPoint(sj.b, sj.lb) || a; }
      const d = (sj.kind === 'spring' || sj.kind === 'rope' || sj.kind === 'glue') ? distToSegment(p, a, b) : Math.hypot(p.x - a.x, p.y - a.y);
      if (d < bestD) { best = j; bestD = d; }
    }
    return best;
  }

  // Rocket near a world point.
  rocketAt(p, tol) {
    let best = null, bestD = tol;
    for (const t of this.scene.thrusters) {
      const r = this.rocketPose(t);
      if (!r) continue;
      const d = Math.hypot(p.x - r.p.x, p.y - r.p.y);
      if (d < bestD) { best = t; bestD = d; }
    }
    return best;
  }

  // ---------- grabbing while running ----------
  grab(body, p) {
    this.release();
    if (body.isStatic()) return;
    body.setAwake(true);
    this.mouseJoint = this.world.createJoint(new MouseJoint(
      { maxForce: 300 * body.getMass() + 50, frequencyHz: 5, dampingRatio: 0.7 }, this.anchor, body, p));
  }
  drag(p) { if (this.mouseJoint) this.mouseJoint.setTarget(p); }
  release() {
    if (this.mouseJoint) { this.world.destroyJoint(this.mouseJoint); this.mouseJoint = null; }
  }
}

// World-space outline of a fixture (circles become 16-sided polygons).
function fixtureOutline(body, f) {
  const shape = f.getShape();
  if (shape.getType() === 'circle') {
    const c = body.getWorldPoint(shape.m_p), r = shape.m_radius, out = [];
    for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2; out.push({ x: c.x + r * Math.cos(a), y: c.y + r * Math.sin(a) }); }
    return out;
  }
  if (shape.getType() === 'polygon') {
    const out = [];
    for (let i = 0; i < shape.m_count; i++) { const w = body.getWorldPoint(shape.m_vertices[i]); out.push({ x: w.x, y: w.y }); }
    return out;
  }
  return [];
}

// Sutherland–Hodgman: keep the part of a polygon inside an axis-aligned box.
function clipToRect(poly, x0, y0, x1, y1) {
  const edges = [
    [(p) => p.x >= x0, (a, b) => lerpAt(a, b, (x0 - a.x) / (b.x - a.x))],
    [(p) => p.x <= x1, (a, b) => lerpAt(a, b, (x1 - a.x) / (b.x - a.x))],
    [(p) => p.y >= y0, (a, b) => lerpAt(a, b, (y0 - a.y) / (b.y - a.y))],
    [(p) => p.y <= y1, (a, b) => lerpAt(a, b, (y1 - a.y) / (b.y - a.y))],
  ];
  let out = poly;
  for (const [inside, cut] of edges) {
    const input = out;
    out = [];
    for (let i = 0; i < input.length; i++) {
      const cur = input[i], prev = input[(i + input.length - 1) % input.length];
      if (inside(cur)) {
        if (!inside(prev)) out.push(cut(prev, cur));
        out.push(cur);
      } else if (inside(prev)) out.push(cut(prev, cur));
    }
    if (!out.length) break;
  }
  return out;
}
const lerpAt = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

export function distToSegment(p, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  let t = len2 ? ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}
