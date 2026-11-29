// Mouse and keyboard. The canvas stretches to the window; every pointer position
// is mapped back into the 1280x720 logical field, then into world coordinates
// with the camera. Link tools (beam, spring, rope) are drag-to-place; the rest
// are click-to-place; the bottom toolbar is clicked to switch tools.

import { FIELD } from './config.js';
import { TOOLS, eraseAt, flash, placePart, snapToGrid } from './world.js';

const LINK_TOOLS = new Set(['beam', 'spring', 'rope']);

export function attachInput(canvas, game, audio) {
  const state = {
    keys: new Set(),
    throttle: 0,
    muted: false,
    pointerDown: false,
  };

  function toLogical(e) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * FIELD.width,
      y: ((e.clientY - rect.top) / rect.height) * FIELD.height,
    };
  }

  function toWorld(p) {
    return { x: p.x + game.cameraX, y: p.y };
  }

  function toolbarToolAt(p) {
    if (p.y < FIELD.height - 64) return null;
    const slot = 118;
    const index = Math.floor((p.x - 14) / slot);
    if (index < 0 || index >= TOOLS.length) return null;
    if (p.x - 14 - index * slot > slot - 8) return null;
    return TOOLS[index].id;
  }

  canvas.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    audio.unlock();
    const p = toLogical(e);
    if (game.mode === 'title') {
      game.mode = 'build';
      return;
    }
    if (game.mode === 'done') return;
    if (game.mode !== 'build') return;
    const tool = toolbarToolAt(p);
    if (tool) {
      game.tool = tool;
      return;
    }
    const w = toWorld(p);
    state.pointerDown = true;
    if (game.tool === 'erase') {
      const r = eraseAt(game, w.x, w.y);
      if (!r.ok) flash(game, r.why);
      state.pointerDown = false;
      return;
    }
    if (LINK_TOOLS.has(game.tool)) {
      game.drag = { x0: snapToGrid(w.x), y0: snapToGrid(w.y), x1: snapToGrid(w.x), y1: snapToGrid(w.y) };
    } else {
      const r = placePart(game, game.tool, snapToGrid(w.x), snapToGrid(w.y));
      if (!r.ok) flash(game, r.why);
      state.pointerDown = false;
    }
  });

  canvas.addEventListener('pointermove', (e) => {
    const p = toLogical(e);
    const w = toWorld(p);
    game.ghost = { x: snapToGrid(w.x), y: snapToGrid(w.y) };
    if (game.drag) {
      game.drag.x1 = snapToGrid(w.x);
      game.drag.y1 = snapToGrid(w.y);
    }
  });

  canvas.addEventListener('pointerup', (e) => {
    if (!game.drag) return;
    const d = game.drag;
    game.drag = null;
    state.pointerDown = false;
    const r = placePart(game, game.tool, d.x0, d.y0, d.x1, d.y1);
    if (!r.ok) flash(game, r.why);
  });

  window.addEventListener('keydown', (e) => {
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', ' '].includes(e.key)) e.preventDefault();
    if (e.repeat) return;
    state.keys.add(e.key.toLowerCase());
    audio.unlock();
    if (game.mode === 'title' && (e.key === 'Enter' || e.key === ' ')) {
      game.mode = 'build';
      return;
    }
    if (e.key >= '1' && e.key <= '9') {
      const tool = TOOLS[Number(e.key) - 1];
      if (tool && game.mode === 'build') game.tool = tool.id;
    }
    if (e.key === ' ') {
      if (game.mode === 'build') startDrive(game);
      return;
    }
    if (e.key.toLowerCase() === 'r') {
      game.reset();
      return;
    }
    if (e.key.toLowerCase() === 'b' && (game.mode === 'drive' || game.mode === 'done')) {
      game.backToBuild();
      return;
    }
    if (e.key === 'Enter' && game.mode === 'done') {
      startDrive(game);
      return;
    }
    if (e.key.toLowerCase() === 'm') {
      state.muted = !state.muted;
      audio.setMuted(state.muted);
      flash(game, state.muted ? 'sound off' : 'sound on');
    }
  });

  window.addEventListener('keyup', (e) => {
    state.keys.delete(e.key.toLowerCase());
  });

  return state;
}

export function startDrive(game) {
  game.mode = 'drive';
  game.driveTime = 0;
  game.fuel = 100;
  game.result = null;
}

export function readThrottle(state) {
  const k = state.keys;
  let t = 0;
  if (k.has('arrowright') || k.has('d')) t += 1;
  if (k.has('arrowleft') || k.has('a')) t -= 1;
  return t;
}
