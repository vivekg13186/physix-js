// Small pictures of worlds and parts, drawn with the real renderer (for project cards, examples, challenges, parts).
import { Physics } from './physics.js';
import { Camera, PX_PER_M, render } from './render.js';
import { bounds } from './parts.js';

const THUMB_STATE = { mode: 'thumb', trails: new Map(), pens: new Map(), collected: new Set(), time: 0 };

// Fit the camera around some bodies, with a margin.
function drawFitted(world, box, canvas, margin) {
  const ph = new Physics();
  ph.build(world);
  const w = canvas.clientWidth || 200, h = canvas.clientHeight || 125, dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
  const cam = new Camera();
  cam.x = (box.x0 + box.x1) / 2; cam.y = (box.y0 + box.y1) / 2;
  cam.zoom = Math.min(w / (box.x1 - box.x0 + margin), h / (box.y1 - box.y0 + margin)) / PX_PER_M;
  render(canvas.getContext('2d'), canvas, cam, ph, THUMB_STATE);
}

// A ready-made or saved part.
export function drawPieces(part, canvas) {
  const world = { version: 1, gravity: true, bodies: part.bodies, joints: part.joints || [], thrusters: part.thrusters || [], wires: part.wires || [] };
  drawFitted(world, bounds(part.bodies), canvas, 1);
}

// A whole world: framed on the things in it (the ground stays in view).
export function drawScene(scene, canvas) {
  try {
    const things = scene.bodies.filter((b) => b.kind !== 'ground' && Math.abs(b.x) < 400 && Math.abs(b.y) < 400);
    let box = things.length ? bounds(things) : { x0: -8, x1: 8, y0: 0, y1: 8 };
    box = { x0: box.x0, x1: box.x1, y0: Math.min(box.y0, -0.5), y1: Math.max(box.y1, box.y0 + 3) };
    // keep a 16:10-ish frame so small worlds aren't blown up too much
    const minW = 10, cx = (box.x0 + box.x1) / 2;
    if (box.x1 - box.x0 < minW) { box.x0 = cx - minW / 2; box.x1 = cx + minW / 2; }
    drawFitted(scene, box, canvas, 2);
  } catch { /* a broken world just gets no picture */ }
}
