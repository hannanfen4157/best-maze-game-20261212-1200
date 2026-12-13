// main.js — The Cartographer's Descent: state, input and the game loop.
//
// You are a cartographer with a lantern, descending through five procedurally
// grown labyrinths.  Each maze hides seal shards in its dead ends; carry
// enough of them to the gate and it opens.  Your field map fills in as you
// walk, the clock and your steps are counted, gems reward the detours, and
// lamp oil is always burning down — a dry lamp shrinks the world to a pace
// of stone.  Move with WASD/arrows, sprint with Shift, or click a charted
// corridor and she will walk the route herself.
//
// Screenshot scenes (?shot=start|explore|gate|win&seed=7) pin a fixed,
// fully-determined state and freeze the clock, so the entry's screenshots
// are exact renders of this code.

import { generateLevel, cellAt, collides, shortestPath, LEVELS } from './maze.js';
import { drawFrame, screenToCell, VIEW_W } from './render.js';
import { SoundBank } from './audio.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const sound = new SoundBank();

const params = new URLSearchParams(location.search);
const shotScene = params.get('shot');
const baseSeed = Number(params.get('seed')) || 7;

const WALK_SPEED = 3.45;    // cells per second
const SPRINT_SPEED = 5.3;
const PLAYER_RADIUS = 0.27; // cells
const OIL_FULL = 100;

const state = {
  mode: 'title', // title | playing | paused | help | levelComplete | win
  level: null,
  player: { x: 0.5, y: 0.5, facing: -Math.PI / 2, speedNow: 0 },
  keys: new Set(),
  path: [],
  elapsed: 0,
  steps: 0,
  lastCellKey: -1,
  score: 0,
  shardsCarried: 0,
  oil: OIL_FULL,
  lanternRadius: 4.6,
  particles: [],
  message: '',
  messageUntil: 0,
  bestTimes: loadBestTimes(),
  lastResult: null,
  totalTime: 0,
  totalSteps: 0,
  totalGems: 0,
  rank: '',
  gateWarnedAt: -9,
  seed: baseSeed,
};

function loadBestTimes() {
  try {
    return JSON.parse(localStorage.getItem('cartographer-best') || '{}');
  } catch {
    return {};
  }
}

function saveBestTimes() {
  try {
    localStorage.setItem('cartographer-best', JSON.stringify(state.bestTimes));
  } catch { /* storage may be unavailable; bests are a nicety */ }
}

function say(text, seconds = 3.2) {
  state.message = text;
  state.messageUntil = performance.now() / 1000 + seconds;
}

function revealAround(x, y, radius) {
  const level = state.level;
  const x0 = Math.max(0, Math.floor(x - radius - 1));
  const x1 = Math.min(level.cols - 1, Math.ceil(x + radius + 1));
  const y0 = Math.max(0, Math.floor(y - radius - 1));
  const y1 = Math.min(level.rows - 1, Math.ceil(y + radius + 1));
  for (let cy = y0; cy <= y1; cy++) {
    for (let cx = x0; cx <= x1; cx++) {
      const d = Math.hypot(cx + 0.5 - x, cy + 0.5 - y);
      if (d <= radius) level.explored.add(cy * level.cols + cx);
    }
  }
}

function startLevel(index) {
  state.level = generateLevel(index, state.seed);
  const s = state.level.start;
  state.player.x = s.x + 0.5;
  state.player.y = s.y + 0.5;
  state.player.facing = -Math.PI / 2;
  state.player.speedNow = 0;
  state.path = [];
  state.elapsed = 0;
  state.steps = 0;
  state.lastCellKey = s.y * state.level.cols + s.x;
  state.shardsCarried = 0;
  state.oil = OIL_FULL;
  state.particles = [];
  revealAround(state.player.x, state.player.y, 3.4);
}

function newDescent() {
  state.score = 0;
  state.totalTime = 0;
  state.totalSteps = 0;
  state.totalGems = 0;
  startLevel(0);
  state.mode = 'playing';
  say('Chart the maze. Shards hide in the dead ends.', 4);
}

function burst(x, y, color, count = 16, speed = 1.6) {
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2;
    const v = speed * (0.35 + Math.random() * 0.85);
    state.particles.push({
      x, y,
      vx: Math.cos(a) * v, vy: Math.sin(a) * v - 0.5,
      life: 0.7 + Math.random() * 0.5,
      maxLife: 1.1,
      size: 1.6 + Math.random() * 2.6,
      color,
    });
  }
}

function completeLevel() {
  const level = state.level;
  const charted = Math.round(100 * level.explored.size / (level.cols * level.rows));
  const gems = level.gems.filter((g) => g.taken).length;
  const bonus = Math.max(0, Math.round((level.parSeconds - state.elapsed) * 10)) + charted * 2;
  const levelScore = bonus + 500;
  state.score += levelScore;
  state.totalTime += state.elapsed;
  state.totalSteps += state.steps;
  state.totalGems += gems;
  const prevBest = state.bestTimes[level.index];
  if (!prevBest || state.elapsed < prevBest) {
    state.bestTimes[level.index] = Math.round(state.elapsed);
    saveBestTimes();
  }
  state.lastResult = {
    time: state.elapsed, steps: state.steps, charted, gems, bonus, levelScore,
  };
  burst(level.exit.x + 0.5, level.exit.y + 0.5, '#f3cd6b', 42, 2.6);
  if (level.index >= LEVELS.length - 1) {
    state.rank = rankFor(state.score);
    state.mode = 'win';
    sound.finalWin();
  } else {
    state.mode = 'levelComplete';
    sound.levelWin();
  }
}

function rankFor(score) {
  if (score >= 9500) return 'Grand Cartographer';
  if (score >= 7500) return 'Master of Labyrinths';
  if (score >= 5500) return 'Senior Surveyor';
  if (score >= 3800) return 'Field Cartographer';
  return 'Apprentice of the Descent';
}

function collectAt(item, reach) {
  return !item.taken &&
    Math.hypot(item.x + 0.5 - state.player.x, item.y + 0.5 - state.player.y) < reach;
}

function checkPickups() {
  const level = state.level;
  for (const gem of level.gems) {
    if (collectAt(gem, 0.55)) {
      gem.taken = true;
      state.score += 100;
      burst(gem.x + 0.5, gem.y + 0.5, '#a8e6d8', 12, 1.3);
      sound.gem();
      say('Gem pocketed. +100', 1.6);
    }
  }
  for (const shard of level.shards) {
    if (collectAt(shard, 0.6)) {
      shard.taken = true;
      state.shardsCarried++;
      state.score += 250;
      burst(shard.x + 0.5, shard.y + 0.5, '#f0c75e', 22, 1.9);
      sound.shard();
      if (state.shardsCarried >= level.shardsNeeded) {
        say('The seal breaks — the way out stands open!', 4);
        sound.gateOpen();
        revealAround(level.exit.x + 0.5, level.exit.y + 0.5, 2.2);
      } else {
        say('Seal shard ' + state.shardsCarried + ' of ' + level.shardsNeeded + ' carried. +250', 3);
      }
    }
  }
  for (const oil of level.oils) {
    if (collectAt(oil, 0.55)) {
      oil.taken = true;
      state.oil = Math.min(OIL_FULL, state.oil + 45);
      burst(oil.x + 0.5, oil.y + 0.5, '#ffb347', 12, 1.2);
      sound.oil();
      say('Lamp oil topped up.', 2);
    }
  }
  // The gate itself.
  const exitDist = Math.hypot(
    level.exit.x + 0.5 - state.player.x, level.exit.y + 0.5 - state.player.y);
  if (exitDist < 0.52) {
    if (state.shardsCarried >= level.shardsNeeded) {
      completeLevel();
    } else if (state.elapsed - state.gateWarnedAt > 2.4) {
      state.gateWarnedAt = state.elapsed;
      sound.gateLocked();
      say('Sealed. The gate needs ' + level.shardsNeeded +
        ' shards — you carry ' + state.shardsCarried + '.', 3.4);
    }
  }
}

function movePlayer(dt) {
  const p = state.player;
  let vx = 0, vy = 0;
  const k = state.keys;
  if (k.has('arrowleft') || k.has('a')) vx -= 1;
  if (k.has('arrowright') || k.has('d')) vx += 1;
  if (k.has('arrowup') || k.has('w')) vy -= 1;
  if (k.has('arrowdown') || k.has('s')) vy += 1;

  const sprinting = k.has('shift');
  if (vx !== 0 || vy !== 0) {
    state.path = []; // hands on the keys override click-to-walk
    const len = Math.hypot(vx, vy);
    vx /= len; vy /= len;
  } else if (state.path.length > 0) {
    const target = state.path[0];
    const tx = target.x + 0.5, ty = target.y + 0.5;
    const dx = tx - p.x, dy = ty - p.y;
    const d = Math.hypot(dx, dy);
    if (d < 0.09) {
      state.path.shift();
    } else {
      vx = dx / d; vy = dy / d;
    }
  }

  const speed = sprinting ? SPRINT_SPEED : WALK_SPEED;
  p.speedNow = (vx !== 0 || vy !== 0) ? speed : 0;
  if (p.speedNow === 0) return;

  p.facing = Math.atan2(vy, vx);
  const level = state.level;
  // Axis-separated movement gives clean wall sliding.
  const nx = p.x + vx * speed * dt;
  if (!collides(level, nx, p.y, PLAYER_RADIUS)) p.x = nx;
  else if (vx !== 0 && state.path.length === 0) sound.bump();
  const ny = p.y + vy * speed * dt;
  if (!collides(level, p.x, ny, PLAYER_RADIUS)) p.y = ny;
  else if (vy !== 0 && state.path.length === 0) sound.bump();

  sound.step(sprinting);
  // Oil burns with effort: sprinting is thirsty work.
  state.oil = Math.max(0, state.oil - dt * (sprinting ? 1.05 : 0.55));

  // Count a step each time a new cell is entered.
  const cellKey = Math.floor(p.y) * level.cols + Math.floor(p.x);
  if (cellKey !== state.lastCellKey) {
    state.lastCellKey = cellKey;
    state.steps++;
  }
}

let moteTimer = 0;

function update(dt) {
  // Dust motes drift through the lantern light.
  moteTimer -= dt;
  if (moteTimer <= 0 && state.mode === 'playing') {
    moteTimer = 0.22;
    const a = Math.random() * Math.PI * 2;
    const r = Math.random() * state.lanternRadius * 0.8;
    state.particles.push({
      x: state.player.x + Math.cos(a) * r,
      y: state.player.y + Math.sin(a) * r,
      vx: (Math.random() - 0.5) * 0.14, vy: -0.08 - Math.random() * 0.1,
      life: 1.6, maxLife: 1.6, size: 1.1, color: 'rgba(255,220,150,0.55)',
    });
  }
  // Particles always drift, even behind panels.
  for (const pt of state.particles) {
    pt.x += pt.vx * dt;
    pt.y += pt.vy * dt;
    pt.vy += 1.4 * dt;
    pt.life -= dt;
  }
  state.particles = state.particles.filter((pt) => pt.life > 0);

  // Lantern radius follows the oil: full lamp, wide world; dry lamp, a pace.
  const targetRadius = 1.9 + 2.9 * (state.oil / OIL_FULL);
  state.lanternRadius += (targetRadius - state.lanternRadius) * Math.min(1, dt * 3);

  if (state.mode !== 'playing') return;
  state.elapsed += dt;
  movePlayer(dt);
  revealAround(state.player.x, state.player.y, state.lanternRadius * 0.82);
  checkPickups();
}

// --- Input -----------------------------------------------------------------

const GAME_KEYS = new Set([
  'arrowleft', 'arrowright', 'arrowup', 'arrowdown', 'w', 'a', 's', 'd', ' ',
]);

window.addEventListener('keydown', (event) => {
  const key = event.key.toLowerCase();
  if (GAME_KEYS.has(key)) event.preventDefault();
  sound.ensure();
  if (event.repeat) return;

  if (key === 'm') {
    sound.setMuted(!sound.muted);
    say(sound.muted ? 'Sound off.' : 'Sound on.', 1.6);
    return;
  }
  if (key === 'h') {
    if (state.mode === 'playing') state.mode = 'help';
    else if (state.mode === 'help') state.mode = 'playing';
    return;
  }
  if (key === 'p' || key === 'escape') {
    if (state.mode === 'playing') state.mode = 'paused';
    else if (state.mode === 'paused' || state.mode === 'help') state.mode = 'playing';
    return;
  }
  if (key === 'r' && (state.mode === 'playing' || state.mode === 'paused')) {
    const index = state.level.index;
    startLevel(index);
    state.mode = 'playing';
    say('The level resets. The map is blank again.', 2.6);
    return;
  }
  if (key === 'enter' || key === ' ') {
    if (state.mode === 'title') newDescent();
    else if (state.mode === 'levelComplete') {
      startLevel(state.level.index + 1);
      state.mode = 'playing';
      say(state.level.name + ' — deeper still.', 3.4);
    } else if (state.mode === 'win') {
      state.seed = (state.seed * 31 + 17) % 100000;
      state.mode = 'title';
      startLevel(0);
    }
    return;
  }
  state.keys.add(key === 'shift' ? 'shift' : key);
});

window.addEventListener('keyup', (event) => {
  state.keys.delete(event.key.toLowerCase());
});
window.addEventListener('blur', () => state.keys.clear());

canvas.addEventListener('pointerdown', (event) => {
  sound.ensure();
  if (state.mode === 'title') { newDescent(); return; }
  if (state.mode === 'levelComplete' || state.mode === 'win') {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    return;
  }
  if (state.mode !== 'playing') return;
  const rect = canvas.getBoundingClientRect();
  const sx = (event.clientX - rect.left) * (canvas.width / rect.width);
  const sy = (event.clientY - rect.top) * (canvas.height / rect.height);
  if (sx > VIEW_W) return; // clicks in the journal do nothing
  const cellPos = screenToCell(state, sx, sy);
  const target = cellAt(state.level, Math.floor(cellPos.x), Math.floor(cellPos.y));
  if (!target) return;
  if (!state.level.explored.has(target.y * state.level.cols + target.x)) {
    say('Uncharted stone — walk there first, then the map remembers.', 2.8);
    return;
  }
  const here = cellAt(state.level, Math.floor(state.player.x), Math.floor(state.player.y));
  const route = shortestPath(state.level, here, target);
  if (route && route.length > 1) {
    state.path = route.slice(1);
    say('Walking the charted route…', 1.6);
  }
});

// --- Screenshot scenes -----------------------------------------------------
// Each scene builds a real run state through the same code paths as play:
// the map is revealed by walking the solution route, treasure is collected,
// the clock and counters hold plausible mid-run values.  Animation time is
// frozen so the render is exact.

function walkRouteReveal(fraction) {
  const level = state.level;
  const route = shortestPath(level, level.start, level.exit);
  const upto = Math.max(1, Math.floor(route.length * fraction));
  for (let i = 0; i < upto; i++) {
    revealAround(route[i].x + 0.5, route[i].y + 0.5, 3.1);
  }
  const here = route[upto - 1];
  const ahead = route[Math.min(upto, route.length - 1)];
  state.player.x = here.x + 0.5;
  state.player.y = here.y + 0.5;
  state.player.facing = Math.atan2(ahead.y - here.y, ahead.x - here.x);
  state.lastCellKey = here.y * level.cols + here.x;
  return route;
}

function takeSome(items, count) {
  let taken = 0;
  for (const item of items) {
    if (taken >= count) break;
    if (state.level.explored.has(item.y * state.level.cols + item.x)) {
      item.taken = true;
      taken++;
    }
  }
  return taken;
}

function setupShot(scene) {
  if (scene === 'start') {
    startLevel(0);
    state.mode = 'title';
    state.elapsed = 0;
    state.oil = OIL_FULL;
    // The title floats over a generous pool of lantern light, so the first
    // screenshot already shows stone, corridors and the chart beginning.
    state.lanternRadius = 5.6;
    revealAround(state.player.x, state.player.y, 5.2);
  } else if (scene === 'explore') {
    startLevel(1);
    state.mode = 'playing';
    walkRouteReveal(0.46);
    // A detour into a side corridor, so the map shows real exploration.
    const gems = takeSome(state.level.gems, 4);
    const shards = takeSome(state.level.shards, 1);
    state.shardsCarried = shards;
    state.score = gems * 100 + shards * 250;
    state.elapsed = 84;
    state.steps = 137;
    state.oil = 71;
    state.lanternRadius = 1.9 + 2.9 * 0.71;
    say('Seal shard 1 of ' + state.level.shardsNeeded + ' carried. +250', 99);
  } else if (scene === 'gate') {
    startLevel(3);
    state.mode = 'playing';
    walkRouteReveal(0.93);
    const gems = takeSome(state.level.gems, 9);
    for (const shard of state.level.shards) shard.taken = true;
    state.shardsCarried = state.level.shards.length;
    state.score = gems * 100 + state.shardsCarried * 250 + 500;
    state.elapsed = 148;
    state.steps = 318;
    state.oil = 44;
    state.lanternRadius = 1.9 + 2.9 * 0.44;
    revealAround(state.level.exit.x + 0.5, state.level.exit.y + 0.5, 3.4);
    say('The seal breaks — the way out stands open!', 99);
  } else if (scene === 'win') {
    startLevel(4);
    // The whole tomb charted: every cell inked on the field map.
    for (const cell of state.level.cells) {
      state.level.explored.add(cell.y * state.level.cols + cell.x);
    }
    walkRouteReveal(1);
    state.player.x = state.level.exit.x + 0.5;
    state.player.y = state.level.exit.y + 0.5;
    for (const gem of state.level.gems) gem.taken = true;
    for (const shard of state.level.shards) shard.taken = true;
    state.shardsCarried = state.level.shards.length;
    state.elapsed = 231;
    state.steps = 402;
    state.oil = 38;
    state.score = 8640;
    state.totalTime = 902;
    state.totalSteps = 1688;
    state.totalGems = 57;
    state.rank = rankFor(state.score);
    state.mode = 'win';
  }
}

// --- Boot and loop ----------------------------------------------------------

if (shotScene) {
  setupShot(shotScene);
  drawFrame(ctx, state, 12.5); // frozen instant, exact render
} else {
  startLevel(0);
  state.mode = 'title';
  let last = performance.now();
  const frame = (now) => {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    update(dt);
    drawFrame(ctx, state, now / 1000);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
