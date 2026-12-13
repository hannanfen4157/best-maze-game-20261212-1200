// render.js — drawing the descent.
//
// The frame is split in two: the lantern-lit maze on the left, camera
// following the cartographer through fog that only lifts where she has
// walked, and her field journal on the right — the parchment map filling in
// cell by cell, the run's clock and step count, shards, gems, lamp oil and a
// compass that always knows roughly where the way out lies.
//
// Everything is drawn with canvas paths; there are no image assets.  Stone
// tint, cracks and moss come from a per-cell hash so decoration is stable
// frame to frame.

import { cellAt, WALL_HALF } from './maze.js';
import { cellNoise } from './rng.js';

export const VIEW_W = 884;
export const VIEW_H = 720;
export const SIDE_X = 884;
export const SIDE_W = 1280 - SIDE_X;
export const TILE = 56;

const INK = '#e8dcc0';
const INK_DIM = '#a89a7c';
const GOLD = '#e3b959';
const PARCH = '#e6d7b4';

export function formatTime(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return m + ':' + String(r).padStart(2, '0');
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function cameraFor(state) {
  const level = state.level;
  const worldW = level.cols * TILE, worldH = level.rows * TILE;
  let cx = state.player.x * TILE - VIEW_W / 2;
  let cy = state.player.y * TILE - VIEW_H / 2;
  cx = worldW <= VIEW_W ? (worldW - VIEW_W) / 2 : Math.max(0, Math.min(cx, worldW - VIEW_W));
  cy = worldH <= VIEW_H ? (worldH - VIEW_H) / 2 : Math.max(0, Math.min(cy, worldH - VIEW_H));
  return { x: cx, y: cy };
}

export function screenToCell(state, sx, sy) {
  const cam = cameraFor(state);
  return { x: (sx + cam.x) / TILE, y: (sy + cam.y) / TILE };
}

function visibility(state, cell) {
  // 1 = in lantern light now, 0.45 = remembered, 0 = never seen.
  const dx = cell.x + 0.5 - state.player.x;
  const dy = cell.y + 0.5 - state.player.y;
  const d = Math.hypot(dx, dy);
  const radius = state.lanternRadius;
  if (d < radius) return 1 - 0.22 * (d / radius);
  if (state.level.explored.has(cell.y * state.level.cols + cell.x)) return 0.62;
  return 0;
}

function drawFloorAndWalls(ctx, state, cam, t) {
  const level = state.level;
  const theme = level.theme;
  ctx.fillStyle = theme.fog;
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  // Faint uncharted stone: a whisper of texture in the dark, no information.
  ctx.fillStyle = 'rgba(232,220,192,0.045)';
  const speck = 46;
  for (let gy = -1; gy < VIEW_H / speck + 1; gy++) {
    for (let gx = -1; gx < VIEW_W / speck + 1; gx++) {
      const wx = gx + Math.floor(cam.x / speck), wy = gy + Math.floor(cam.y / speck);
      const px = gx * speck - (cam.x % speck) + cellNoise(wx, wy, 21) * speck;
      const py = gy * speck - (cam.y % speck) + cellNoise(wx, wy, 22) * speck;
      ctx.beginPath(); ctx.arc(px, py, 1.6, 0, Math.PI * 2); ctx.fill();
    }
  }

  const x0 = Math.max(0, Math.floor(cam.x / TILE) - 1);
  const y0 = Math.max(0, Math.floor(cam.y / TILE) - 1);
  const x1 = Math.min(level.cols - 1, Math.ceil((cam.x + VIEW_W) / TILE) + 1);
  const y1 = Math.min(level.rows - 1, Math.ceil((cam.y + VIEW_H) / TILE) + 1);

  // Floors first, so wall slabs can overhang them.
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const cell = cellAt(level, x, y);
      const vis = visibility(state, cell);
      if (vis <= 0) continue;
      const sx = x * TILE - cam.x, sy = y * TILE - cam.y;
      ctx.globalAlpha = vis;
      ctx.fillStyle = (x + y) % 2 === 0 ? theme.floorA : theme.floorB;
      ctx.fillRect(sx, sy, TILE, TILE);
      // Worn flagstone seams and speckle.
      ctx.strokeStyle = 'rgba(0,0,0,0.25)';
      ctx.lineWidth = 1;
      ctx.strokeRect(sx + 0.5, sy + 0.5, TILE - 1, TILE - 1);
      const n = cellNoise(x, y, 3);
      if (n > 0.55) {
        ctx.fillStyle = 'rgba(255,255,255,0.05)';
        const px = sx + 8 + cellNoise(x, y, 4) * (TILE - 16);
        const py = sy + 8 + cellNoise(x, y, 5) * (TILE - 16);
        ctx.beginPath(); ctx.arc(px, py, 2 + n * 3, 0, Math.PI * 2); ctx.fill();
      }
      if (n < 0.22) {
        // A crack wandering across the stone.
        ctx.strokeStyle = 'rgba(0,0,0,0.35)';
        ctx.beginPath();
        let px = sx + cellNoise(x, y, 6) * TILE, py = sy;
        ctx.moveTo(px, py);
        for (let i = 0; i < 3; i++) {
          px += (cellNoise(x, y, 7 + i) - 0.5) * 22;
          py += TILE / 3;
          ctx.lineTo(px, py);
        }
        ctx.stroke();
      }
    }
  }
  ctx.globalAlpha = 1;

  // Entrance marker: a worn rug where the descent began.
  drawEntrance(ctx, state, cam);

  // Walls as raised slabs with a lit top edge.
  const half = WALL_HALF * TILE;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const cell = cellAt(level, x, y);
      const vis = Math.max(visibility(state, cell),
        ...[[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => {
          const n = cellAt(level, x + dx, y + dy);
          return n ? visibility(state, n) : 0;
        }));
      if (vis <= 0) continue;
      const sx = x * TILE - cam.x, sy = y * TILE - cam.y;
      const tint = 0.9 + cellNoise(x, y, 11) * 0.2;
      ctx.globalAlpha = vis;
      const slab = (rx, ry, rw, rh) => {
        ctx.fillStyle = 'rgba(0,0,0,0.45)';
        ctx.fillRect(rx, ry + 4, rw, rh);
        ctx.fillStyle = shade(theme.wall, tint);
        ctx.fillRect(rx, ry, rw, rh);
        ctx.fillStyle = shade(theme.wallTop, tint);
        ctx.fillRect(rx, ry, rw, Math.min(5, rh));
        ctx.fillStyle = 'rgba(255,255,255,0.10)';
        ctx.fillRect(rx, ry, rw, 2);
      };
      if (cell.walls.n) slab(sx - half, sy - half, TILE + half * 2, half * 2);
      if (cell.walls.s) slab(sx - half, sy + TILE - half, TILE + half * 2, half * 2);
      if (cell.walls.w) slab(sx - half, sy - half, half * 2, TILE + half * 2);
      if (cell.walls.e) slab(sx + TILE - half, sy - half, half * 2, TILE + half * 2);
      // Corner posts where walls meet, capped with trim.
      const post = (px, py) => {
        ctx.fillStyle = shade(theme.wallTop, tint * 1.08);
        ctx.beginPath(); ctx.arc(px, py, half + 1, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = theme.trim;
        ctx.globalAlpha = vis * 0.55;
        ctx.beginPath(); ctx.arc(px, py - 2, 2.2, 0, Math.PI * 2); ctx.fill();
        ctx.globalAlpha = vis;
      };
      if (cell.walls.n || cell.walls.w) post(sx, sy);
      if (cell.walls.n || cell.walls.e) post(sx + TILE, sy);
      if (cell.walls.s || cell.walls.w) post(sx, sy + TILE);
      if (cell.walls.s || cell.walls.e) post(sx + TILE, sy + TILE);
    }
  }
  ctx.globalAlpha = 1;
}

function shade(hex, factor) {
  const n = parseInt(hex.slice(1), 16);
  const r = Math.min(255, Math.round(((n >> 16) & 255) * factor));
  const g = Math.min(255, Math.round(((n >> 8) & 255) * factor));
  const b = Math.min(255, Math.round((n & 255) * factor));
  return 'rgb(' + r + ',' + g + ',' + b + ')';
}

function drawEntrance(ctx, state, cam) {
  const s = state.level.start;
  const cell = cellAt(state.level, s.x, s.y);
  const vis = visibility(state, cell);
  if (vis <= 0) return;
  const sx = s.x * TILE - cam.x, sy = s.y * TILE - cam.y;
  ctx.globalAlpha = vis;
  ctx.fillStyle = '#6e2f35';
  roundRect(ctx, sx + 7, sy + 10, TILE - 14, TILE - 20, 5); ctx.fill();
  ctx.strokeStyle = GOLD; ctx.lineWidth = 1.6;
  roundRect(ctx, sx + 11, sy + 14, TILE - 22, TILE - 28, 4); ctx.stroke();
  ctx.fillStyle = INK;
  ctx.font = '11px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.fillText('IN', sx + TILE / 2, sy + TILE / 2 + 4);
  ctx.globalAlpha = 1;
}

function drawGem(ctx, x, y, r, t, phase) {
  const bob = Math.sin(t * 2.4 + phase) * 2.5;
  const hues = ['#7fd4c1', '#8fb7e8', '#d48fd0', '#a8d47f'];
  const color = hues[Math.floor(phase * 10) % hues.length];
  ctx.save();
  ctx.translate(x, y + bob);
  ctx.shadowColor = color; ctx.shadowBlur = 12;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(0, -r); ctx.lineTo(r * 0.72, -r * 0.15); ctx.lineTo(0, r); ctx.lineTo(-r * 0.72, -r * 0.15);
  ctx.closePath(); ctx.fill();
  ctx.shadowBlur = 0;
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.beginPath();
  ctx.moveTo(0, -r); ctx.lineTo(r * 0.36, -r * 0.15); ctx.lineTo(0, r * 0.3); ctx.lineTo(-r * 0.36, -r * 0.15);
  ctx.closePath(); ctx.fill();
  ctx.restore();
}

function drawShard(ctx, x, y, t, phase) {
  const bob = Math.sin(t * 2 + phase) * 3;
  ctx.save();
  ctx.translate(x, y + bob);
  ctx.rotate(Math.sin(t * 1.4 + phase) * 0.25);
  ctx.shadowColor = GOLD; ctx.shadowBlur = 16;
  ctx.fillStyle = '#f0c75e';
  ctx.beginPath();
  ctx.moveTo(0, -15); ctx.lineTo(10, 8); ctx.lineTo(0, 15); ctx.lineTo(-10, 8);
  ctx.closePath(); ctx.fill();
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#fff3cf';
  ctx.beginPath();
  ctx.moveTo(0, -15); ctx.lineTo(5, 4); ctx.lineTo(0, 9); ctx.lineTo(-5, 4);
  ctx.closePath(); ctx.fill();
  ctx.restore();
}

function drawOilFlask(ctx, x, y, t, phase) {
  const bob = Math.sin(t * 2.2 + phase) * 2;
  ctx.save();
  ctx.translate(x, y + bob);
  ctx.shadowColor = '#ffb347'; ctx.shadowBlur = 10;
  ctx.fillStyle = '#c96f2e';
  roundRect(ctx, -7, -4, 14, 16, 5); ctx.fill();
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#8a4a1c';
  ctx.fillRect(-3, -11, 6, 8);
  ctx.fillStyle = '#ffd9a0';
  ctx.beginPath(); ctx.arc(0, 4, 3.4, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

function drawExitGate(ctx, state, cam, t) {
  const level = state.level;
  const cell = cellAt(level, level.exit.x, level.exit.y);
  const vis = visibility(state, cell);
  if (vis <= 0) return;
  const sx = level.exit.x * TILE - cam.x + TILE / 2;
  const sy = level.exit.y * TILE - cam.y + TILE / 2;
  const open = state.shardsCarried >= level.shardsNeeded;
  ctx.globalAlpha = vis;
  // Plinth and arch.
  ctx.fillStyle = 'rgba(0,0,0,0.4)';
  ctx.beginPath(); ctx.ellipse(sx, sy + 20, 24, 7, 0, 0, Math.PI * 2); ctx.fill();
  const grad = ctx.createRadialGradient(sx, sy, 2, sx, sy, 30);
  if (open) {
    grad.addColorStop(0, '#fff6d8');
    grad.addColorStop(0.45, '#f3cd6b');
    grad.addColorStop(1, 'rgba(243,205,107,0)');
  } else {
    grad.addColorStop(0, '#5a6b7d');
    grad.addColorStop(0.6, '#33414f');
    grad.addColorStop(1, 'rgba(51,65,79,0)');
  }
  ctx.fillStyle = grad;
  ctx.beginPath(); ctx.arc(sx, sy, 30, 0, Math.PI * 2); ctx.fill();
  // Swirling portal rings.
  for (let i = 0; i < 3; i++) {
    ctx.strokeStyle = open ? 'rgba(255,240,200,0.85)' : 'rgba(160,180,200,0.5)';
    ctx.lineWidth = 2.4 - i * 0.5;
    ctx.beginPath();
    const r = 9 + i * 6 + Math.sin(t * 3 + i) * 1.6;
    const a0 = t * (1.6 + i * 0.5) * (i % 2 ? -1 : 1);
    ctx.arc(sx, sy, r, a0, a0 + Math.PI * 1.45);
    ctx.stroke();
  }
  // Stone posts with braziers.
  for (const side of [-1, 1]) {
    const px = sx + side * 23;
    ctx.fillStyle = '#4a4234';
    roundRect(ctx, px - 5, sy - 22, 10, 44, 3); ctx.fill();
    ctx.fillStyle = '#6b5f45';
    roundRect(ctx, px - 7, sy - 27, 14, 8, 3); ctx.fill();
    const flame = 4 + Math.sin(t * 9 + side * 2) * 1.3;
    ctx.fillStyle = open ? '#ffd76b' : '#7d8ea0';
    ctx.shadowColor = ctx.fillStyle; ctx.shadowBlur = open ? 14 : 4;
    ctx.beginPath();
    ctx.moveTo(px, sy - 27 - flame * 2);
    ctx.quadraticCurveTo(px + flame, sy - 27, px, sy - 24);
    ctx.quadraticCurveTo(px - flame, sy - 27, px, sy - 27 - flame * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
  }
  if (!open) {
    // Chains across the gate, one link per missing shard.
    ctx.strokeStyle = '#20262e';
    ctx.lineWidth = 4;
    for (const off of [-9, 9]) {
      ctx.beginPath();
      ctx.moveTo(sx - 23, sy + off - 8);
      ctx.quadraticCurveTo(sx, sy + off + 6, sx + 23, sy + off - 8);
      ctx.stroke();
    }
    ctx.fillStyle = '#20262e';
    roundRect(ctx, sx - 7, sy - 8, 14, 16, 3); ctx.fill();
    ctx.fillStyle = GOLD;
    ctx.beginPath(); ctx.arc(sx, sy - 1, 3, 0, Math.PI * 2); ctx.fill();
    ctx.fillRect(sx - 1.4, sy - 1, 2.8, 6);
  }
  ctx.fillStyle = open ? '#fff0c0' : INK_DIM;
  ctx.font = 'bold 12px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.fillText(open ? 'WAY OUT — OPEN' : 'WAY OUT · SEALED', sx, sy - 38);
  ctx.globalAlpha = 1;
}

function drawItems(ctx, state, cam, t) {
  const level = state.level;
  const place = (item, draw) => {
    if (item.taken) return;
    const cell = cellAt(level, item.x, item.y);
    const vis = visibility(state, cell);
    if (vis <= 0.42) return; // treasure only glints in lantern light
    ctx.globalAlpha = Math.min(1, vis + 0.25);
    draw((item.x + 0.5) * TILE - cam.x, (item.y + 0.5) * TILE - cam.y);
    ctx.globalAlpha = 1;
  };
  for (const gem of level.gems) place(gem, (x, y) => drawGem(ctx, x, y, 9, t, gem.phase));
  for (const oil of level.oils) place(oil, (x, y) => drawOilFlask(ctx, x, y, t, oil.phase));
  for (const shard of level.shards) place(shard, (x, y) => drawShard(ctx, x, y, t, shard.phase));
}

function drawPathHint(ctx, state, cam) {
  if (!state.path || state.path.length === 0) return;
  ctx.fillStyle = 'rgba(227,185,89,0.5)';
  for (const cell of state.path) {
    const sx = (cell.x + 0.5) * TILE - cam.x;
    const sy = (cell.y + 0.5) * TILE - cam.y;
    ctx.beginPath(); ctx.arc(sx, sy, 3.2, 0, Math.PI * 2); ctx.fill();
  }
}

function drawPlayer(ctx, state, cam, t) {
  const p = state.player;
  const sx = p.x * TILE - cam.x, sy = p.y * TILE - cam.y;
  ctx.save();
  ctx.translate(sx, sy);
  ctx.scale(1.22, 1.22);
  ctx.translate(-sx, -sy);
  const moving = p.speedNow > 0.2;
  const bob = moving ? Math.sin(t * 11) * 1.8 : Math.sin(t * 2) * 0.7;
  // Shadow.
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  ctx.beginPath(); ctx.ellipse(sx, sy + 15, 13, 5, 0, 0, Math.PI * 2); ctx.fill();
  // Cloak.
  const cloak = ctx.createLinearGradient(sx, sy - 16, sx, sy + 16);
  cloak.addColorStop(0, '#7a4a63');
  cloak.addColorStop(1, '#4c2c40');
  ctx.fillStyle = cloak;
  ctx.beginPath();
  ctx.moveTo(sx, sy - 17 + bob * 0.4);
  ctx.quadraticCurveTo(sx + 14, sy - 6, sx + 12, sy + 15);
  ctx.quadraticCurveTo(sx, sy + 19, sx - 12, sy + 15);
  ctx.quadraticCurveTo(sx - 14, sy - 6, sx, sy - 17 + bob * 0.4);
  ctx.fill();
  ctx.strokeStyle = 'rgba(227,185,89,0.65)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(sx - 11, sy + 13);
  ctx.quadraticCurveTo(sx, sy + 17.5, sx + 11, sy + 13);
  ctx.stroke();
  // Hood and face in shadow.
  ctx.fillStyle = '#5d3750';
  ctx.beginPath(); ctx.arc(sx, sy - 9 + bob * 0.4, 9.5, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#e9c39a';
  ctx.beginPath(); ctx.arc(sx + Math.cos(p.facing) * 2.5, sy - 8 + bob * 0.4 + Math.sin(p.facing) * 1.5, 5.6, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#2c1c26';
  ctx.beginPath(); ctx.arc(sx + Math.cos(p.facing) * 4.4, sy - 9 + bob * 0.4 + Math.sin(p.facing) * 2.2, 1.3, 0, Math.PI * 2); ctx.fill();
  // Satchel with the map scroll.
  ctx.fillStyle = '#8a6a3b';
  roundRect(ctx, sx - 15, sy + 2, 8, 10, 2); ctx.fill();
  ctx.fillStyle = PARCH;
  ctx.fillRect(sx - 14, sy - 3, 6, 6);
  // Lantern held out toward the facing direction.
  const lx = sx + Math.cos(p.facing) * 17;
  const ly = sy + 4 + Math.sin(p.facing) * 10 + bob;
  ctx.strokeStyle = '#3a2c1c'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(sx + Math.cos(p.facing) * 8, sy + 2); ctx.lineTo(lx, ly - 6); ctx.stroke();
  ctx.fillStyle = '#2e2a24';
  roundRect(ctx, lx - 5.5, ly - 7, 11, 14, 2.5); ctx.fill();
  const flicker = 0.85 + Math.sin(t * 13) * 0.08 + Math.sin(t * 29) * 0.05;
  ctx.fillStyle = 'rgba(255,196,86,' + flicker.toFixed(3) + ')';
  roundRect(ctx, lx - 3.6, ly - 4.5, 7.2, 9, 2); ctx.fill();
  ctx.fillStyle = '#fff3cf';
  ctx.beginPath(); ctx.arc(lx, ly, 2, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

function drawParticles(ctx, state, cam) {
  for (const pt of state.particles) {
    const sx = pt.x * TILE - cam.x, sy = pt.y * TILE - cam.y;
    ctx.globalAlpha = Math.max(0, Math.min(1, pt.life / pt.maxLife));
    ctx.fillStyle = pt.color;
    ctx.beginPath(); ctx.arc(sx, sy, pt.size, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawLanternLight(ctx, state, cam, t) {
  const p = state.player;
  const sx = p.x * TILE - cam.x, sy = p.y * TILE - cam.y;
  const r = state.lanternRadius * TILE * (1 + Math.sin(t * 7) * 0.012);
  const glow = ctx.createRadialGradient(sx, sy, 10, sx, sy, r);
  glow.addColorStop(0, 'rgba(255,190,90,0.20)');
  glow.addColorStop(0.55, 'rgba(255,170,80,0.07)');
  glow.addColorStop(1, 'rgba(255,160,60,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  // Darkness pressing in beyond the light.
  const dark = ctx.createRadialGradient(sx, sy, r * 0.55, sx, sy, r * 1.35);
  dark.addColorStop(0, 'rgba(4,6,10,0)');
  dark.addColorStop(1, 'rgba(4,6,10,0.55)');
  ctx.fillStyle = dark;
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
}

function drawMinimap(ctx, state, x, y, w, h) {
  const level = state.level;
  // Parchment card.
  ctx.fillStyle = '#171d26';
  roundRect(ctx, x - 6, y - 6, w + 12, h + 12, 8); ctx.fill();
  ctx.strokeStyle = 'rgba(214,178,106,0.4)'; ctx.lineWidth = 1;
  roundRect(ctx, x - 6, y - 6, w + 12, h + 12, 8); ctx.stroke();
  ctx.fillStyle = '#10151d';
  ctx.fillRect(x, y, w, h);

  const cw = w / level.cols, ch = h / level.rows;
  const cell = Math.min(cw, ch);
  const ox = x + (w - cell * level.cols) / 2;
  const oy = y + (h - cell * level.rows) / 2;

  for (const c of level.cells) {
    const seen = level.explored.has(c.y * level.cols + c.x);
    if (!seen) continue;
    const px = ox + c.x * cell, py = oy + c.y * cell;
    ctx.fillStyle = PARCH;
    ctx.fillRect(px, py, cell + 0.5, cell + 0.5);
  }
  // Ink walls around explored cells.
  ctx.strokeStyle = '#4a3b26';
  ctx.lineWidth = Math.max(1, cell * 0.16);
  ctx.beginPath();
  for (const c of level.cells) {
    if (!level.explored.has(c.y * level.cols + c.x)) continue;
    const px = ox + c.x * cell, py = oy + c.y * cell;
    if (c.walls.n) { ctx.moveTo(px, py); ctx.lineTo(px + cell, py); }
    if (c.walls.s) { ctx.moveTo(px, py + cell); ctx.lineTo(px + cell, py + cell); }
    if (c.walls.w) { ctx.moveTo(px, py); ctx.lineTo(px, py + cell); }
    if (c.walls.e) { ctx.moveTo(px + cell, py); ctx.lineTo(px + cell, py + cell); }
  }
  ctx.stroke();

  const mark = (cx, cy, draw) => draw(ox + (cx + 0.5) * cell, oy + (cy + 0.5) * cell);
  // Entrance, shards and gems already found.
  mark(level.start.x, level.start.y, (px, py) => {
    ctx.fillStyle = '#6e2f35';
    ctx.beginPath(); ctx.arc(px, py, cell * 0.3, 0, Math.PI * 2); ctx.fill();
  });
  for (const shard of level.shards) {
    if (shard.taken || !level.explored.has(shard.y * level.cols + shard.x)) continue;
    mark(shard.x, shard.y, (px, py) => {
      ctx.fillStyle = '#c98f1d';
      ctx.beginPath();
      ctx.moveTo(px, py - cell * 0.36); ctx.lineTo(px + cell * 0.3, py + cell * 0.3);
      ctx.lineTo(px - cell * 0.3, py + cell * 0.3); ctx.closePath(); ctx.fill();
    });
  }
  // The way out is inked once its cell has been seen — or once the seal is
  // broken, when the gate's light can be felt through the stone.
  const exitSeen = level.explored.has(level.exit.y * level.cols + level.exit.x);
  const sealBroken = state.shardsCarried >= level.shardsNeeded;
  if (exitSeen || sealBroken) {
    mark(level.exit.x, level.exit.y, (px, py) => {
      ctx.fillStyle = '#1d7a4f';
      ctx.beginPath(); ctx.arc(px, py, cell * 0.42, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#eafff2';
      ctx.font = 'bold ' + Math.max(8, cell * 0.8) + 'px Georgia, serif';
      ctx.textAlign = 'center';
      ctx.fillText('✦', px, py + cell * 0.28);
    });
  }
  // The cartographer herself, ringed in red ink.
  const px = ox + state.player.x * cell, py = oy + state.player.y * cell;
  ctx.fillStyle = '#b03040';
  ctx.beginPath(); ctx.arc(px, py, Math.max(3, cell * 0.34), 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = 1.4;
  ctx.beginPath(); ctx.arc(px, py, Math.max(3, cell * 0.34), 0, Math.PI * 2); ctx.stroke();
  ctx.strokeStyle = '#b03040';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(px, py);
  ctx.lineTo(px + Math.cos(state.player.facing) * cell * 0.8, py + Math.sin(state.player.facing) * cell * 0.8);
  ctx.stroke();
}

function statBlock(ctx, x, y, label, value, color) {
  ctx.textAlign = 'left';
  ctx.fillStyle = INK_DIM;
  ctx.font = '11px Georgia, serif';
  ctx.fillText(label, x, y);
  ctx.fillStyle = color || INK;
  ctx.font = 'bold 27px Georgia, serif';
  ctx.fillText(value, x, y + 29);
}

function drawSidebar(ctx, state, t) {
  const level = state.level;
  const grad = ctx.createLinearGradient(SIDE_X, 0, 1280, 0);
  grad.addColorStop(0, '#141a23');
  grad.addColorStop(1, '#0e131b');
  ctx.fillStyle = grad;
  ctx.fillRect(SIDE_X, 0, SIDE_W, VIEW_H);
  ctx.fillStyle = 'rgba(214,178,106,0.5)';
  ctx.fillRect(SIDE_X, 0, 2, VIEW_H);

  const x = SIDE_X + 24;
  const w = SIDE_W - 48;
  ctx.textAlign = 'left';
  ctx.fillStyle = GOLD;
  ctx.font = 'bold 19px Georgia, serif';
  ctx.fillText('THE CARTOGRAPHER\'S', x, 36);
  ctx.fillText('DESCENT', x, 58);
  ctx.fillStyle = INK_DIM;
  ctx.font = 'italic 14px Georgia, serif';
  ctx.fillText(level.name, x, 82);

  // The map that fills as you go.
  ctx.fillStyle = INK_DIM;
  ctx.font = '11px Georgia, serif';
  const pct = Math.round(100 * level.explored.size / (level.cols * level.rows));
  ctx.fillText('FIELD MAP — ' + pct + '% CHARTED', x, 108);
  drawMinimap(ctx, state, x, 118, w, 252);

  // Timed and counted.
  statBlock(ctx, x, 412, 'TIME', formatTime(state.elapsed), INK);
  statBlock(ctx, x + 118, 412, 'STEPS', String(state.steps), INK);
  statBlock(ctx, x + 236, 412, 'SCORE', String(state.score), GOLD);
  ctx.fillStyle = INK_DIM;
  ctx.font = '12px Georgia, serif';
  ctx.fillText('par ' + formatTime(level.parSeconds) + ' · best ' +
    (state.bestTimes[level.index] ? formatTime(state.bestTimes[level.index]) : '—'), x, 458);

  // Seal shards.
  ctx.fillStyle = INK_DIM;
  ctx.font = '11px Georgia, serif';
  ctx.fillText('SEAL SHARDS — GATE NEEDS ' + level.shardsNeeded, x, 490);
  for (let i = 0; i < level.shards.length; i++) {
    const sx = x + 16 + i * 34, sy = 516;
    const held = i < state.shardsCarried;
    ctx.save();
    ctx.translate(sx, sy);
    ctx.fillStyle = held ? '#f0c75e' : 'rgba(232,220,192,0.16)';
    if (held) { ctx.shadowColor = GOLD; ctx.shadowBlur = 10; }
    ctx.beginPath();
    ctx.moveTo(0, -13); ctx.lineTo(9, 7); ctx.lineTo(0, 13); ctx.lineTo(-9, 7);
    ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  const gemsGot = level.gems.filter((g) => g.taken).length;
  ctx.fillStyle = INK;
  ctx.font = 'bold 17px Georgia, serif';
  ctx.fillText('◆ ' + gemsGot + ' / ' + level.gems.length + ' gems', x + 190, 522);

  // Lamp oil.
  ctx.fillStyle = INK_DIM;
  ctx.font = '11px Georgia, serif';
  ctx.fillText('LAMP OIL', x, 552);
  ctx.fillStyle = 'rgba(232,220,192,0.14)';
  roundRect(ctx, x, 560, w, 12, 6); ctx.fill();
  const oilFrac = Math.max(0, Math.min(1, state.oil / 100));
  ctx.fillStyle = oilFrac < 0.22 ? '#d45a4a' : '#e8a33d';
  if (oilFrac > 0) { roundRect(ctx, x, 560, Math.max(12, w * oilFrac), 12, 6); ctx.fill(); }

  // Compass to the way out.
  const dx = level.exit.x + 0.5 - state.player.x;
  const dy = level.exit.y + 0.5 - state.player.y;
  const angle = Math.atan2(dy, dx);
  const cx = x + 26, cy = 622;
  ctx.strokeStyle = 'rgba(214,178,106,0.55)';
  ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.arc(cx, cy, 24, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = INK_DIM;
  ctx.font = '10px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.fillText('N', cx, cy - 28);
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angle);
  ctx.fillStyle = state.shardsCarried >= level.shardsNeeded ? '#57c98a' : GOLD;
  ctx.beginPath();
  ctx.moveTo(19, 0); ctx.lineTo(-6, -6); ctx.lineTo(-2, 0); ctx.lineTo(-6, 6);
  ctx.closePath(); ctx.fill();
  ctx.restore();
  ctx.textAlign = 'left';
  ctx.fillStyle = INK;
  ctx.font = '14px Georgia, serif';
  const gateLine = state.shardsCarried >= level.shardsNeeded
    ? 'The gate stands open — follow the needle.'
    : 'The gate is sealed. Shards hide in dead ends.';
  ctx.fillText(gateLine, x + 62, cy - 2);
  ctx.fillStyle = INK_DIM;
  ctx.font = '12px Georgia, serif';
  ctx.fillText('way out ≈ ' + Math.round(Math.hypot(dx, dy)) + ' paces ' + compassWord(angle), x + 62, cy + 18);

  // Message line and controls.
  if (state.message && t < state.messageUntil) {
    ctx.fillStyle = 'rgba(20,26,35,0.9)';
    roundRect(ctx, x, 656, w, 26, 6); ctx.fill();
    ctx.fillStyle = '#ffe9b0';
    ctx.font = 'italic 14px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.fillText(state.message, x + w / 2, 674);
    ctx.textAlign = 'left';
  }
  ctx.fillStyle = 'rgba(168,154,124,0.85)';
  ctx.font = '12px Georgia, serif';
  ctx.fillText('WASD / arrows move · Shift sprint · click to walk', x, 700);
  ctx.fillText('P pause · R restart · H help · M mute', x, 716);
}

function compassWord(angle) {
  const words = ['east', 'south-east', 'south', 'south-west', 'west', 'north-west', 'north', 'north-east'];
  const idx = Math.round(((angle * 180 / Math.PI) + 360) / 45) % 8;
  return words[idx];
}

function panel(ctx, w, h) {
  const x = (VIEW_W - w) / 2, y = (VIEW_H - h) / 2;
  ctx.fillStyle = 'rgba(10,13,19,0.88)';
  roundRect(ctx, x, y, w, h, 14); ctx.fill();
  ctx.strokeStyle = 'rgba(214,178,106,0.65)';
  ctx.lineWidth = 1.6;
  roundRect(ctx, x, y, w, h, 14); ctx.stroke();
  ctx.strokeStyle = 'rgba(214,178,106,0.25)';
  roundRect(ctx, x + 7, y + 7, w - 14, h - 14, 10); ctx.stroke();
  return { x, y };
}

function drawTitle(ctx, state, t) {
  ctx.fillStyle = 'rgba(6,8,12,0.45)';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  const { x, y } = panel(ctx, 620, 430);
  ctx.textAlign = 'center';
  const cx = x + 310;
  ctx.fillStyle = GOLD;
  ctx.font = '15px Georgia, serif';
  ctx.fillText('· A LANTERN-LIT MAZE ·', cx, y + 52);
  ctx.fillStyle = INK;
  ctx.font = 'bold 46px Georgia, serif';
  ctx.fillText('The Cartographer\'s', cx, y + 104);
  ctx.fillText('Descent', cx, y + 154);
  ctx.fillStyle = INK_DIM;
  ctx.font = 'italic 16px Georgia, serif';
  ctx.fillText('Five labyrinths lie below. Chart each one, break its seal,', cx, y + 192);
  ctx.fillText('and walk out before your lamp dies.', cx, y + 214);

  const rows = [
    ['◆', 'Gather seal shards from the dead ends — the gate needs them.'],
    ['✦', 'Your field map fills in as you walk. The needle knows the way out.'],
    ['◐', 'Lamp oil burns down; a dry lamp sees barely a pace ahead.'],
  ];
  ctx.textAlign = 'left';
  rows.forEach(([glyph, text], i) => {
    const ry = y + 252 + i * 34;
    ctx.fillStyle = GOLD;
    ctx.font = 'bold 18px Georgia, serif';
    ctx.fillText(glyph, x + 52, ry);
    ctx.fillStyle = INK;
    ctx.font = '15px Georgia, serif';
    ctx.fillText(text, x + 84, ry);
  });

  const pulse = 0.75 + Math.sin(t * 3.2) * 0.25;
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(255,233,176,' + pulse.toFixed(3) + ')';
  ctx.font = 'bold 20px Georgia, serif';
  ctx.fillText('Press ENTER or click to descend', cx, y + 386);
  ctx.fillStyle = INK_DIM;
  ctx.font = '13px Georgia, serif';
  ctx.fillText('WASD / arrows · Shift sprint · click a corridor to walk there', cx, y + 410);
}

function drawHelp(ctx) {
  ctx.fillStyle = 'rgba(6,8,12,0.55)';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  const { x, y } = panel(ctx, 560, 420);
  ctx.textAlign = 'left';
  ctx.fillStyle = GOLD;
  ctx.font = 'bold 26px Georgia, serif';
  ctx.fillText('The cartographer\'s handbook', x + 40, y + 52);
  const lines = [
    ['Move', 'WASD or arrow keys — smooth, eight-way'],
    ['Sprint', 'Hold Shift (burns oil faster)'],
    ['Walk to', 'Click any charted corridor; she finds the route'],
    ['Goal', 'Carry enough seal shards to the gate, then step through'],
    ['Shards', 'Hidden in dead ends. One may stay lost — the rest may not'],
    ['Gems', 'Worth 100 each; the clock and your steps are counted too'],
    ['Oil', 'Flasks refill the lamp. Empty means a very small world'],
    ['Pause / restart', 'P or Esc · R restarts the level'],
  ];
  lines.forEach(([k, v], i) => {
    const ry = y + 96 + i * 36;
    ctx.fillStyle = GOLD;
    ctx.font = 'bold 15px Georgia, serif';
    ctx.fillText(k, x + 40, ry);
    ctx.fillStyle = INK;
    ctx.font = '15px Georgia, serif';
    ctx.fillText(v, x + 190, ry);
  });
  ctx.textAlign = 'center';
  ctx.fillStyle = INK_DIM;
  ctx.font = 'italic 14px Georgia, serif';
  ctx.fillText('Press H or Esc to return to the maze', x + 280, y + 396);
}

function drawPause(ctx) {
  ctx.fillStyle = 'rgba(6,8,12,0.55)';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  const { x, y } = panel(ctx, 380, 190);
  ctx.textAlign = 'center';
  ctx.fillStyle = INK;
  ctx.font = 'bold 34px Georgia, serif';
  ctx.fillText('Paused', x + 190, y + 74);
  ctx.fillStyle = INK_DIM;
  ctx.font = 'italic 15px Georgia, serif';
  ctx.fillText('The lamp waits. The clock waits.', x + 190, y + 106);
  ctx.fillStyle = '#ffe9b0';
  ctx.font = 'bold 16px Georgia, serif';
  ctx.fillText('P / Esc to resume · R to restart', x + 190, y + 148);
}

function drawLevelComplete(ctx, state, t) {
  ctx.fillStyle = 'rgba(6,8,12,0.5)';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  const { x, y } = panel(ctx, 520, 400);
  const cx = x + 260;
  const r = state.lastResult;
  ctx.textAlign = 'center';
  ctx.fillStyle = GOLD;
  ctx.font = '15px Georgia, serif';
  ctx.fillText('✦ THE GATE SWINGS WIDE ✦', cx, y + 50);
  ctx.fillStyle = INK;
  ctx.font = 'bold 36px Georgia, serif';
  ctx.fillText(state.level.name.split('·')[1].trim() + ' charted', cx, y + 96);
  const rows = [
    ['Time', formatTime(r.time) + '  (par ' + formatTime(state.level.parSeconds) + ')'],
    ['Steps counted', String(r.steps)],
    ['Map charted', r.charted + '%'],
    ['Gems', r.gems + ' / ' + state.level.gems.length],
    ['Time bonus', '+' + r.bonus],
    ['Level score', String(r.levelScore)],
    ['Total score', String(state.score)],
  ];
  rows.forEach(([k, v], i) => {
    const ry = y + 140 + i * 32;
    ctx.textAlign = 'left';
    ctx.fillStyle = INK_DIM;
    ctx.font = '15px Georgia, serif';
    ctx.fillText(k, x + 90, ry);
    ctx.textAlign = 'right';
    ctx.fillStyle = i >= 5 ? GOLD : INK;
    ctx.font = 'bold 17px Georgia, serif';
    ctx.fillText(v, x + 430, ry);
  });
  const pulse = 0.75 + Math.sin(t * 3.2) * 0.25;
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(255,233,176,' + pulse.toFixed(3) + ')';
  ctx.font = 'bold 19px Georgia, serif';
  ctx.fillText(state.level.index >= 4 ? 'Press ENTER to see the whole atlas' : 'Press ENTER to descend deeper', cx, y + 378);
}

function drawWin(ctx, state, t) {
  ctx.fillStyle = 'rgba(6,8,12,0.62)';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  const { x, y } = panel(ctx, 580, 470);
  const cx = x + 290;
  ctx.textAlign = 'center';
  ctx.fillStyle = GOLD;
  ctx.font = '15px Georgia, serif';
  ctx.fillText('✦ ✦ ✦', cx, y + 46);
  ctx.fillStyle = INK;
  ctx.font = 'bold 40px Georgia, serif';
  ctx.fillText('The Atlas Is Complete', cx, y + 94);
  ctx.fillStyle = INK_DIM;
  ctx.font = 'italic 16px Georgia, serif';
  ctx.fillText('Five labyrinths charted, five seals broken, one lamp still lit.', cx, y + 124);
  const rows = [
    ['Total time', formatTime(state.totalTime)],
    ['Total steps', String(state.totalSteps)],
    ['Gems gathered', String(state.totalGems)],
    ['Final score', String(state.score)],
    ['Cartographer\'s rank', state.rank],
  ];
  rows.forEach(([k, v], i) => {
    const ry = y + 172 + i * 38;
    ctx.textAlign = 'left';
    ctx.fillStyle = INK_DIM;
    ctx.font = '16px Georgia, serif';
    ctx.fillText(k, x + 90, ry);
    ctx.textAlign = 'right';
    ctx.fillStyle = i >= 3 ? GOLD : INK;
    ctx.font = 'bold 20px Georgia, serif';
    ctx.fillText(v, x + 490, ry);
  });
  const pulse = 0.75 + Math.sin(t * 3.2) * 0.25;
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(255,233,176,' + pulse.toFixed(3) + ')';
  ctx.font = 'bold 19px Georgia, serif';
  ctx.fillText('Press ENTER to chart a new descent', cx, y + 436);
}

export function drawFrame(ctx, state, t) {
  const cam = cameraFor(state);
  drawFloorAndWalls(ctx, state, cam, t);
  drawPathHint(ctx, state, cam);
  drawExitGate(ctx, state, cam, t);
  drawItems(ctx, state, cam, t);
  drawPlayer(ctx, state, cam, t);
  drawParticles(ctx, state, cam);
  drawLanternLight(ctx, state, cam, t);
  drawSidebar(ctx, state, t);
  if (state.mode === 'title') drawTitle(ctx, state, t);
  else if (state.mode === 'help') drawHelp(ctx);
  else if (state.mode === 'paused') drawPause(ctx);
  else if (state.mode === 'levelComplete') drawLevelComplete(ctx, state, t);
  else if (state.mode === 'win') drawWin(ctx, state, t);
}
