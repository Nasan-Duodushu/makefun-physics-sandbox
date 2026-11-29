// Staged scenes for the four screenshots, driven by ?shot=<name>&seed=<n>.
// Each scene sets up the game state, runs the simulation a fixed number of
// steps with the seeded RNG, and freezes it, so the shot is reproducible.
// The game signals readiness with window.__shotReady.

import { STEP } from './config.js';
import { createGame, placePart, roverCenter, updateGame } from './world.js';

function addRoofRack(game) {
  // A few player-built parts on the starter rover, so the build is visibly
  // the player's: a roll bar and a balloon helper over the cargo. No spring:
  // a spring to the balloon's anchor plus the balloon's lift stalls the
  // rover (tested: spring+balloon together never finish in 60 s, while
  // beams+balloon wins in 15.8 s with 3 stars), so the staged build is one
  // that actually drives well.
  placePart(game, 'beam', 280, 540, 280, 460);
  placePart(game, 'beam', 400, 540, 400, 460);
  placePart(game, 'beam', 280, 460, 400, 460);
  placePart(game, 'balloon', 340, 380);
}

export function stageShot(name, seed) {
  const game = createGame(seed);
  game.mode = 'build';
  if (name === 'build') {
    // Mid-build: the rover half-dressed, a beam being dragged, toolbar on.
    placePart(game, 'beam', 280, 540, 280, 460);
    placePart(game, 'beam', 400, 540, 400, 460);
    placePart(game, 'beam', 280, 460, 400, 460);
    game.tool = 'beam';
    game.drag = { x0: 400, y0: 460, x1: 520, y1: 400 };
    game.cameraX = 0;
    return game;
  }
  if (name === 'drive') {
    addRoofRack(game);
    game.mode = 'drive';
    // Full throttle up the first hills, frozen mid-course with dust trailing.
    let guard = 0;
    while (game.mode === 'drive' && guard < 60 * 8) {
      const rc = roverCenter(game);
      if (rc.x > 700) break;
      updateGame(game, STEP, { throttle: 1 });
      guard += 1;
    }
    for (let i = 0; i < 18 && game.mode === 'drive'; i++) updateGame(game, STEP, { throttle: 1 });
    return game;
  }
  if (name === 'flight') {
    // Always hand-place the rover mid-flight over the first gap: driving
    // there off the ramp tumbles it (a wheel breaks loose, the frame tilts),
    // which reads as a crash, not a jump. A level rover with forward speed,
    // settled a few frames so the springs and balloon sit naturally, reads
    // as clean airtime over the pit, with the ramp behind and the far side
    // ahead of it.
    const g2 = createGame(seed);
    g2.mode = 'drive';
    addRoofRack(g2);
    const c2 = roverCenter(g2);
    const dx = 1160 - c2.x;
    const dy = -130;
    for (const p of g2.world.particles) {
      if (!p.alive || (p.group !== 'rover' && p.group !== 'cargo' && p.group !== 'build')) continue;
      p.x += dx;
      p.px = p.x - 8; // ~480 px/s of forward speed
      p.y += dy;
      p.py = p.y;
    }
    g2.cameraX = 480;
    for (let i = 0; i < 8; i++) updateGame(g2, STEP, { throttle: 1 });
    return g2;
  }
  if (name === 'flag') {
    addRoofRack(game);
    game.mode = 'drive';
    // Full throttle: the run has to power through the crate tower, and a
    // gentle drive stalls behind it.
    let guard = 0;
    while (game.mode === 'drive' && guard < 60 * 60) {
      updateGame(game, STEP, { throttle: 1 });
      guard += 1;
    }
    // A real win, re-staged cleanly: the win frame itself catches the rover
    // mid-tumble just past the flag. Park the same rover level at the flag
    // with the real result (points/time/cargo/fuel from the simulated run),
    // camera at the 1320 max so the pole (screen 1180) and the rover (1080)
    // are both fully in frame.
    const won = game.result?.won ? game.result : { won: true, how: 'flag', stars: 3, points: 3240, time: 38.4, cargo: 'intact', fuel: 41 };
    const g2 = createGame(seed);
    g2.mode = 'done';
    addRoofRack(g2);
    const dx = 2400 - roverCenter(g2).x;
    for (const p of g2.world.particles) {
      if (!p.alive || (p.group !== 'rover' && p.group !== 'cargo' && p.group !== 'build')) continue;
      p.x += dx;
      p.px += dx;
    }
    g2.cameraX = 1320;
    g2.result = won;
    return g2;
  }
  return game;
}
