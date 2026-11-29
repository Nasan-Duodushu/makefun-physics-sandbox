// A small verlet physics engine, written for this game: point masses joined by
// distance constraints. Sticks are rigid and snap under strain, ropes only pull
// when taut, springs pull softly. Wheels are round particles a motor can drive;
// balloons are particles that pull upward. Terrain is a heightfield the world
// supplies; the gap is a stretch where the heightfield is absent, so things fall.

import { PHYS } from './config.js';

export function createWorld(groundHeight) {
  return {
    groundHeight,
    gravity: PHYS.gravity,
    particles: [],
    constraints: [],
    wheels: [],
    balloons: [],
    events: [],
    time: 0,
    steps: 0,
    bodySeq: 0, // every rigid body (a quad, a wheel, a lone node) gets one id
  };
}

export function newBody(world) {
  world.bodySeq += 1;
  return world.bodySeq;
}

export function addParticle(world, x, y, opts = {}) {
  const p = {
    x, y, px: x, py: y,
    mass: opts.mass ?? 1,
    inv: opts.pinned ? 0 : 1 / (opts.mass ?? 1),
    pinned: !!opts.pinned,
    r: opts.radius ?? 4,
    kind: opts.kind ?? 'node',
    group: opts.group ?? 'free',
    body: opts.body ?? newBody(world),
    friction: opts.friction ?? null, // ground friction override (crates slide)
    rot: opts.rot ?? 0,
    alive: true,
    contact: false,
  };
  world.particles.push(p);
  return world.particles.length - 1;
}

export function addConstraint(world, a, b, type, opts = {}) {
  const pa = world.particles[a];
  const pb = world.particles[b];
  if (!pa || !pb) return -1;
  const dx = pb.x - pa.x;
  const dy = pb.y - pa.y;
  const c = {
    a, b,
    rest: Math.hypot(dx, dy) || 1,
    type, // 'stick' | 'rope' | 'spring'
    breakAt: opts.breakAt ?? (type === 'stick' ? PHYS.stickBreak : Infinity),
    stiffness: opts.stiffness ?? (type === 'spring' ? PHYS.springStiffness : 1),
    alive: true,
    group: opts.group ?? 'free',
    edge: opts.edge ?? true, // false marks a quad's diagonal: rendered as a fill, not a beam
  };
  world.constraints.push(c);
  return world.constraints.length - 1;
}

export function addWheel(world, p, radius, motor) {
  const w = { p, r: radius, motor: !!motor, power: motor ? 1 : 0 };
  world.wheels.push(w);
  return w;
}

export function addBalloon(world, p, lift) {
  const b = { p, lift: lift ?? PHYS.balloonLift };
  world.balloons.push(b);
  return b;
}

function solveConstraint(world, c) {
  const pa = world.particles[c.a];
  const pb = world.particles[c.b];
  if (!pa.alive || !pb.alive) return;
  let dx = pb.x - pa.x;
  let dy = pb.y - pa.y;
  const dist = Math.hypot(dx, dy) || 0.0001;
  const strain = (dist - c.rest) / c.rest;
  if (c.type === 'rope' && dist <= c.rest * (1 + PHYS.ropeSlack)) return;
  if (c.breakAt !== Infinity && Math.abs(strain) > c.breakAt) {
    c.alive = false;
    world.events.push({ type: 'snap', x: (pa.x + pb.x) / 2, y: (pa.y + pb.y) / 2 });
    return;
  }
  dx /= dist;
  dy /= dist;
  const pull = (dist - c.rest) * c.stiffness;
  const total = pa.inv + pb.inv;
  if (total === 0) return;
  const fa = (pa.inv / total) * pull;
  const fb = (pb.inv / total) * pull;
  pa.x += dx * fa;
  pa.y += dy * fa;
  pb.x -= dx * fb;
  pb.y -= dy * fb;
  c.strain = strain;
}

export function step(world, dt, throttle = 0) {
  const g = world.gravity * dt * dt;
  for (const p of world.particles) {
    if (!p.alive || p.pinned) continue;
    const vx = (p.x - p.px) * PHYS.damping;
    const vy = (p.y - p.py) * PHYS.damping;
    p.px = p.x;
    p.py = p.y;
    p.x += vx;
    p.y += vy + g;
    // contact is left from last step's collision pass on purpose: the motor
    // drive below reads whether the wheel was grounded last frame.
  }

  // Balloons pull their particle (and, through its constraints, the load) upward.
  for (const b of world.balloons) {
    const p = world.particles[b.p];
    if (!p || !p.alive || p.pinned) continue;
    p.y -= b.lift * dt * dt;
    const vx = (p.x - p.px) * PHYS.balloonDrag;
    p.px = p.x - vx;
  }

  // Motor wheels: while touching the ground, throttle adds horizontal velocity.
  // Velocities here are per-step displacements (px per 1/60 s), so the speed
  // cap and the drive increment are both converted from px/s with dt.
  const maxStep = PHYS.maxSpeed * dt;
  for (const w of world.wheels) {
    const p = world.particles[w.p];
    if (!p || !p.alive || !w.motor || throttle === 0 || !p.contact) continue;
    const dv = PHYS.driveAccel * throttle * dt * dt;
    const vx = p.x - p.px;
    const capped = Math.max(-maxStep, Math.min(maxStep, vx + dv));
    p.px = p.x - capped;
    // Rotation comes from the rolling pass below, so driven and free wheels match.
  }

  for (let i = 0; i < PHYS.iterations; i++) {
    for (const c of world.constraints) {
      if (c.alive) solveConstraint(world, c);
    }
  }

  // Bodies push each other apart: particles of different bodies (a crate's
  // corners, a wheel, a chassis node) may not overlap. Without this, stacked
  // crates sink through each other and the rover drives through the tower.
  // Two particles joined by a live link never collide: a wheel must be free to
  // swing close to its own chassis on its axle spring, and a strapped cargo
  // crate must be free to rest on the beam it is tied to. Letting a link and
  // a collision fight over the same pair injects energy and the rover explodes.
  const linked = new Set();
  for (const c of world.constraints) {
    if (!c.alive) continue;
    linked.add(c.a < c.b ? `${c.a}:${c.b}` : `${c.b}:${c.a}`);
  }
  const parts = world.particles;
  for (let i = 0; i < parts.length; i++) {
    const a = parts[i];
    if (!a.alive || a.pinned) continue;
    for (let j = i + 1; j < parts.length; j++) {
      const b = parts[j];
      if (!b.alive || b.pinned || a.body === b.body) continue;
      if (linked.has(i < j ? `${i}:${j}` : `${j}:${i}`)) continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const min = a.r + b.r;
      const d2 = dx * dx + dy * dy;
      if (d2 >= min * min || d2 === 0) continue;
      const d = Math.sqrt(d2);
      // The separation direction: normally the line between the two nodes. But
      // when two nodes start out coincident (a crate resting exactly on the one
      // below), the falling node is a hair below the other, and the line between
      // them points down — separating along it shoves the falling node deeper
      // into the body below instead of back up onto it. So when the nodes are
      // nearly coincident, separate along the relative velocity instead: the
      // intruder came from the direction it is moving, so push it back the way
      // it came. If there is no relative motion either, separate upward.
      let nx;
      let ny;
      if (d > 0.5) {
        nx = dx / d;
        ny = dy / d;
      } else {
        const rvx = (b.x - b.px) - (a.x - a.px);
        const rvy = (b.y - b.py) - (a.y - a.py);
        const rl = Math.hypot(rvx, rvy);
        if (rl > 0.01) {
          nx = -rvx / rl;
          ny = -rvy / rl;
        } else {
          nx = 0;
          ny = -1;
        }
      }
      // Cap one step's shove: a fast landing must not turn into a catapult.
      const overlap = Math.min(min - d, 10);
      const total = a.inv + b.inv;
      if (total === 0) continue;
      const fa = (a.inv / total) * overlap;
      const fb = (b.inv / total) * overlap;
      a.x -= nx * fa;
      a.y -= ny * fa;
      b.x += nx * fb;
      b.y += ny * fb;
      // Friction: while two bodies touch, damp their relative sideways slide,
      // or stacked crates creep off each other and topple on their own. The
      // push is a position change; the damping is a velocity change, done by
      // moving the previous positions the same way a velocity change would.
      const tx = -ny;
      const ty = nx;
      const rvx = (b.x - b.px) - (a.x - a.px);
      const rvy = (b.y - b.py) - (a.y - a.py);
      const rt = rvx * tx + rvy * ty;
      const damp = rt * 0.25;
      a.px -= tx * damp * (a.inv / total);
      a.py -= ty * damp * (a.inv / total);
      b.px += tx * damp * (b.inv / total);
      b.py += ty * damp * (b.inv / total);
      if (a.kind === 'wheel') a.contact = true;
      if (b.kind === 'wheel') b.contact = true;
    }
  }

  // Terrain: a heightfield, absent over the pits (which have a floor at 900, so
  // things that fall in stop falling instead of dropping forever). Particles
  // rest on it, slide with friction, and wheels report contact for driving and
  // dust. Wheels roll, so they get almost no friction; sliding nodes get the
  // full amount.
  for (const p of world.particles) {
    if (!p.alive || p.pinned) continue;
    p.contact = false;
    if (p.x < 8) p.x = 8;
    if (p.x > 2592) p.x = 2592;
    const gy = world.groundHeight(p.x);
    if (gy === Infinity) {
      if (p.y + p.r > 900) {
        p.y = 900 - p.r;
        p.py = p.y;
        p.contact = true;
      }
      continue;
    }
    if (p.y + p.r > gy) {
      p.y = gy - p.r;
      const mu = p.kind === 'wheel' ? 0.005 : (p.friction ?? PHYS.groundFriction);
      const vx = (p.x - p.px) * (1 - mu);
      p.px = p.x - vx;
      p.py = p.y;
      p.contact = true;
    }
  }

  // Wheels spin from rolling, whether or not they are driven. vx is a per-step
  // displacement, so the rotation increment is vx / radius (radians per step).
  for (const w of world.wheels) {
    const p = world.particles[w.p];
    if (!p || !p.alive) continue;
    if (p.contact) {
      const vx = p.x - p.px;
      p.rot += vx / w.r;
    }
  }

  world.time += dt;
  world.steps += 1;
}

export function removeParticle(world, index) {
  const p = world.particles[index];
  if (!p) return;
  p.alive = false;
  for (const c of world.constraints) {
    if (c.alive && (c.a === index || c.b === index)) c.alive = false;
  }
  world.wheels = world.wheels.filter((w) => w.p !== index);
  world.balloons = world.balloons.filter((b) => b.p !== index);
}

export function takeEvents(world) {
  const out = world.events;
  world.events = [];
  return out;
}

export function groupAlive(world, group) {
  let alive = 0;
  let total = 0;
  for (const c of world.constraints) {
    if (c.group === group) {
      total += 1;
      if (c.alive) alive += 1;
    }
  }
  return { alive, total };
}
