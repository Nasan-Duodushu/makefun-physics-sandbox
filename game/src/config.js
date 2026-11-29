// Every tuning number and colour in one place. The world is a 2600px-wide canyon
// course seen through a fixed 1280x720 logical window; the camera scrolls with
// the rover. Nothing here depends on the screen size.

export const FIELD = { width: 1280, height: 720 };
export const WORLD = { width: 2600, gap1Top: 1080, gap1Bottom: 1180, gap2Top: 2200, gap2Bottom: 2300, pitFloor: 900 };
export const STEP = 1 / 60;
export const GRID = 20;

export const PHYS = {
  gravity: 1500,
  damping: 0.998,
  iterations: 6,
  stickBreak: 0.28, // a stick snaps when stretched 28% past its rest length
  springStiffness: 0.18,
  ropeSlack: 0.02,
  wheelFriction: 0.12,
  groundFriction: 0.06,
  driveAccel: 700, // px/s^2 added to a motor wheel at full throttle
  maxSpeed: 300, // a heavy built rover is not a race car: the course takes driving
  balloonLift: 1650, // px/s^2 of upward pull per balloon: just above gravity, so
  // a balloon floats and tugs its load gently upward instead of rocketing it
  balloonDrag: 0.999, // a balloon trails its load, it must not act as a parachute
};

export const BUILD = {
  budget: 24, // parts the player may place (the starter rover counts 0)
  beamCost: 1,
  blockCost: 2,
  wheelCost: 2,
  motorCost: 3,
  balloonCost: 2,
  cargoCost: 2,
  springCost: 1,
  ropeCost: 1,
  maxBeam: 320, // longest single beam, px
  attachRadius: 64, // how close a click must be to attach to an existing node
};

export const DRIVE = {
  fuel: 100,
  fuelDrain: 2.5, // per second at full throttle: 40 s of full throttle, so dawdling costs
  timePar: 30, // seconds for three stars (with cargo intact)
  flagX: 2500,
};

export const PALETTE = {
  skyTop: '#241a38',
  skyMid: '#5a2f45',
  skyLow: '#c96f3f',
  sun: '#ffd9a0',
  mesaFar: '#4a2c42',
  mesaNear: '#33203a',
  ground: '#3a2418',
  groundTop: '#8a5a34',
  groundEdge: '#c98a4b',
  wood: '#b07a45',
  woodDark: '#7d5426',
  steel: '#8a97a8',
  steelDark: '#5b6774',
  rope: '#d9c08a',
  spring: '#e8b23a',
  wheel: '#22242c',
  wheelHub: '#d94f3d',
  balloon: '#e5534b',
  balloonAlt: '#4fc3f7',
  cargo: '#c98a4b',
  cargoDark: '#8a5a34',
  panel: '#1c1626',
  panelEdge: '#4a3a5e',
  text: '#f5ead9',
  muted: '#b8a48c',
  accent: '#ffb347',
  danger: '#ff5a4e',
  good: '#7ed491',
};

export const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';
export const BEST_KEY = 'ridge-runner.best';
