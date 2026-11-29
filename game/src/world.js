// The canyon course, the rover, and the game's state machine. The terrain is a
// hand-shaped heightfield (smooth hills, one jump gap, a seesaw plank, a crate
// tower, a flag); the rover is a small verlet machine the player rebuilds.
// Modes: title → build → drive → done. The world owns scoring and results.

import { BUILD, DRIVE, WORLD } from './config.js';
import {
  addBalloon, addConstraint, addParticle, addWheel, createWorld, groupAlive,
  newBody, removeParticle, step as physStep, takeEvents,
} from './engine.js';
import { makeRng } from './random.js';

// Hand-shaped course: [x, groundY] control points, cosine-smoothed. The two gaps
// are 100px wide and each has a launch ramp rising toward its edge, so a rover
// at speed leaves the edge moving up and lands on the far side. Anything that
// falls in is wrecked.
const POINTS = [
  [0, 640], [300, 640], [520, 612], [720, 642], [920, 640], [1020, 612], [1080, 606],
  [1180, 640], [1420, 640], [1700, 640], [1880, 612], [2060, 642], [2140, 640], [2200, 606],
  [2300, 640], [2600, 640],
];

export function groundHeight(x) {
  if ((x >= WORLD.gap1Top && x <= WORLD.gap1Bottom) || (x >= WORLD.gap2Top && x <= WORLD.gap2Bottom)) return Infinity;
  if (x <= POINTS[0][0]) return POINTS[0][1];
  for (let i = 0; i < POINTS.length - 1; i++) {
    const [x0, y0] = POINTS[i];
    const [x1, y1] = POINTS[i + 1];
    if (x >= x0 && x <= x1) {
      const t = (x - x0) / (x1 - x0);
      const s = (1 - Math.cos(t * Math.PI)) / 2;
      return y0 + (y1 - y0) * s;
    }
  }
  return POINTS[POINTS.length - 1][1];
}

export const TOOLS = [
  { id: 'beam', name: 'Beam', key: '1', cost: BUILD.beamCost, hint: 'drag between two points' },
  { id: 'spring', name: 'Spring', key: '2', cost: BUILD.springCost, hint: 'drag: soft, bouncy link' },
  { id: 'rope', name: 'Rope', key: '3', cost: BUILD.ropeCost, hint: 'drag: pulls only when taut' },
  { id: 'block', name: 'Block', key: '4', cost: BUILD.blockCost, hint: 'click: rigid 60px square' },
  { id: 'wheel', name: 'Wheel', key: '5', cost: BUILD.wheelCost, hint: 'click near a node: free-rolling' },
  { id: 'motor', name: 'Motor wheel', key: '6', cost: BUILD.motorCost, hint: 'click near a node: drives' },
  { id: 'balloon', name: 'Balloon', key: '7', cost: BUILD.balloonCost, hint: 'click near a node: lifts' },
  { id: 'cargo', name: 'Cargo', key: '8', cost: BUILD.cargoCost, hint: 'click: heavy crate to deliver' },
  { id: 'erase', name: 'Erase', key: '9', cost: 0, hint: 'click a part to remove it' },
];

function quad(world, cx, cy, half, group, mass, breakAt = 0.28, friction = null) {
  const body = newBody(world);
  const mk = (x, y) => addParticle(world, x, y, {
    group, mass, body,
    ...(friction !== null ? { friction } : {}),
  });
  const a = mk(cx - half, cy - half);
  const b = mk(cx + half, cy - half);
  const c = mk(cx + half, cy + half);
  const d = mk(cx - half, cy + half);
  for (const [p, q] of [[a, b], [b, c], [c, d], [d, a]]) {
    addConstraint(world, p, q, 'stick', { group, edge: true, breakAt });
  }
  for (const [p, q] of [[a, c], [b, d]]) {
    addConstraint(world, p, q, 'stick', { group, edge: false, breakAt });
  }
  return { a, b, c, d };
}

function buildStarterRover(world) {
  // A 120x60 chassis hanging from two motor wheels, with a strapped-on cargo
  // crate. The chassis is spawned already at its settled height, so the axle
  // links are at rest length from the first frame and never snap on settling.
  const a = addParticle(world, 280, 540, { group: 'rover' });
  const b = addParticle(world, 400, 540, { group: 'rover' });
  const c = addParticle(world, 280, 600, { group: 'rover' });
  const d = addParticle(world, 400, 600, { group: 'rover' });
  for (const [p, q] of [[a, b], [c, d], [a, c], [b, d], [a, d]]) {
    addConstraint(world, p, q, 'stick', { group: 'rover', breakAt: 0.9 });
  }
  const w1 = addParticle(world, 300, 622, { radius: 18, kind: 'wheel', group: 'rover', mass: 1.6 });
  const w2 = addParticle(world, 380, 622, { radius: 18, kind: 'wheel', group: 'rover', mass: 1.6 });
  addWheel(world, w1, 18, true);
  addWheel(world, w2, 18, true);
  // Axles are springs, not rigid sticks: a rigid axle yanks the wheel back up
  // with a trampoline snap when it drops into a pit, and a spring lets the
  // wheel hang and settle instead. The wheels are the rover's core, so the
  // axles never snap; the frame and the cargo straps can still break.
  addConstraint(world, c, w1, 'spring', { group: 'rover', stiffness: 0.5, breakAt: Infinity });
  addConstraint(world, d, w2, 'spring', { group: 'rover', stiffness: 0.5, breakAt: Infinity });
  // Cargo strapped to the top beam: two strong straps hold it on through jumps
  // and landings; only a real crash snaps them. The crate itself is sturdier
  // than the loose crates: it has to survive the trip, not shatter on landing.
  const crate = quad(world, 340, 508, 30, 'cargo', 1.4, 0.8);
  addConstraint(world, a, crate.d, 'stick', { group: 'cargo', breakAt: 1.5 });
  addConstraint(world, b, crate.c, 'stick', { group: 'cargo', breakAt: 1.5 });
  return { a, b, c, d, w1, w2, crate };
}

function buildCourse(world, rng) {
  // A tower of three loose crates at x 1330, just past the first gap: the
  // rover lands from the jump and has to push through them. The crates are
  // stacked exactly vertical with an 8px gap between them (their corners just
  // touching), and held by four weak glue links: node-to-node contact between
  // coincident corners is unstable in a verlet solver, so the links — not the
  // contact — hold the tower up. A real hit snaps the links and the tower
  // topples as separate crates. The bottom crate rests exactly on the ground.
  const crates = [];
  for (let i = 0; i < 3; i++) {
    // Light, smooth crates: the rover must be able to shove the tower aside,
    // not snowplow it all the way to the flag. (Ground friction is per step,
    // so even 0.02 is molasses; crates slide almost freely.)
    crates.push(quad(world, 1330, 608 - i * 64, 28, 'crate', 0.8, 0.28, 0.005));
  }
  for (let i = 0; i < 2; i++) {
    const lower = crates[i];
    const upper = crates[i + 1];
    addConstraint(world, lower.a, upper.d, 'stick', { group: 'crate', breakAt: 0.5 });
    addConstraint(world, lower.b, upper.c, 'stick', { group: 'crate', breakAt: 0.5 });
  }
}

export function createGame(seed = 1) {
  const rng = makeRng(seed);
  const world = createWorld(groundHeight);
  buildStarterRover(world);
  buildCourse(world, rng);
  const game = {
    seed,
    rng,
    world,
    mode: 'title',
    tool: 'beam',
    partsUsed: 0,
    fuel: DRIVE.fuel,
    driveTime: 0,
    throttle: 0,
    drag: null, // {x0, y0, x1, y1} while dragging a beam/spring/rope
    ghost: null, // {x, y} hover position for click tools
    result: null,
    effects: [],
    cameraX: 0,
    message: null,
    messageT: 0,
    best: null,
    buildLog: [], // every placed/erased part, so a rebuild can replay the design
    audioEvents: [], // snap events the main loop turns into sound
  };
  // Methods use `this`, so they keep working after resetGame swaps the fields.
  game.reset = function () { resetGame(this); };
  game.backToBuild = function () { backToBuild(this); };
  return game;
}

export function resetGame(game) {
  const fresh = createGame(game.seed);
  fresh.best = game.best;
  Object.assign(game, fresh);
  game.mode = 'build';
}

export function backToBuild(game) {
  const log = game.buildLog;
  const fresh = createGame(game.seed);
  fresh.best = game.best;
  Object.assign(game, fresh);
  game.buildLog = log;
  game.mode = 'build';
  replayBuildLog(game);
}

export function replayBuildLog(game) {
  game._replaying = true;
  for (const entry of game.buildLog) {
    if (entry.tool === 'erase') eraseAt(game, entry.x, entry.y, true);
    else placePart(game, entry.tool, entry.x0, entry.y0, entry.x1, entry.y1, true);
  }
  game._replaying = false;
}

export function roverCenter(game) {
  // Chassis nodes only: a wheel that breaks loose must not drag the camera.
  let sx = 0;
  let sy = 0;
  let n = 0;
  for (const p of game.world.particles) {
    if (p.alive && p.group === 'rover' && p.kind === 'node') {
      sx += p.x;
      sy += p.y;
      n += 1;
    }
  }
  if (n === 0) return { x: 340, y: 600 };
  return { x: sx / n, y: sy / n };
}

export function cargoCenter(game) {
  let sx = 0;
  let sy = 0;
  let n = 0;
  for (const p of game.world.particles) {
    if (p.alive && p.group === 'cargo') {
      sx += p.x;
      sy += p.y;
      n += 1;
    }
  }
  if (n === 0) return null;
  return { x: sx / n, y: sy / n };
}

export function cargoState(game) {
  const c = cargoCenter(game);
  if (!c) return 'lost';
  if (c.y > 760) return 'lost';
  const { alive, total } = groupAlive(game.world, 'cargo');
  if (alive < total) return 'damaged';
  return 'intact';
}

function addEffect(game, x, y, kind, n = 1) {
  for (let i = 0; i < n; i++) {
    game.effects.push({
      x: x + game.rng.range(-6, 6),
      y: y + game.rng.range(-4, 4),
      vx: game.rng.range(-40, 40),
      vy: game.rng.range(-70, -10),
      life: game.rng.range(0.4, 0.9),
      max: 0.9,
      kind,
    });
  }
}

export function updateGame(game, dt, input) {
  if (game.mode === 'drive') {
    game.throttle = input.throttle;
    game.driveTime += dt;
    if (input.throttle !== 0 && game.fuel > 0) {
      game.fuel = Math.max(0, game.fuel - DRIVE.fuelDrain * Math.abs(input.throttle) * dt);
    }
    physStep(game.world, dt, game.fuel > 0 ? input.throttle : 0);
    for (const e of takeEvents(game.world)) {
      if (e.type === 'snap') {
        addEffect(game, e.x, e.y, 'snap', 6);
        game.audioEvents.push(e);
      }
    }
    // Dust where motor wheels touch the ground.
    for (const w of game.world.wheels) {
      const p = game.world.particles[w.p];
      if (p && p.alive && p.contact && Math.abs(p.x - p.px) > 2 && game.rng.next() < 0.35) {
        addEffect(game, p.x, p.y + p.r - 2, 'dust', 1);
      }
    }
    const rc = roverCenter(game);
    game.cameraX = Math.max(0, Math.min(WORLD.width - 1280, rc.x - 460));
    // Wrecked only when deep in a pit: a jump over a gap dips the rover well
    // below the ground line, and that must not count as a wreck.
    if (rc.y > 820 || groupAlive(game.world, 'rover').alive === 0) {
      finish(game, false, 'wrecked');
    } else if (rc.x > DRIVE.flagX - 80) {
      // The finish is a zone, not a line: the rover is 120px long, so its nose
      // is at the flag pole well before its centre gets there. A crate dangling
      // from a broken strap must not strand a finished run 30px short.
      finish(game, true, 'flag');
    }
  }
  // Effects drift and fade in every mode.
  for (const e of game.effects) {
    e.x += e.vx * dt;
    e.y += e.vy * dt;
    e.vy += 60 * dt;
    e.life -= dt;
  }
  game.effects = game.effects.filter((e) => e.life > 0);
  if (game.messageT > 0) game.messageT -= dt;
}

function finish(game, won, how) {
  const cargo = cargoState(game);
  const stars = !won ? 0 : cargo === 'intact' && game.driveTime <= DRIVE.timePar ? 3 : 2;
  const points = stars * 1000 + Math.max(0, Math.round((DRIVE.timePar - game.driveTime) * 10))
    + Math.max(0, (BUILD.budget - game.partsUsed) * 15) + Math.round(game.fuel);
  game.result = { won, how, stars, points, time: game.driveTime, cargo, fuel: game.fuel };
  game.mode = 'done';
  if (won) {
    const rc = roverCenter(game);
    addEffect(game, rc.x, rc.y - 40, 'confetti', 40);
  }
}

export function snapToGrid(v) {
  return Math.round(v / 20) * 20;
}

function nearestNode(game, x, y, radius) {
  let best = -1;
  let bestD = radius;
  for (let i = 0; i < game.world.particles.length; i++) {
    const p = game.world.particles[i];
    if (!p.alive || p.kind === 'wheel') continue;
    const d = Math.hypot(p.x - x, p.y - y);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}

export function placePart(game, toolId, x0, y0, x1, y1, replay = false) {
  const tool = TOOLS.find((t) => t.id === toolId);
  if (!tool) return { ok: false, why: 'no such tool' };
  if (game.partsUsed + tool.cost > BUILD.budget) {
    return { ok: false, why: `parts budget full (${BUILD.budget})` };
  }
  const world = game.world;
  let placed = false;
  if (toolId === 'beam' || toolId === 'spring' || toolId === 'rope') {
    const len = Math.hypot(x1 - x0, y1 - y0);
    if (len < 24) return { ok: false, why: 'drag a longer link' };
    if (len > BUILD.maxBeam) return { ok: false, why: 'that link is too long' };
    let a = nearestNode(game, x0, y0, BUILD.attachRadius);
    let b = nearestNode(game, x1, y1, BUILD.attachRadius);
    if (a === -1) a = addParticle(world, x0, y0, { group: 'build' });
    if (b === -1) b = addParticle(world, x1, y1, { group: 'build' });
    const type = toolId === 'beam' ? 'stick' : toolId;
    addConstraint(world, a, b, type, { group: 'build' });
    game.partsUsed += tool.cost;
    placed = true;
  } else if (toolId === 'block') {
    quad(world, x0, y0, 30, 'build', 1);
    game.partsUsed += tool.cost;
    placed = true;
  } else if (toolId === 'wheel' || toolId === 'motor') {
    const anchor = nearestNode(game, x0, y0, BUILD.attachRadius + 40);
    const w = addParticle(world, x0, y0, { radius: 18, kind: 'wheel', group: 'build', mass: 1.6 });
    addWheel(world, w, 18, toolId === 'motor');
    if (anchor !== -1) addConstraint(world, anchor, w, 'stick', { group: 'build' });
    game.partsUsed += tool.cost;
    placed = true;
  } else if (toolId === 'balloon') {
    const anchor = nearestNode(game, x0, y0, BUILD.attachRadius + 40);
    const b = addParticle(world, x0, y0, { radius: 14, kind: 'balloon', group: 'build', mass: 0.4 });
    addBalloon(world, b);
    if (anchor !== -1) addConstraint(world, anchor, b, 'rope', { group: 'build' });
    game.partsUsed += tool.cost;
    placed = true;
  } else if (toolId === 'cargo') {
    quad(world, x0, y0, 30, 'cargo', 1.4, 0.8);
    game.partsUsed += tool.cost;
    placed = true;
  } else {
    return { ok: false, why: 'unknown tool' };
  }
  if (placed && !replay) game.buildLog.push({ tool: toolId, x0, y0, x1, y1 });
  return { ok: true };
}

export function eraseAt(game, x, y, replay = false) {
  let best = -1;
  let bestD = 30;
  for (let i = 0; i < game.world.particles.length; i++) {
    const p = game.world.particles[i];
    if (!p.alive || p.group === 'rover' || p.group === 'cargo' || p.group === 'crate' || p.group === 'plank') continue;
    const d = Math.hypot(p.x - x, p.y - y);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  if (best === -1) return { ok: false, why: 'nothing to erase there' };
  removeParticle(game.world, best);
  game.partsUsed = Math.max(0, game.partsUsed - 1);
  if (!replay) game.buildLog.push({ tool: 'erase', x, y });
  return { ok: true };
}

export function flash(game, text) {
  game.message = text;
  game.messageT = 2.2;
}
