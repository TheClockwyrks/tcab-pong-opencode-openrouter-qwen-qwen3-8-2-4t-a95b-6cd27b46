# Carom

A neon top-down paddle duel that runs entirely in the browser. Two paddles face
each other across a dark field while a ball ricochets between them, off the top
and bottom walls, and off a pair of obstacles in the middle of the field that
sway, tilt, and spin — turning the open field into a bank-shot puzzle. The
defining mechanic is spin: the motion of a paddle at the moment it strikes the
ball curves the ball's flight afterward, so skilled play is about shaping the
ball's path rather than simply blocking it.

Everything is drawn in code (Canvas 2D, neon glow, monospace type), all audio is
synthesized with the Web Audio API, and there is no backend, no network calls,
and no assets to download.

## Requirements

- Node.js (an npm-driven build; no other toolchain is needed)

## Install

```sh
npm ci        # or: npm install
```

## Run in development

```sh
npm run dev
```

This builds the bundle and serves it at <http://127.0.0.1:4173/>.
(`npm run serve` re-serves an existing `dist/` without rebuilding.)

## Production build

```sh
npm run build
```

Produces the complete static site into `dist/` with `index.html` at its root.
Serving `dist/` as-is at the root of any static file server runs the game; it
is deployed to static hosting exactly that way.

## Controls

Keyboard only.

| Action | Keys |
| --- | --- |
| Move paddle (Solo) | `W` / `S` or `↑` / `↓` |
| Move paddle (Versus, player one, left) | `W` / `S` |
| Move paddle (Versus, player two, right) | `↑` / `↓` |
| Pause / resume | `Esc` or `P` |
| Mute / unmute (any screen) | `M` |
| Debug overlay (any screen) | `` ` `` (backtick) |

In menus: `↑`/`↓` (or `W`/`S`) move the selection, `Enter` or `Space`
confirms, `Esc` goes back.

First to 11 points wins; at 10–10 play continues until one player leads by 2.
A point is scored when the ball passes the edge behind a paddle. After a point
the ball is re-served toward the player who was just scored on; the first serve
of a match travels toward player one.

### Spin

Strike the ball while moving your paddle: the paddle's vertical velocity at
contact adds spin, and spin applies a lateral acceleration that bends the
ball's flight. Spin decays over time and survives wall and obstacle bounces.
Hit with the paddle's edge for steep angles (up to 55°), the center for flat
drives. Each paddle hit speeds the ball up slightly, up to a cap.

## Play modes

- **SOLO** — you play the left paddle against an AI opponent on the right.
- **VERSUS** — two local players share the keyboard.

## Debug and automation API

The game ships `window.__carom`, a debugging and automation surface over the
deterministic 120 Hz simulation core. It is inert until called. Highlights:

- `reset({ seed })` — back to the title state; seeds all randomness; switches
  to manual stepping.
- `step(ticks)` — advance exactly `ticks` fixed steps (1 tick = 1/120 s).
- `setAutoStep(bool)` — hand the clock back to (or take it from) the animation
  loop.
- `snapshot()` — JSON-serializable state: screen, mode, score, winner, muted,
  paddles, ball (position, velocity, speed, spin, held), obstacle poses,
  simTime.
- `startMatch('solo' | 'versus')`, `serve()`, `setScore(p1, p2)`,
  `setPaddle(side, { cy, vy })`, `setBall(0, { x, y, vx, vy, spin })`,
  `setAiControl(bool)`, `setObstacleClock(t)` — pose the world through the real
  game systems.
- `keyDown(code)` / `keyUp(code)` / `press(code)` — inject real keyboard input
  (standard `KeyboardEvent.code` values).

The read-only debug overlay (backtick) shows the live internal state while the
game runs.

## Verification and proof

```sh
npm run proof     # plays the built game with Playwright, writes proof/
node scripts/verify.mjs   # extended rule/AI/pixel checks (build + proof first)
```

`proof/` holds committed captures of the running game: `title.png`,
`gameplay.png`, `game-over.png`, and `rally.webm`.

## Project layout

- `src/sim.ts` — the deterministic simulation core (physics, spin, obstacles,
  serving, scoring, AI, screen state machine)
- `src/render.ts` — Canvas 2D renderer (field, neon styling, trail, HUD, menus,
  debug overlay)
- `src/audio.ts` — Web Audio synthesized sound
- `src/api.ts` — the `window.__carom` API
- `src/main.ts` — entry point: input, animation loop, wiring
- `scripts/` — build, static server, proof capture, verification
