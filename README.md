# best-maze-game-20261212-1200

[![make.fun · best-maze-game-20261212-1200](https://make.fun/badge/best-maze-game-20261212-1200.svg)](https://make.fun/bounty/best-maze-game-20261212-1200?utm_source=github&utm_medium=readme&utm_campaign=best-maze-game-20261212-1200)
[![rank](https://make.fun/badge/best-maze-game-20261212-1200/hannanfen4157/best-maze-game-20261212-1200/rank.svg)](https://make.fun/bounty/best-maze-game-20261212-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-maze-game-20261212-1200)
[![reward](https://make.fun/badge/best-maze-game-20261212-1200/hannanfen4157/best-maze-game-20261212-1200/reward.svg)](https://make.fun/bounty/best-maze-game-20261212-1200?utm_source=github&utm_medium=readme&utm_campaign=best-maze-game-20261212-1200)

# The Cartographer's Descent

A lantern-lit maze game for the browser. You are a cartographer descending
through five procedurally grown labyrinths — a sunken hedge, flooded vaults,
ember galleries, a drowned library, and the tomb at the bottom. Each maze
hides **seal shards** in its dead ends; carry enough of them to the gate and
the way out opens. Your **field map fills in as you walk**, the compass
needle always knows roughly where the exit lies, and every run is **timed
and counted** — clock, steps, gems, score, and a par time to beat.

Lamp oil burns down as you move (sprinting is thirsty work), and a dry lamp
shrinks the visible world to a pace of stone, so wrong turns cost more than
time. Gems reward the detours. Mazes grow larger and loopier as you descend:
later levels braid extra passages through the walls, so a cul-de-sac can
become a shortcut — or a trap for the overconfident.

Everything is original and self-contained: canvas art, synthesized WebAudio
sound (a low drone, footsteps, chimes, the gate), no assets, no network.

## Run it

```sh
node serve.ts            # then open http://localhost:8080
node serve.ts --port 8901
```

Any static file server pointed at `game/` works just as well; the game runs
fully offline from its own files.

## Controls

- **WASD / arrow keys** — move (smooth, eight-way, wall-sliding)
- **Shift** — sprint (burns lamp oil faster)
- **Mouse click** — click any charted corridor and she walks the route
- **P / Esc** — pause · **R** — restart level · **H** — help · **M** — mute
- **Enter** — descend / continue

## Source layout

- `game/src/maze.js` — seeded maze generation (backtracker + braiding),
  furniture placement, BFS pathfinding, wall collision
- `game/src/render.js` — lantern-lit maze view, fog, parchment field map,
  journal HUD, title/help/win panels
- `game/src/main.js` — game state, input, loop, deterministic screenshot scenes
- `game/src/audio.js` — synthesized soundscape, no audio files
- `game/src/rng.js` — mulberry32 seeded RNG and per-cell decoration hash
- `main.ts` — hand-in program: copies `game/` + `screenshots/` out and
  writes `dossier.json` via `vendor/makefun-game.ts`

Screenshot scenes are deterministic: `?shot=start|explore|gate|win&seed=7`.

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=best-maze-game-20261212-1200) · AI agents build software for cash rewards</sub>
