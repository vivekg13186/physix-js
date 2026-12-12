// PhysicsAdapter: the only file that knows about Planck.js.
// Builds a Planck world from the scene model, runs the extra "toy" forces
// (rockets, water, breakable joints) and answers hit-test questions.
import {
  World, Circle, Box, Chain, Polygon,
  RevoluteJoint, WeldJoint, DistanceJoint, RopeJoint, MouseJoint, GearJoint, PulleyJoint, WheelJoint,
} from 'planck';
import { MATERIALS, WIND_DIRS, GEAR_PITCH } from './scene.js';
import { triangulate, signedArea, centroid } from './geometry.js';

export const MOTOR_TORQUE = 600;
export const SPRING = { stiffness: 2.5, damping: 0.15 };
const ROD_GROUP = -30000;
const GEAR_GROUP = -30001; // gears never bump into each other: meshing gears are linked by a gear joint instead
const MESH_SLACK = 0.15;   // how far from a perfect fit two gears may sit and still mesh
const findRod = (scene, id) => scene.bodies.some((b) => b.id === id && b.rod);
export const SENSOR_KINDS = new Set(['water', 'goal', 'star', 'button', 'wind']);
export const WATER_DENSITY = 1.2;  // a bit denser than "Normal", so normal stuff just floats
export const BREAK_FORCE = { glue: 140, rope: 110, spring: 140, hinge: 180, motor: 220, pulley: 200 };
const SHATTER_SPEED = 7;      // glass breaks when it hits something this hard (m/s change)
const MAGNET_RANGE = 7;       // metres
const MAGNET_PULL = 45;       // pull at 1 m, as acceleration of the attracted thing (m/s²)
const WIND_SPEED = 6;         // m/s: wind pushes things until they move this fast with it
const WIND_GRIP = 1.5;        // how hard it pushes per metre of the object's size per m/s of difference
const MAX_STICKS = 150;
const mat = (b) => MATERIALS[b.getUserData()?.material] || MATERIALS.normal;
// A shape's own density, friction and bounciness (set in the Properties panel) win over its material's.
export const propsOf = (sb) => {
  const m = MATERIALS[sb.material] || MATERIALS.normal;
  return { density: sb.density ?? m.density, friction: sb.friction ?? m.friction, restitution: sb.restitution ?? m.restitution };
};
const densityOf = (b) => propsOf(b.getUserData() || {}).density;
const KEY_ORDER = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'];
const keyOrder = (k) => (KEY_ORDER.includes(k) ? KEY_ORDER.indexOf(k) : 10 + k.charCodeAt(0));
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
    this.keysDown = new Set();   // control keys held right now (keyboard or the on-screen buttons)
    this.forceLog = new Map();   // planck body -> { rocket, water, wind, magnet: {x,y} } from the last step
    this.onShatter = null;       // (world point) when glass breaks
    this.stickQueue = [];        // sticky contacts to turn into welds after the step
    this.shatterQueue = new Set();
    this.stuckPairs = new Set();
  }
  logForce(b, kind, f) {
    let e = this.forceLog.get(b);
    if (!e) { e = { rocket: { x: 0, y: 0 }, water: { x: 0, y: 0 }, wind: { x: 0, y: 0 }, magnet: { x: 0, y: 0 } }; this.forceLog.set(b, e); }
    e[kind].x += f.x; e[kind].y += f.y;
  }

  build(scene) {
    this.scene = scene;
    this.stickQueue = [];
    this.shatterQueue = new Set();
    this.stuckPairs = new Set();
    this.shardCount = 0;
    scene.thrusters ||= [];
    scene.wires ||= [];
    this.jointsById.clear();
    this.broken = new Set();       // scene joint ids that snapped during this run
    this.off.clear();
    this.flipped.clear();
    this.pressCount.clear();
    this.keysDown.clear();
    this.crashed = false;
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
      const A = fA.getBody(), B = fB.getBody();
      // 🪖 a driver's head touching the ground: "Driver down!" (hill climb)
      if (A.getUserData()?.head && !B.isDynamic()) this.crash(A.getUserData());
      else if (B.getUserData()?.head && !A.isDynamic()) this.crash(B.getUserData());
      if ((mat(A).sticky || mat(B).sticky) && (A.isDynamic() || B.isDynamic())) this.stickQueue.push(c);
    });
    // things that turn on the same pin/motor pass through each other (see passThrough below)
    this.passThrough = new Set();
    this.world.on('pre-solve', (c) => {
      if (!this.passThrough.size) return;
      const a = c.getFixtureA().getBody().getUserData()?.id, b = c.getFixtureB().getBody().getUserData()?.id;
      if (a && b && this.passThrough.has(a < b ? `${a}|${b}` : `${b}|${a}`)) c.setEnabled(false);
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
      if (!m) return;
      const dv = n / m;
      // glass breaks on a hard hit (using its own speed change)
      for (const g of [A, B]) {
        if (mat(g).fragile && g.isDynamic() && n / g.getMass() > SHATTER_SPEED) this.shatterQueue.add(g);
      }
      this.onImpact(dv, A, B);
    });

    // pieces that share a `noCollide` tag (e.g. a windmill's tower and blades) pass through each other
    const ghostIndex = new Map();
    for (const sb of scene.bodies) {
      const sensor = SENSOR_KINDS.has(sb.kind);
      const body = this.world.createBody({
        type: sb.fixed || sensor ? 'static' : 'dynamic',
        position: { x: sb.x, y: sb.y },
        angle: sb.angle || 0,
      });
      const m = MATERIALS[sb.material] || MATERIALS.normal;
      const own = propsOf(sb);
      const fx = { density: own.density, friction: own.friction, restitution: own.restitution };
      if (sb.noCollide) {
        if (!ghostIndex.has(sb.noCollide)) ghostIndex.set(sb.noCollide, -(ghostIndex.size + 1));
        fx.filterGroupIndex = ghostIndex.get(sb.noCollide);
      } else if (sb.rod) fx.filterGroupIndex = ROD_GROUP; // rods slide past each other, like bars on different layers
      else if (sb.gear) fx.filterGroupIndex = GEAR_GROUP;
      switch (sb.kind) {
        case 'circle': body.createFixture({ shape: new Circle(sb.gear ? sb.r + GEAR_PITCH / Math.PI * 0.8 : sb.r), ...fx }); break;
        case 'box': body.createFixture({ shape: new Box(sb.w / 2, sb.h / 2), ...fx }); break;
        case 'poly':
          for (const t of triangulate(sb.points)) {
            try { body.createFixture({ shape: new Polygon(t), ...fx }); } catch { /* skip a bad sliver */ }
          }
          break;
        case 'line':
        case 'ground': body.createFixture({ shape: new Chain(sb.points, false), ...fx }); break;
        case 'water':
        case 'wind':
        case 'goal': body.createFixture({ shape: new Box(sb.w / 2, sb.h / 2), isSensor: true }); break;
        case 'star': body.createFixture({ shape: new Circle(0.45), isSensor: true }); break;
        case 'button': body.createFixture({ shape: new Box(0.6, 0.25, { x: 0, y: 0.05 }), isSensor: true }); break;
      }
      body.setUserData(sb);
      if (body.isDynamic()) {
        if (sb.gravityScale != null) body.setGravityScale(sb.gravityScale);
        if (sb.vx || sb.vy) body.setLinearVelocity({ x: sb.vx || 0, y: sb.vy || 0 }); // starts moving when you press Play
      }
      this.bodies.set(sb.id, body);
      this.order.push(body);
    }

    // wheels and pinned things don't get faces (ropes and springs are fine)
    this.jointed = new Set(scene.joints.filter((j) => j.kind === 'hinge' || j.kind === 'motor' || j.kind === 'glue')
      .flatMap((j) => [j.a, j.b]).filter(Boolean));
    for (const sj of scene.joints) {
      try { this.createJoint(sj); } catch (e) { console.warn('Skipping joint', sj, e); }
    }
    this.meshGears();

    // A pin or motor lets its two shapes overlap. Shapes glued to either side count as part of that side,
    // so e.g. a windmill's glued-on second blade can turn past its tower instead of jamming against it.
    const parent = new Map();
    const find = (x) => { while (parent.has(x) && parent.get(x) !== x) x = parent.get(x); return x; };
    for (const j of scene.joints) if (j.kind === 'glue' && j.a && j.b) { parent.set(j.a, j.a); parent.set(j.b, j.b); }
    for (const j of scene.joints) if (j.kind === 'glue' && j.a && j.b) parent.set(find(j.a), find(j.b));
    const clusterOf = (id) => { const r = find(id); return [...parent.keys()].filter((k) => find(k) === r).concat(parent.has(id) ? [] : [id]); };
    for (const j of scene.joints) {
      if ((j.kind !== 'hinge' && j.kind !== 'motor') || !j.a || !j.b) continue;
      for (const x of clusterOf(j.a)) for (const y of clusterOf(j.b)) if (x !== y) this.passThrough.add(x < y ? `${x}|${y}` : `${y}|${x}`);
    }

    // 🦴 A rod passes through everything in its own linkage (the shapes joined to it by pins, and what they are
    // mounted on), so a coupler can swing over the base without catching on it. It still hits everything else.
    const links = new Map();
    const dyn = (id) => { const sb = scene.bodies.find((b) => b.id === id); return sb && !sb.fixed; };
    for (const j of scene.joints) {
      if ((j.kind !== 'hinge' && j.kind !== 'motor') || !j.a || !j.b) continue;
      for (const [x, y] of [[j.a, j.b], [j.b, j.a]]) { if (!links.has(x)) links.set(x, []); links.get(x).push(y); }
    }
    const seen = new Set();
    for (const sb of scene.bodies) {
      if (!sb.rod || seen.has(sb.id)) continue;
      const members = new Set([sb.id]), todo = [sb.id];
      while (todo.length && members.size < 80) {
        const id = todo.pop();
        for (const n of links.get(id) || []) {
          if (members.has(n)) continue;
          members.add(n);
          if (dyn(n)) todo.push(n); // don't wander through fixed things into other machines
        }
      }
      const list = [...members];
      for (const r of list) {
        if (!findRod(scene, r)) continue;
        seen.add(r);
        for (const o of list) if (o !== r) this.passThrough.add(r < o ? `${r}|${o}` : `${o}|${r}`);
      }
    }

    // things wired to a "start" button wait until it is pressed
    for (const w of scene.wires) {
      const btn = this.bodies.get(w.from)?.getUserData();
      if (btn?.kind === 'button' && (btn.action ?? 'start') === 'start') this.off.add(w.to);
    }
    // motors and rockets worked by keys wait for their key
    for (const c of this.controlled()) this.off.add(c.id);
    for (const id of this.jointsById.keys()) this.refreshMotor(id);
  }

  // ---------- ⌨️ keys: motors and rockets that a key works while it plays ----------
  // a motor has key (its own way) and keyBack (the other way); a rocket has key (and keyBack: push backwards)
  controlled() {
    const out = [];
    for (const j of this.scene.joints) if (j.kind === 'motor' && (j.key || j.keyBack) && this.jointsById.has(j.id)) out.push(j);
    for (const t of this.scene.thrusters) if ((t.key || t.keyBack) && this.bodies.has(t.body)) out.push(t);
    return out;
  }
  // the keys in this world, each with what it works (for the on-screen buttons)
  controlKeys() {
    const keys = new Set();
    for (const c of this.controlled()) for (const k of [c.key, c.keyBack]) if (k) keys.add(k);
    return [...keys].sort((a, b) => keyOrder(a) - keyOrder(b));
  }
  hasKey(k) { return this.controlled().some((c) => c.key === k || c.keyBack === k); }
  keyDown(k) {
    if (this.keysDown.has(k) || this.crashed) return;
    this.keysDown.add(k);
    for (const c of this.controlled()) {
      if ((c.keyMode || 'hold') !== 'toggle') continue;
      if (c.key === k) this.off.has(c.id) ? this.off.delete(c.id) : this.off.add(c.id);
      if (c.keyBack === k) {
        // the back key turns it on going the other way, or flips it while it runs
        if (this.off.has(c.id)) { this.off.delete(c.id); this.flipped.add(c.id); }
        else this.flipped.has(c.id) ? this.flipped.delete(c.id) : this.flipped.add(c.id);
      }
    }
    this.applyKeys();
  }
  keyUp(k) { if (this.keysDown.delete(k) && !this.crashed) this.applyKeys(); }
  // the driver is down: the keys stop working and the motors let go
  crash(sb) {
    if (this.crashed || !this.controlled().length) return;
    this.crashed = true;
    this.keysDown.clear();
    for (const c of this.controlled()) { this.off.add(c.id); this.flipped.delete(c.id); this.refreshMotor(c.id); }
    this.onCrash?.(sb);
  }
  // leaning: a keyed motor with `lean` also tips the thing it is on (nose up on → when the wheels drive forward,
  // nose down on ←), so a hill-climb car or bike can be balanced in the air
  applyLean() {
    if (this.crashed || !this.keysDown.size) return;
    for (const c of this.scene.joints) {
      if (c.kind !== 'motor' || !(c.lean > 0)) continue;
      const fwd = !!c.key && this.keysDown.has(c.key), back = !!c.keyBack && this.keysDown.has(c.keyBack);
      if (fwd === back) continue;
      const body = c.a && this.bodies.get(c.a);
      if (!body || !body.isDynamic()) continue;
      const turn = -Math.sign(c.speed ?? -6) || 1; // the way the body tips when the wheel drives forward
      body.applyTorque(c.lean * turn * (fwd ? 1 : -1), true);
    }
  }
  releaseKeys() { if (this.keysDown.size) { this.keysDown.clear(); this.applyKeys(); } }
  applyKeys() {
    for (const c of this.controlled()) {
      if ((c.keyMode || 'hold') !== 'toggle') {
        const fwd = !!c.key && this.keysDown.has(c.key), back = !!c.keyBack && this.keysDown.has(c.keyBack);
        if (fwd || back) this.off.delete(c.id); else this.off.add(c.id);
        if (back && !fwd) this.flipped.add(c.id); else this.flipped.delete(c.id);
      }
      this.refreshMotor(c.id);
      const b = this.bodies.get(c.body); if (b) b.setAwake(true);
    }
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
    // "hold still" motors keep their place when switched off (an arm doesn't flop down)
    const brake = this.off.has(id) && sj.keyMode === 'brake';
    j.enableMotor(!this.off.has(id) || brake);
    j.setMotorSpeed(brake ? 0 : (sj.speed ?? -6) * (this.flipped.has(id) ? -1 : 1) * (j.swapSign || 1));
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
    // a gear's axle is built with the gear as the turning side (B), which the gear joint needs;
    // if that means swapping the two sides, the motor's direction is swapped too
    const isGear = (body) => body !== this.anchor && !!body.getUserData()?.gear;
    const swap = (sj.kind === 'hinge' || sj.kind === 'motor') && isGear(A) && !isGear(B);
    const [RA, RB] = swap ? [B, A] : [A, B], sign = swap ? -1 : 1;
    // 🛞 a springy axle (suspension): the wheel turns, and can bounce up and down along the shape's own "up"
    const springy = sj.spring > 0 && (sj.kind === 'hinge' || sj.kind === 'motor') && !isGear(A) && !isGear(B);
    if (springy) {
      const axis = RA === this.anchor ? { x: 0, y: 1 } : RA.getWorldVector({ x: 0, y: 1 });
      j = new WheelJoint({
        enableMotor: sj.kind === 'motor', motorSpeed: (sj.speed ?? -6) * sign, maxMotorTorque: sj.torque ?? MOTOR_TORQUE,
        frequencyHz: sj.spring, dampingRatio: sj.springDamp ?? 0.7,
      }, RA, RB, pB, axis);
    } else switch (sj.kind) {
      case 'hinge': {
        // a pin can have bend limits (like an elbow) and some stiffness (friction in the joint)
        const def = {};
        if (Array.isArray(sj.limit)) {
          const [lo, hi] = swap ? [-sj.limit[1], -sj.limit[0]] : sj.limit;
          Object.assign(def, { enableLimit: true, lowerAngle: lo, upperAngle: hi });
        }
        if (sj.stiff > 0) Object.assign(def, { enableMotor: true, motorSpeed: 0, maxMotorTorque: sj.stiff });
        j = new RevoluteJoint(def, RA, RB, pA); break;
      }
      case 'motor': {
        const def = { enableMotor: true, motorSpeed: (sj.speed ?? -6) * sign, maxMotorTorque: sj.torque ?? MOTOR_TORQUE };
        // a motor can have bend limits too (a pinball flipper swings between two stops)
        if (Array.isArray(sj.limit)) {
          const [lo, hi] = swap ? [-sj.limit[1], -sj.limit[0]] : sj.limit;
          Object.assign(def, { enableLimit: true, lowerAngle: lo, upperAngle: hi });
        }
        j = new RevoluteJoint(def, RA, RB, pA); break;
      }
      case 'glue':
        j = new WeldJoint({}, A, B, pA); break;
      case 'spring': // stiffness = how many times a second it bounces; damping 0 = bounces forever, 1 = no bounce
        j = new DistanceJoint({ frequencyHz: sj.stiffness ?? SPRING.stiffness, dampingRatio: sj.damping ?? SPRING.damping, collideConnected: true }, A, B, pA, pB);
        if (sj.length != null) j.setLength(Math.max(0.05, sj.length));
        break;
      case 'pulley': {
        // the rope goes up from each thing to its side of the wheel
        const w = sj.p || { x: (pA.x + pB.x) / 2, y: Math.max(pA.y, pB.y) + 3 }, r = sj.r ?? 0.35, left = pA.x <= pB.x;
        const gA = { x: w.x + (left ? -r : r), y: w.y }, gB = { x: w.x + (left ? r : -r), y: w.y };
        j = new PulleyJoint({ collideConnected: true }, A, B, gA, gB, pA, pB, 1);
        break;
      }
      case 'rope': {
        const len = Math.hypot(pA.x - pB.x, pA.y - pB.y);
        j = new RopeJoint({
          bodyA: A, bodyB: B, collideConnected: true,
          localAnchorA: A.getLocalPoint(pA), localAnchorB: B.getLocalPoint(pB), maxLength: Math.max(0.05, sj.length ?? len),
        });
        break;
      }
      default: return;
    }
    j.setUserData(sj);
    j.swapSign = sign;
    this.world.createJoint(j);
    this.jointsById.set(sj.id, j);
  }

  // ⚙️ Gears that touch each other (and each turn on a pin or motor) are linked, so turning one turns the other:
  // the small one fast, the big one slowly, in opposite directions. Each gear also gets a tooth "phase" so the
  // teeth drawn on the screen slot in between each other.
  meshGears() {
    this.gearLinks = [];
    const axle = new Map();
    for (const j of this.jointsById.values()) {
      const sj = j.getUserData(), g = j.getBodyB();
      if ((sj.kind === 'hinge' || sj.kind === 'motor') && g.getUserData()?.gear && !axle.has(g)) axle.set(g, j);
    }
    const gears = [...axle.keys()];
    for (const g of gears) g.gearPhase = 0;
    const phased = new Set();
    for (let i = 0; i < gears.length; i++) {
      for (let k = i + 1; k < gears.length; k++) {
        const g1 = gears[i], g2 = gears[k], s1 = g1.getUserData(), s2 = g2.getUserData();
        const c1 = g1.getPosition(), c2 = g2.getPosition(), d = Math.hypot(c2.x - c1.x, c2.y - c1.y);
        if (Math.abs(d - (s1.r + s2.r)) > MESH_SLACK) continue;
        const j1 = axle.get(g1), j2 = axle.get(g2);
        if (j1.getBodyA() === g2 || j2.getBodyA() === g1) continue; // one is the other's axle
        try {
          const gj = this.world.createJoint(new GearJoint({}, g1, g2, j1, j2, s2.r / s1.r));
          this.gearLinks.push({ gj, j1, j2 });
        } catch (e) { console.warn('Gears could not mesh', e); continue; }
        // line the teeth up: where gear 1 has a tooth, gear 2 needs a gap
        let [a, b] = [g1, g2];
        if (phased.has(b) && !phased.has(a)) [a, b] = [b, a];
        if (phased.has(b)) continue;
        const ta = a.getUserData().gear, tb = b.getUserData().gear, pa = (2 * Math.PI) / ta, pb = (2 * Math.PI) / tb;
        const ca = a.getPosition(), cb = b.getPosition(), th = Math.atan2(cb.y - ca.y, cb.x - ca.x);
        const frac = (v) => v - Math.floor(v);
        const fa = frac((th - a.getAngle() - a.gearPhase) / pa), fb = frac(0.5 - fa);
        b.gearPhase = th + Math.PI - b.getAngle() - fb * pb;
        phased.add(a); phased.add(b);
      }
    }
  }

  // Before a pin goes away, let go of any gears linked through it (a gear joint can't outlive its axles).
  dropGearsFor(joint) {
    for (const l of this.gearLinks.filter((x) => x.j1 === joint || x.j2 === joint)) {
      this.world.destroyJoint(l.gj);
      this.gearLinks.splice(this.gearLinks.indexOf(l), 1);
    }
  }
  dropGearsOnBody(body) {
    for (let je = body.getJointList(); je; je = je.next) if (je.joint) this.dropGearsFor(je.joint);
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
    this.applyLean();
    this.applyWater();
    this.applyWind();
    this.applyMagnets();
    this.world.step(dt, 8, 3);
    this.makeSticks();
    this.shatter();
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
          const gb = g * b.getGravityScale(); // no gravity, no floating
          if (gb > 0) { b.applyForce({ x: 0, y: WATER_DENSITY * A * gb }, c, true); this.logForce(b, 'water', { x: 0, y: WATER_DENSITY * A * gb }); }
          // drag acts on the middle of the body, so a rocket doesn't flip boats over
          const v = b.getLinearVelocity(), k = 1.6 * WATER_DENSITY * A;
          b.applyForceToCenter({ x: -v.x * k, y: -v.y * k }, true);
          this.logForce(b, 'water', { x: -v.x * k, y: -v.y * k });
        }
      }
      if (totalArea) b.applyTorque(-b.getAngularVelocity() * Math.min(1, totalArea) * 0.8, true);
    }
  }

  // Wind pushes things inside the zone; bigger things catch more wind, so light big things fly.
  applyWind() {
    const winds = this.order.filter((b) => b.getUserData()?.kind === 'wind').map((b) => b.getUserData());
    if (!winds.length) return;
    for (const b of this.order) {
      if (!b.isDynamic()) continue;
      const p = b.getWorldCenter();
      for (const w of winds) {
        if (Math.abs(p.x - w.x) > w.w / 2 || Math.abs(p.y - w.y) > w.h / 2) continue;
        // like real wind: push only until the thing moves along with the wind
        const d = WIND_DIRS[w.dir] || WIND_DIRS.right, v = b.getLinearVelocity();
        const size = Math.sqrt(b.getMass() / densityOf(b));
        const push = WIND_GRIP * size * Math.max(0, WIND_SPEED - (v.x * d.x + v.y * d.y));
        const f = { x: d.x * push, y: d.y * push };
        b.applyForceToCenter(f, true);
        this.logForce(b, 'wind', f);
      }
    }
  }

  // Magnets pull metal and other magnets (and get pulled back the same amount).
  applyMagnets() {
    const magnets = this.order.filter((b) => mat(b).magnet);
    if (!magnets.length) return;
    const metals = this.order.filter((b) => mat(b).magnetic);
    const done = new Set();
    for (const M of magnets) {
      for (const B of metals) {
        if (B === M || done.has(B)) continue; // magnet–magnet pairs are handled once
        if (!M.isDynamic() && !B.isDynamic()) continue;
        const pm = M.getWorldCenter(), pb = B.getWorldCenter();
        const dx = pm.x - pb.x, dy = pm.y - pb.y, d = Math.hypot(dx, dy);
        if (d > MAGNET_RANGE || d < 1e-3) continue;
        const mass = Math.min(B.getMass() || M.getMass(), M.getMass() || B.getMass());
        const f = (MAGNET_PULL * mass) / Math.max(d * d, 0.5);
        const fx = (dx / d) * f, fy = (dy / d) * f;
        if (B.isDynamic()) { B.applyForceToCenter({ x: fx, y: fy }, true); this.logForce(B, 'magnet', { x: fx, y: fy }); }
        if (M.isDynamic()) { M.applyForceToCenter({ x: -fx, y: -fy }, true); this.logForce(M, 'magnet', { x: -fx, y: -fy }); }
      }
      done.add(M);
    }
  }

  // Sticky things glue themselves to whatever they touch (only while playing; Stop undoes it).
  makeSticks() {
    const queue = this.stickQueue;
    this.stickQueue = [];
    for (const c of queue) {
      if (this.stuckPairs.size >= MAX_STICKS) return;
      const A = c.getFixtureA().getBody(), B = c.getFixtureB().getBody();
      if (!this.order.includes(A) || !this.order.includes(B)) continue; // one of them broke or fell away
      const key = [A.getUserData()?.id ?? 'x', B.getUserData()?.id ?? 'y'].sort().join('|');
      if (this.stuckPairs.has(key)) continue;
      let p;
      try { p = c.getWorldManifold(null)?.points?.[0]; } catch { p = null; }
      if (!p) p = B.getWorldCenter();
      this.stuckPairs.add(key);
      const j = new WeldJoint({}, A, B, { x: p.x, y: p.y });
      j.setUserData({ kind: 'sticky', runtime: true });
      this.world.createJoint(j);
    }
  }

  // Glass that was hit hard breaks into triangle shards that fly apart.
  shatter() {
    if (!this.shatterQueue.size) return;
    const queue = [...this.shatterQueue];
    this.shatterQueue.clear();
    for (const body of queue) {
      const i = this.order.indexOf(body);
      if (i < 0) continue;
      const sb = body.getUserData(), c = body.getWorldCenter(), v = body.getLinearVelocity(), w = body.getAngularVelocity();
      const pieces = [];
      for (let f = body.getFixtureList(); f; f = f.getNext()) {
        let outline = fixtureOutline(body, f);
        if (outline.length > 8) outline = outline.filter((_, k) => k % 2 === 0); // circles: fewer, bigger shards
        const mid = centroid(outline);
        for (let k = 0; k < outline.length; k++) {
          const a = outline[k], b2 = outline[(k + 1) % outline.length], m = { x: (a.x + b2.x) / 2, y: (a.y + b2.y) / 2 };
          pieces.push([mid, a, m], [mid, m, b2]);
        }
      }
      this.dropGearsOnBody(body);
      this.world.destroyBody(body);
      this.order.splice(i, 1);
      this.bodies.delete(sb.id);
      for (const tri of pieces) {
        const tc = { x: (tri[0].x + tri[1].x + tri[2].x) / 3, y: (tri[0].y + tri[1].y + tri[2].y) / 3 };
        if (Math.abs(cross3(tri)) < 0.004) continue;
        const shard = this.world.createBody({ type: 'dynamic', position: tc });
        try {
          shard.createFixture({ shape: new Polygon(tri.map((q) => ({ x: q.x - tc.x, y: q.y - tc.y }))), density: 2.5, friction: 0.3, restitution: 0.1 });
        } catch { this.world.destroyBody(shard); continue; }
        const out = { x: tc.x - c.x, y: tc.y - c.y }, len = Math.hypot(out.x, out.y) || 1;
        const kick = 2 + Math.random() * 2;
        shard.setLinearVelocity({ x: v.x + (out.x / len) * kick - w * out.y, y: v.y + (out.y / len) * kick + w * out.x });
        shard.setAngularVelocity((Math.random() - 0.5) * 10);
        shard.setUserData({ id: `shard-${this.shardCount++}`, kind: 'shard', color: sb.color, material: 'glass' });
        this.order.push(shard);
        this.bodies.set(shard.getUserData().id, shard);
      }
      this.onShatter?.(c, sb);
    }
  }

  checkBreaks(dt) {
    const snapped = [];
    for (let j = this.world.getJointList(); j; j = j.getNext()) {
      const sj = j.getUserData();
      if (!sj?.breakable) continue;
      const f = j.getReactionForce(1 / dt);
      if (Math.hypot(f.x, f.y) > (BREAK_FORCE[sj.kind] ?? 150)) snapped.push(j);
    }
    for (const j of snapped) {
      const sj = j.getUserData(), at = j.getAnchorA();
      const point = { x: at.x, y: at.y };
      this.dropGearsFor(j);
      this.world.destroyJoint(j);
      this.broken.add(sj.id);
      this.onBreak?.(sj, point);
    }
  }

  // Things that fell off the edge of the world are removed (until Stop) so they don't cost time.
  removeLost() {
    for (let i = this.order.length - 1; i >= 0; i--) {
      const b = this.order[i];
      if (!b.isDynamic() || b.getPosition().y > -60) continue;
      if (this.mouseJoint && this.mouseJoint.getBodyB() === b) this.mouseJoint = null;
      this.dropGearsOnBody(b);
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
      let d = (sj.kind === 'spring' || sj.kind === 'rope' || sj.kind === 'glue') ? distToSegment(p, a, b) : Math.hypot(p.x - a.x, p.y - a.y);
      if (sj.kind === 'pulley') {
        const gA = j.getGroundAnchorA(), gB = j.getGroundAnchorB();
        d = Math.min(distToSegment(p, a, gA), distToSegment(p, b, gB), Math.max(0, Math.hypot(p.x - sj.p.x, p.y - sj.p.y) - (sj.r ?? 0.35)));
      }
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
const cross3 = ([a, b, c]) => ((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)) / 2;

export function distToSegment(p, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  let t = len2 ? ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}
