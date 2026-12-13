// maze.js — growing the labyrinth and reasoning about it.
//
// A level is a grid of cells.  Each cell knows which of its four walls stand.
// Generation is a randomised depth-first carve (recursive backtracker) which
// yields a perfect maze — exactly one route between any two cells — and then
// a "braid" pass knocks through a few extra walls so later levels gain loops:
// a wrong turn can be recovered from, but the short way is never obvious.
//
// On top of the carved grid we place the run's furniture: the sealed exit
// gate at the far end of the longest walk, seal shards in dead ends (the gate
// opens only once enough are carried), gems worth score, and flasks of lamp
// oil.  Breadth-first search supplies distances, the solution length used for
// par time, and the click-to-walk pathfinding.

import { makeRng } from './rng.js';

export const DIRS = [
  { dx: 0, dy: -1, wall: 'n', opposite: 's' },
  { dx: 1, dy: 0, wall: 'e', opposite: 'w' },
  { dx: 0, dy: 1, wall: 's', opposite: 'n' },
  { dx: -1, dy: 0, wall: 'w', opposite: 'e' },
];

export const LEVELS = [
  { name: 'I · The Sunken Hedge', cols: 17, rows: 13, braid: 0.04, shards: 2, gems: 8, oil: 2,
    theme: { floorA: '#31452a', floorB: '#283a23', wall: '#4a6e3e', wallTop: '#6f9a55', trim: '#b5d18f', fog: '#0c140c' } },
  { name: 'II · The Flooded Vaults', cols: 21, rows: 15, braid: 0.07, shards: 3, gems: 11, oil: 3,
    theme: { floorA: '#2a3f4a', floorB: '#22343f', wall: '#40687a', wallTop: '#5f93a8', trim: '#a5d4e4', fog: '#0a141c' } },
  { name: 'III · The Ember Galleries', cols: 25, rows: 17, braid: 0.10, shards: 3, gems: 14, oil: 3,
    theme: { floorA: '#473227', floorB: '#3b291e', wall: '#74482f', wallTop: '#a36c45', trim: '#eeb67e', fog: '#170d08' } },
  { name: 'IV · The Drowned Library', cols: 29, rows: 19, braid: 0.13, shards: 4, gems: 17, oil: 4,
    theme: { floorA: '#362e4e', floorB: '#2c2542', wall: '#55487e', wallTop: '#7d6ab5', trim: '#c4b6ec', fog: '#0e0c1e' } },
  { name: 'V · The Cartographer\'s Tomb', cols: 33, rows: 21, braid: 0.16, shards: 5, gems: 20, oil: 4,
    theme: { floorA: '#403a26', floorB: '#342f1f', wall: '#6e623a', wallTop: '#a08e54', trim: '#eed99c', fog: '#141108' } },
];

function blankGrid(cols, rows) {
  const cells = [];
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      cells.push({ x, y, walls: { n: true, e: true, s: true, w: true }, visited: false });
    }
  }
  return cells;
}

export function cellAt(level, x, y) {
  if (x < 0 || y < 0 || x >= level.cols || y >= level.rows) return null;
  return level.cells[y * level.cols + x];
}

function carvePerfectMaze(level, rng) {
  const { cols, rows, cells } = level;
  const start = cells[0];
  start.visited = true;
  const stack = [start];
  while (stack.length > 0) {
    const cur = stack[stack.length - 1];
    const options = [];
    for (const d of DIRS) {
      const nx = cur.x + d.dx, ny = cur.y + d.dy;
      if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
      const next = cells[ny * cols + nx];
      if (!next.visited) options.push({ d, next });
    }
    if (options.length === 0) { stack.pop(); continue; }
    const { d, next } = options[Math.floor(rng.next() * options.length)];
    cur.walls[d.wall] = false;
    next.walls[d.opposite] = false;
    next.visited = true;
    stack.push(next);
  }
}

function braidLoops(level, rng, amount) {
  // Knock through a share of the remaining interior walls, preferring walls
  // beside dead ends so cul-de-sacs become choices instead of pure taxes.
  const candidates = [];
  for (const cell of level.cells) {
    for (const d of DIRS) {
      if (!cell.walls[d.wall]) continue;
      const nx = cell.x + d.dx, ny = cell.y + d.dy;
      const next = cellAt(level, nx, ny);
      if (!next) continue;
      if (d.wall === 'w' || d.wall === 'n') continue; // count each wall once
      const deadness = (openCount(cell) === 1 ? 2 : 0) + (openCount(next) === 1 ? 2 : 0);
      candidates.push({ cell, next, d, score: deadness + rng.next() });
    }
  }
  candidates.sort((a, b) => b.score - a.score);
  const knock = Math.floor(candidates.length * amount);
  for (let i = 0; i < knock; i++) {
    const { cell, next, d } = candidates[i];
    cell.walls[d.wall] = false;
    next.walls[d.opposite] = false;
  }
}

export function openCount(cell) {
  let n = 0;
  for (const d of DIRS) if (!cell.walls[d.wall]) n++;
  return n;
}

export function neighbours(level, cell) {
  const out = [];
  for (const d of DIRS) {
    if (cell.walls[d.wall]) continue;
    const next = cellAt(level, cell.x + d.dx, cell.y + d.dy);
    if (next) out.push(next);
  }
  return out;
}

// Breadth-first distances from one cell to everywhere, plus the parent map
// needed to rebuild a shortest route.
export function flood(level, from) {
  const dist = new Map();
  const parent = new Map();
  const key = (c) => c.y * level.cols + c.x;
  const queue = [from];
  dist.set(key(from), 0);
  for (let head = 0; head < queue.length; head++) {
    const cur = queue[head];
    for (const next of neighbours(level, cur)) {
      if (dist.has(key(next))) continue;
      dist.set(key(next), dist.get(key(cur)) + 1);
      parent.set(key(next), cur);
      queue.push(next);
    }
  }
  return { dist, parent, key };
}

export function shortestPath(level, from, to) {
  const { dist, parent, key } = flood(level, from);
  if (!dist.has(key(to))) return null;
  const path = [to];
  let cur = to;
  while (cur !== from) {
    cur = parent.get(key(cur));
    path.push(cur);
  }
  return path.reverse();
}

function farthestCell(level, from) {
  const { dist, key } = flood(level, from);
  let best = from, bestDist = -1;
  for (const cell of level.cells) {
    const d = dist.get(key(cell)) ?? -1;
    if (d > bestDist) { bestDist = d; best = cell; }
  }
  return { cell: best, dist: bestDist };
}

function placeFurniture(level, rng, spec) {
  const { dist, key } = flood(level, level.start);
  const taken = new Set([key(level.start), key(level.exit)]);
  const deadEnds = level.cells.filter(
    (c) => openCount(c) === 1 && !taken.has(key(c)) && (dist.get(key(c)) ?? 0) > 4);
  const shuffledDead = rng.shuffle(deadEnds);
  const open = rng.shuffle(level.cells.filter(
    (c) => !taken.has(key(c)) && (dist.get(key(c)) ?? 0) > 3));

  const take = (pool, count) => {
    const got = [];
    for (const cell of pool) {
      if (got.length >= count) break;
      if (taken.has(key(cell))) continue;
      taken.add(key(cell));
      got.push({ x: cell.x, y: cell.y, taken: false, phase: rng.range(0, Math.PI * 2) });
    }
    return got;
  };

  // Shards hide in dead ends first: the detour is the price of the gate.
  level.shards = take(shuffledDead.concat(open), spec.shards);
  level.gems = take(open.concat(shuffledDead), spec.gems);
  level.oils = take(open, spec.oil);
  // The gate needs most, not all, of the shards — one may stay lost.
  level.shardsNeeded = Math.max(1, spec.shards - 1);
}

export function generateLevel(levelIndex, seed) {
  const spec = LEVELS[Math.min(levelIndex, LEVELS.length - 1)];
  const rng = makeRng(seed * 7919 + levelIndex * 104729 + 17);
  const level = {
    index: levelIndex,
    name: spec.name,
    cols: spec.cols,
    rows: spec.rows,
    theme: spec.theme,
    cells: blankGrid(spec.cols, spec.rows),
    explored: new Set(),
    shards: [], gems: [], oils: [], shardsNeeded: 1,
  };
  carvePerfectMaze(level, rng);
  braidLoops(level, rng, spec.braid);

  level.start = cellAt(level, 0, spec.rows - 1);
  // The way out sits at the far end of the longest walk from the entrance,
  // so the solution crosses the whole map the player has been drawing.
  const far = farthestCell(level, level.start);
  level.exit = far.cell;
  level.solutionLength = far.dist;
  // Par: a brisk walk of the solution plus shard detours, in seconds.
  level.parSeconds = Math.round(level.solutionLength * 0.62 + spec.shards * 14);

  placeFurniture(level, rng, spec);
  return level;
}

// Is the point (in cell coordinates) inside a wall?  Walls are drawn as thick
// slabs centred on cell edges; collision uses the same slab half-thickness so
// what you see is exactly what stops you.
export const WALL_HALF = 0.155;

export function collides(level, px, py, radius) {
  const cx = Math.floor(px), cy = Math.floor(py);
  for (let gy = cy - 1; gy <= cy + 1; gy++) {
    for (let gx = cx - 1; gx <= cx + 1; gx++) {
      const cell = cellAt(level, gx, gy);
      if (!cell) {
        // Outside the grid is solid rock.
        if (px > gx - radius && px < gx + 1 + radius && py > gy - radius && py < gy + 1 + radius) return true;
        continue;
      }
      if (cell.walls.n && circleHitsSlab(px, py, radius, gx - WALL_HALF, gy - WALL_HALF, gx + 1 + WALL_HALF, gy + WALL_HALF)) return true;
      if (cell.walls.s && circleHitsSlab(px, py, radius, gx - WALL_HALF, gy + 1 - WALL_HALF, gx + 1 + WALL_HALF, gy + 1 + WALL_HALF)) return true;
      if (cell.walls.w && circleHitsSlab(px, py, radius, gx - WALL_HALF, gy - WALL_HALF, gx + WALL_HALF, gy + 1 + WALL_HALF)) return true;
      if (cell.walls.e && circleHitsSlab(px, py, radius, gx + 1 - WALL_HALF, gy - WALL_HALF, gx + 1 + WALL_HALF, gy + 1 + WALL_HALF)) return true;
    }
  }
  return false;
}

function circleHitsSlab(px, py, r, x0, y0, x1, y1) {
  const nx = Math.max(x0, Math.min(px, x1));
  const ny = Math.max(y0, Math.min(py, y1));
  const dx = px - nx, dy = py - ny;
  return dx * dx + dy * dy < r * r;
}
