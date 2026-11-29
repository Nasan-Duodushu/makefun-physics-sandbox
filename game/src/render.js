// All drawing: the dusk canyon, the terrain, every part, the toolbar, the HUD
// and the overlays. The world is drawn in world coordinates under the camera;
// the HUD and toolbar are drawn in screen coordinates on top.

import { BUILD, DRIVE, FIELD, PALETTE, WORLD } from './config.js';
import { TOOLS, cargoState, groundHeight, roverCenter } from './world.js';

function quadCorners(world, group) {
  // Rebuild each rigid quad (a crate or a cargo box) from its four corner
  // particles, in creation order, so it renders as a filled box, not an X.
  const corners = [];
  for (const p of world.particles) {
    if (p.alive && p.group === group && p.kind === 'node') corners.push(p);
  }
  const boxes = [];
  for (let i = 0; i + 3 < corners.length; i += 4) {
    boxes.push(corners.slice(i, i + 4));
  }
  return boxes;
}

function drawSky(ctx, camX) {
  const g = ctx.createLinearGradient(0, 0, 0, FIELD.height);
  g.addColorStop(0, PALETTE.skyTop);
  g.addColorStop(0.55, PALETTE.skyMid);
  g.addColorStop(1, PALETTE.skyLow);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, FIELD.width, FIELD.height);
  // Low sun, fixed in the sky, and a few early stars.
  ctx.fillStyle = PALETTE.sun;
  ctx.beginPath();
  ctx.arc(1020, 180, 46, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255, 217, 160, 0.25)';
  ctx.beginPath();
  ctx.arc(1020, 180, 70, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(245, 234, 217, 0.5)';
  for (const [sx, sy, sr] of [[80, 60, 1.6], [240, 110, 1.2], [420, 50, 1.8], [640, 90, 1.2], [880, 60, 1.5], [1160, 90, 1.3]]) {
    ctx.beginPath();
    ctx.arc(sx, sy, sr, 0, Math.PI * 2);
    ctx.fill();
  }
  // Two mesa ridges, parallaxed against the camera.
  for (const [color, y, amp, speed] of [[PALETTE.mesaFar, 470, 60, 0.25], [PALETTE.mesaNear, 540, 40, 0.5]]) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, FIELD.height);
    for (let x = 0; x <= FIELD.width; x += 16) {
      const wx = x + camX * speed;
      const h = y - amp * (0.5 + 0.5 * Math.sin(wx * 0.004 + speed * 9));
      ctx.lineTo(x, h);
    }
    ctx.lineTo(FIELD.width, FIELD.height);
    ctx.closePath();
    ctx.fill();
  }
}

function drawTerrain(ctx, camX) {
  // World coordinates: render() already translates by -camX, so every x here
  // is a raw world x. (An earlier version subtracted camX a second time,
  // which shifted the ground and the flag left of the physics by exactly the
  // camera offset — the rover then drove over pits that were not drawn under
  // it, and the flag sat at flagX - 2*camX.)
  const x0 = Math.max(0, camX - 40);
  const x1 = Math.min(WORLD.width, camX + FIELD.width + 40);
  ctx.beginPath();
  ctx.moveTo(x0, FIELD.height);
  for (let x = x0; x <= x1; x += 8) {
    const gy = groundHeight(x);
    ctx.lineTo(x, gy === Infinity ? 900 : gy);
  }
  ctx.lineTo(x1, FIELD.height);
  ctx.closePath();
  ctx.fillStyle = PALETTE.ground;
  ctx.fill();
  // The two pits are dark mouths in the ground.
  ctx.fillStyle = '#120a12';
  ctx.fillRect(WORLD.gap1Top, 640, WORLD.gap1Bottom - WORLD.gap1Top, 260);
  ctx.fillRect(WORLD.gap2Top, 640, WORLD.gap2Bottom - WORLD.gap2Top, 260);
  // Sunlit top edge of the ground, broken at the pit.
  ctx.strokeStyle = PALETTE.groundEdge;
  ctx.lineWidth = 4;
  ctx.beginPath();
  let penDown = false;
  for (let x = x0; x <= x1; x += 8) {
    const gy = groundHeight(x);
    if (gy === Infinity) {
      penDown = false;
      continue;
    }
    if (!penDown) {
      ctx.moveTo(x, gy);
      penDown = true;
    } else {
      ctx.lineTo(x, gy);
    }
  }
  ctx.stroke();
}

function drawFlag(ctx, camX) {
  // World coordinates like the rest of the scene (see drawTerrain).
  const x = DRIVE.flagX;
  const gy = groundHeight(DRIVE.flagX);
  ctx.strokeStyle = '#e8e0d0';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(x, gy);
  ctx.lineTo(x, gy - 110);
  ctx.stroke();
  ctx.fillStyle = PALETTE.good;
  ctx.beginPath();
  ctx.moveTo(x, gy - 110);
  ctx.lineTo(x + 64, gy - 92);
  ctx.lineTo(x, gy - 74);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = PALETTE.text;
  ctx.font = 'bold 15px system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('FLAG', x - 6, gy - 122);
}

function drawLink(ctx, pa, pb, c) {
  const dx = pb.x - pa.x;
  const dy = pb.y - pa.y;
  const len = Math.hypot(dx, dy);
  if (c.type === 'rope') {
    ctx.strokeStyle = PALETTE.rope;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(pa.x, pa.y);
    const sag = Math.min(14, len * 0.08);
    ctx.quadraticCurveTo((pa.x + pb.x) / 2, (pa.y + pb.y) / 2 + sag, pb.x, pb.y);
    ctx.stroke();
    return;
  }
  if (c.type === 'spring') {
    ctx.strokeStyle = PALETTE.spring;
    ctx.lineWidth = 3;
    const coils = 6;
    const nx = -dy / len;
    const ny = dx / len;
    ctx.beginPath();
    ctx.moveTo(pa.x, pa.y);
    for (let i = 1; i < coils; i++) {
      const t = i / coils;
      const off = i % 2 === 0 ? 7 : -7;
      ctx.lineTo(pa.x + dx * t + nx * off, pa.y + dy * t + ny * off);
    }
    ctx.lineTo(pb.x, pb.y);
    ctx.stroke();
    return;
  }
  // A stick: a chunky beam. Near its breaking strain it glows red.
  const strain = Math.abs(c.strain ?? 0);
  const hot = Math.max(0, (strain - 0.12) / 0.16);
  const wood = c.group === 'rover' || c.group === 'plank';
  ctx.lineCap = 'round';
  ctx.strokeStyle = hot > 0 ? `rgb(255, ${Math.round(90 - 60 * hot)}, 60)` : wood ? PALETTE.wood : PALETTE.steel;
  ctx.lineWidth = 8 + hot * 3;
  ctx.beginPath();
  ctx.moveTo(pa.x, pa.y);
  ctx.lineTo(pb.x, pb.y);
  ctx.stroke();
  ctx.strokeStyle = wood ? PALETTE.woodDark : PALETTE.steelDark;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(pa.x, pa.y);
  ctx.lineTo(pb.x, pb.y);
  ctx.stroke();
}

function drawBox(ctx, corners, cargo) {
  ctx.beginPath();
  ctx.moveTo(corners[0].x, corners[0].y);
  for (let i = 1; i < 4; i++) ctx.lineTo(corners[i].x, corners[i].y);
  ctx.closePath();
  ctx.fillStyle = cargo ? PALETTE.cargo : '#9a6a3a';
  ctx.fill();
  ctx.strokeStyle = cargo ? PALETTE.cargoDark : '#6b4423';
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(corners[0].x, corners[0].y);
  ctx.lineTo(corners[2].x, corners[2].y);
  ctx.moveTo(corners[1].x, corners[1].y);
  ctx.lineTo(corners[3].x, corners[3].y);
  ctx.stroke();
}

function drawWheel(ctx, p, r, motor) {
  ctx.fillStyle = PALETTE.wheel;
  ctx.beginPath();
  ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#3a3d47';
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.strokeStyle = PALETTE.wheelHub;
  ctx.lineWidth = 3;
  for (let i = 0; i < 3; i++) {
    const a = p.rot + (i * Math.PI * 2) / 3;
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(p.x + Math.cos(a) * (r - 4), p.y + Math.sin(a) * (r - 4));
    ctx.stroke();
  }
  ctx.fillStyle = motor ? PALETTE.accent : '#8b93a3';
  ctx.beginPath();
  ctx.arc(p.x, p.y, 5, 0, Math.PI * 2);
  ctx.fill();
}

function drawBalloon(ctx, p) {
  ctx.strokeStyle = PALETTE.rope;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(p.x, p.y + 14);
  ctx.lineTo(p.x, p.y + 34);
  ctx.stroke();
  ctx.fillStyle = PALETTE.balloon;
  ctx.beginPath();
  ctx.ellipse(p.x, p.y, 15, 19, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.beginPath();
  ctx.ellipse(p.x - 5, p.y - 6, 4, 7, -0.4, 0, Math.PI * 2);
  ctx.fill();
}

function drawEffects(ctx, game) {
  for (const e of game.effects) {
    const a = Math.max(0, e.life / e.max);
    if (e.kind === 'dust') {
      ctx.fillStyle = `rgba(201, 138, 75, ${0.5 * a})`;
      ctx.beginPath();
      ctx.arc(e.x, e.y, 5 + (1 - a) * 8, 0, Math.PI * 2);
      ctx.fill();
    } else if (e.kind === 'snap') {
      ctx.strokeStyle = `rgba(255, 90, 78, ${a})`;
      ctx.lineWidth = 2;
      for (let i = 0; i < 5; i++) {
        const an = (i * Math.PI * 2) / 5 + e.life;
        ctx.beginPath();
        ctx.moveTo(e.x + Math.cos(an) * 3, e.y + Math.sin(an) * 3);
        ctx.lineTo(e.x + Math.cos(an) * (10 + (1 - a) * 8), e.y + Math.sin(an) * (10 + (1 - a) * 8));
        ctx.stroke();
      }
    } else if (e.kind === 'confetti') {
      ctx.fillStyle = ['#ffb347', '#7ed491', '#4fc3f7', '#e5534b'][Math.floor(e.life * 10) % 4];
      ctx.fillRect(e.x - 3, e.y - 3, 6, 6);
    }
  }
}

function drawToolbar(ctx, game) {
  const barH = 64;
  const y = FIELD.height - barH;
  ctx.fillStyle = 'rgba(28, 22, 38, 0.92)';
  ctx.fillRect(0, y, FIELD.width, barH);
  ctx.strokeStyle = PALETTE.panelEdge;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, y);
  ctx.lineTo(FIELD.width, y);
  ctx.stroke();
  const slot = 118;
  const x0 = 14;
  TOOLS.forEach((tool, i) => {
    const x = x0 + i * slot;
    const selected = game.tool === tool.id;
    ctx.fillStyle = selected ? 'rgba(255, 179, 71, 0.22)' : 'rgba(255,255,255,0.04)';
    ctx.beginPath();
    ctx.roundRect(x, y + 8, slot - 8, 48, 8);
    ctx.fill();
    if (selected) {
      ctx.strokeStyle = PALETTE.accent;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(x, y + 8, slot - 8, 48, 8);
      ctx.stroke();
    }
    ctx.fillStyle = selected ? PALETTE.accent : PALETTE.text;
    ctx.font = 'bold 13px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(`${tool.key} ${tool.name}`, x + 8, y + 26);
    ctx.fillStyle = PALETTE.muted;
    ctx.font = '11px system-ui, sans-serif';
    ctx.fillText(tool.cost > 0 ? `${tool.cost} part${tool.cost > 1 ? 's' : ''}` : 'free', x + 8, y + 44);
  });
  ctx.fillStyle = PALETTE.muted;
  ctx.font = '12px system-ui, sans-serif';
  ctx.textAlign = 'right';
  const hint = TOOLS.find((t) => t.id === game.tool)?.hint ?? '';
  ctx.fillText(hint, FIELD.width - 14, y - 8);
}

function drawHud(ctx, game) {
  ctx.fillStyle = 'rgba(28, 22, 38, 0.85)';
  ctx.beginPath();
  ctx.roundRect(12, 12, 330, 52, 10);
  ctx.fill();
  ctx.fillStyle = PALETTE.text;
  ctx.font = 'bold 16px system-ui, sans-serif';
  ctx.textAlign = 'left';
  const modeName = { title: 'RIDGE RUNNER', build: 'BUILD — place parts', drive: 'DRIVE — reach the flag!', done: 'RUN OVER' }[game.mode];
  ctx.fillText(modeName, 24, 34);
  ctx.fillStyle = PALETTE.muted;
  ctx.font = '12px system-ui, sans-serif';
  ctx.fillText(`parts ${game.partsUsed}/${BUILD.budget}   time ${game.driveTime.toFixed(1)}s`, 24, 52);
  // Fuel gauge, top right.
  ctx.fillStyle = 'rgba(28, 22, 38, 0.85)';
  ctx.beginPath();
  ctx.roundRect(FIELD.width - 212, 12, 200, 52, 10);
  ctx.fill();
  ctx.fillStyle = PALETTE.muted;
  ctx.font = '12px system-ui, sans-serif';
  ctx.fillText('FUEL', FIELD.width - 200, 30);
  ctx.fillStyle = '#3a2a22';
  ctx.beginPath();
  ctx.roundRect(FIELD.width - 200, 36, 176, 14, 7);
  ctx.fill();
  ctx.fillStyle = game.fuel > 25 ? PALETTE.accent : PALETTE.danger;
  ctx.beginPath();
  ctx.roundRect(FIELD.width - 200, 36, 176 * (game.fuel / 100), 14, 7);
  ctx.fill();
  if (game.mode === 'drive') {
    const cargo = cargoState(game);
    ctx.fillStyle = cargo === 'intact' ? PALETTE.good : cargo === 'damaged' ? PALETTE.accent : PALETTE.danger;
    ctx.font = 'bold 13px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(cargo === 'intact' ? 'CARGO SAFE' : cargo === 'damaged' ? 'CARGO DAMAGED' : 'CARGO LOST', FIELD.width / 2, 34);
  }
  if (game.message && game.messageT > 0) {
    ctx.fillStyle = PALETTE.text;
    ctx.font = 'bold 15px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(game.message, FIELD.width / 2, 92);
  }
}

function drawTitle(ctx, game) {
  ctx.fillStyle = 'rgba(18, 12, 26, 0.55)';
  ctx.fillRect(0, 0, FIELD.width, FIELD.height);
  ctx.fillStyle = PALETTE.sun;
  ctx.font = 'bold 64px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('RIDGE RUNNER', FIELD.width / 2, 220);
  ctx.fillStyle = PALETTE.text;
  ctx.font = '22px system-ui, sans-serif';
  ctx.fillText('Build a rover. Drive the canyon. Deliver the cargo.', FIELD.width / 2, 268);
  ctx.fillStyle = PALETTE.muted;
  ctx.font = '16px system-ui, sans-serif';
  ctx.fillText('1–9 pick a tool · drag to place beams, springs and ropes · click for wheels, balloons and crates', FIELD.width / 2, 320);
  ctx.fillText('SPACE starts the drive · ← → or A / D throttle · R rebuild · M mute', FIELD.width / 2, 346);
  ctx.fillStyle = PALETTE.accent;
  ctx.font = 'bold 20px system-ui, sans-serif';
  ctx.fillText('Click or press Enter to start building', FIELD.width / 2, 420);
  if (game.best) {
    ctx.fillStyle = PALETTE.muted;
    ctx.font = '15px system-ui, sans-serif';
    ctx.fillText(`Best run: ${game.best.stars}★ · ${game.best.points} pts · ${game.best.time.toFixed(1)}s`, FIELD.width / 2, 460);
  }
}

function drawResult(ctx, game) {
  const r = game.result;
  ctx.fillStyle = 'rgba(18, 12, 26, 0.6)';
  ctx.fillRect(0, 0, FIELD.width, FIELD.height);
  ctx.fillStyle = PALETTE.text;
  ctx.font = 'bold 44px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(r.won ? 'FLAG REACHED!' : r.how === 'wrecked' ? 'WRECKED!' : 'OUT OF FUEL', FIELD.width / 2, 240);
  ctx.font = 'bold 40px system-ui, sans-serif';
  ctx.fillStyle = PALETTE.accent;
  ctx.fillText('★'.repeat(r.stars) + '☆'.repeat(3 - r.stars), FIELD.width / 2, 300);
  ctx.fillStyle = PALETTE.text;
  ctx.font = '19px system-ui, sans-serif';
  ctx.fillText(`${r.points} points · ${r.time.toFixed(1)}s · cargo ${r.cargo} · fuel ${Math.round(r.fuel)}% left`, FIELD.width / 2, 344);
  ctx.fillStyle = PALETTE.muted;
  ctx.font = '16px system-ui, sans-serif';
  ctx.fillText('B rebuilds the rover · Enter drives again', FIELD.width / 2, 392);
}

export function render(ctx, game) {
  const camX = game.cameraX;
  ctx.clearRect(0, 0, FIELD.width, FIELD.height);
  drawSky(ctx, camX);
  ctx.save();
  ctx.translate(-camX, 0);
  drawTerrain(ctx, camX);
  drawFlag(ctx, camX);
  const world = game.world;
  // Crates and cargo render as filled boxes; their diagonals stay hidden.
  for (const box of quadCorners(world, 'crate')) drawBox(ctx, box, false);
  for (const box of quadCorners(world, 'cargo')) drawBox(ctx, box, true);
  // Links: sticks, springs and ropes.
  for (const c of world.constraints) {
    if (!c.alive || !c.edge) continue;
    if (c.group === 'crate' || c.group === 'cargo') continue;
    const pa = world.particles[c.a];
    const pb = world.particles[c.b];
    if (!pa.alive || !pb.alive) continue;
    drawLink(ctx, pa, pb, c);
  }
  // Joints.
  for (const p of world.particles) {
    if (!p.alive || p.kind !== 'node') continue;
    ctx.fillStyle = '#e8e0d0';
    ctx.beginPath();
    ctx.arc(p.x, p.y, 3.5, 0, Math.PI * 2);
    ctx.fill();
  }
  for (const w of world.wheels) {
    const p = world.particles[w.p];
    if (p && p.alive) drawWheel(ctx, p, w.r, w.motor);
  }
  for (const b of world.balloons) {
    const p = world.particles[b.p];
    if (p && p.alive) drawBalloon(ctx, p);
  }
  drawEffects(ctx, game);
  // Ghost drag preview while placing a link.
  if (game.drag) {
    ctx.strokeStyle = 'rgba(255, 179, 71, 0.8)';
    ctx.setLineDash([8, 6]);
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(game.drag.x0, game.drag.y0);
    ctx.lineTo(game.drag.x1, game.drag.y1);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  ctx.restore();
  drawHud(ctx, game);
  if (game.mode === 'build') drawToolbar(ctx, game);
  if (game.mode === 'title') drawTitle(ctx, game);
  if (game.mode === 'done') drawResult(ctx, game);
  // Progress marker: how far along the course the rover is (drive and result only).
  if (game.mode === 'drive' || game.mode === 'done') {
    const rc = roverCenter(game);
    const progress = Math.max(0, Math.min(1, rc.x / DRIVE.flagX));
    ctx.fillStyle = 'rgba(28, 22, 38, 0.85)';
    ctx.beginPath();
    ctx.roundRect(FIELD.width / 2 - 130, FIELD.height - 14, 260, 8, 4);
    ctx.fill();
    ctx.fillStyle = PALETTE.accent;
    ctx.beginPath();
    ctx.roundRect(FIELD.width / 2 - 130, FIELD.height - 14, 260 * progress, 8, 4);
    ctx.fill();
  }
}
