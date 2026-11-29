// Boot and the fixed-step loop. The game runs on a 1280x720 logical canvas
// scaled to the window. ?shot=<name>&seed=<n> stages a frozen scene instead of
// the title screen, for screenshots; window.__shotReady tells the driver the
// scene is settled. Best run is kept in this browser only.

import { BEST_KEY, FIELD, STEP } from './config.js';
import { createAudio } from './audio.js';
import { attachInput, readThrottle } from './input.js';
import { render } from './render.js';
import { stageShot } from './shots.js';
import { createGame, updateGame } from './world.js';

const params = new URLSearchParams(location.search);
const shotName = params.get('shot');
const seed = Number(params.get('seed') ?? 1) || 1;

const canvas = document.getElementById('game');
canvas.width = FIELD.width;
canvas.height = FIELD.height;
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');

const audio = createAudio();
let game;
if (shotName) {
  game = stageShot(shotName, seed);
} else {
  game = createGame(seed);
  try {
    const saved = JSON.parse(localStorage.getItem(BEST_KEY) ?? 'null');
    if (saved) game.best = saved;
  } catch {
    // No saved best: first visit.
  }
}
const input = attachInput(canvas, game, audio);
// Exposed for the screenshot driver and local debugging: camera, rover, mode.
window.__game = game;

let accumulator = 0;
let last = performance.now();
let announced = '';
let prevMode = game.mode;

function announce(text) {
  if (text === announced) return;
  announced = text;
  statusEl.textContent = text;
}

function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (!shotName) {
    accumulator += dt;
    while (accumulator >= STEP) {
      const inputState = { throttle: game.mode === 'drive' ? readThrottle(input) : 0 };
      updateGame(game, STEP, inputState);
      accumulator -= STEP;
    }
    for (const e of game.audioEvents.splice(0)) {
      if (e.type === 'snap') audio.snap();
    }
    if (game.mode === 'done' && prevMode !== 'done' && game.result?.won) audio.win();
    prevMode = game.mode;
    // Engine hum follows the rover's speed while driving.
    if (game.mode === 'drive') {
      let vx = 0;
      for (const p of game.world.particles) {
        if (p.alive && p.group === 'rover') vx += Math.abs(p.x - p.px) / STEP;
      }
      audio.engine(vx, readThrottle(input) !== 0);
    } else {
      audio.engine(0, false);
    }
    if (game.mode === 'done' && game.result?.won) {
      try {
        const best = JSON.parse(localStorage.getItem(BEST_KEY) ?? 'null');
        if (!best || game.result.points > best.points) {
          localStorage.setItem(BEST_KEY, JSON.stringify({
            stars: game.result.stars,
            points: game.result.points,
            time: game.result.time,
          }));
          game.best = { stars: game.result.stars, points: game.result.points, time: game.result.time };
        }
      } catch {
        // Storage unavailable: the run still counts.
      }
    }
    announce(
      game.mode === 'title'
        ? 'Ridge Runner: build a rover, drive the canyon, deliver the cargo.'
        : game.mode === 'build'
          ? `Build mode. ${game.partsUsed} of 24 parts used. Press Space to drive.`
          : game.mode === 'drive'
            ? `Driving. Fuel ${Math.round(game.fuel)} percent. Time ${game.driveTime.toFixed(0)} seconds.`
            : game.result?.won
              ? `Flag reached. ${game.result.stars} stars, ${game.result.points} points.`
              : 'Run over. Press B to rebuild.',
    );
  }
  render(ctx, game);
  if (shotName) window.__shotReady = true;
  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
