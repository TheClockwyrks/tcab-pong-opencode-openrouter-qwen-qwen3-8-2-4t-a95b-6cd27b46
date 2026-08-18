// Carom — deterministic simulation core.
//
// Pure game logic: no DOM, no canvas, no wall-clock time. State advances only
// through whole fixed-timestep steps of TICK seconds and instantaneous input
// events, so the same seed plus the same sequence of calls and steps always
// reaches the same state. The renderer and the window.__carom API are thin
// consumers of this module.

export const VERSION = 1;

export const FIELD_W = 1280;
export const FIELD_H = 720;
export const TICK = 1 / 120;
export const TICKS_PER_S = 120;

export const BALL_RADIUS = 11;
export const SERVE_SPEED = 520;
export const MAX_SPEED = 980;
export const HIT_SPEED_MULT = 1.04;

export const PADDLE_W = 16;
export const PADDLE_H = 110;
export const PADDLE_HALF_H = 55;
export const PADDLE_SPEED = 720;
export const PADDLE_MIN_CY = 55;
export const PADDLE_MAX_CY = 665;
export const LEFT_PADDLE = { x1: 48, x2: 64 };
export const RIGHT_PADDLE = { x1: 1216, x2: 1232 };

export const OBSTACLE_HALF_W = 10;
export const OBSTACLE_HALF_H = 70;
export const OBSTACLE_BASES = [
  { cx: 490, cy: 220, sway: 1 },
  { cx: 790, cy: 500, sway: -1 },
];
export const OBSTACLE_SWAY = 80;
export const OBSTACLE_PERIOD = 3.6;
export const OBSTACLE_SPIN_DEG_S = 60;

export const SPIN_MAX = 900;
export const SPIN_PADDLE_FACTOR = 0.85;
export const SPIN_HALF_LIFE = 0.8;

export const MAX_BOUNCE_ANGLE = (55 * Math.PI) / 180;
export const SERVE_ANGLE_MIN = (5 * Math.PI) / 180;
export const SERVE_ANGLE_SPAN = (25 * Math.PI) / 180;
export const SERVE_HOLD_S = 1.0;

export const WIN_SCORE = 11;
export const WIN_MARGIN = 2;
export const TRAIL_WINDOW_S = 0.13;

export const AI_MAX_SPEED = 560;
export const AI_REACTION_S = 0.12;
export const AI_DEADZONE = 10;

export type Screen = 'title' | 'howto' | 'countdown' | 'playing' | 'paused' | 'matchover';
export type Mode = 'solo' | 'versus';
export type Side = 'left' | 'right';

export interface Paddle {
  cy: number;
  vy: number;
}

export interface Ball {
  x: number;
  y: number;
  vx: number;
  vy: number;
  spin: number;
  held: boolean;
}

export interface TrailPoint {
  x: number;
  y: number;
  t: number;
}

export type GameEvent =
  | { type: 'paddle'; side: Side; speed: number }
  | { type: 'wall' }
  | { type: 'obstacle' }
  | { type: 'score'; scorer: 1 | 2 }
  | { type: 'serve' }
  | { type: 'matchOver'; winner: Side }
  | { type: 'menuMove' }
  | { type: 'confirm' }
  | { type: 'back' }
  | { type: 'pauseOn' }
  | { type: 'pauseOff' }
  | { type: 'mute'; muted: boolean };

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function obstaclePose(clock: number, index: number): { cx: number; cy: number; theta: number } {
  const base = OBSTACLE_BASES[index];
  const s = Math.sin((2 * Math.PI * clock) / OBSTACLE_PERIOD);
  const thetaDeg = (OBSTACLE_SPIN_DEG_S * clock) % 360;
  return {
    cx: base.cx,
    cy: base.cy + base.sway * OBSTACLE_SWAY * s,
    theta: (thetaDeg * Math.PI) / 180,
  };
}

export class InputController {
  held = new Set<string>();

  down(code: string): boolean {
    if (this.held.has(code)) return false;
    this.held.add(code);
    return true;
  }

  up(code: string): void {
    this.held.delete(code);
  }

  clear(): void {
    this.held.clear();
  }
}

export class CaromGame {
  screen: Screen = 'title';
  mode: Mode = 'solo';
  menuIndex = 0;
  pauseIndex = 0;
  overIndex = 0;
  muted = false;
  debugOverlay = false;

  score = { p1: 0, p2: 0 };
  winner: Side | null = null;

  left: Paddle = { cy: FIELD_H / 2, vy: 0 };
  right: Paddle = { cy: FIELD_H / 2, vy: 0 };
  ball: Ball = { x: FIELD_W / 2, y: FIELD_H / 2, vx: 0, vy: 0, spin: 0, held: true };
  trail: TrailPoint[] = [];

  obstacleClock = 0;
  simTime = 0;
  countdown = 0;
  receiver: 1 | 2 = 1;

  driverControl = false;
  driverVy: Record<Side, number> = { left: 0, right: 0 };
  aiDriverEnabled = false;

  private liveScreen: 'countdown' | 'playing' = 'countdown';
  private aiTarget = FIELD_H / 2;
  private aiTimer = 0;

  seed: number;
  rng: () => number;
  input = new InputController();

  constructor(seed: number) {
    this.seed = seed >>> 0;
    this.rng = mulberry32(this.seed);
  }

  reset(newSeed?: number): void {
    if (newSeed !== undefined) this.seed = newSeed >>> 0;
    this.rng = mulberry32(this.seed);
    this.screen = 'title';
    this.mode = 'solo';
    this.menuIndex = 0;
    this.pauseIndex = 0;
    this.overIndex = 0;
    this.score = { p1: 0, p2: 0 };
    this.winner = null;
    this.left = { cy: FIELD_H / 2, vy: 0 };
    this.right = { cy: FIELD_H / 2, vy: 0 };
    this.ball = { x: FIELD_W / 2, y: FIELD_H / 2, vx: 0, vy: 0, spin: 0, held: true };
    this.trail = [];
    this.obstacleClock = 0;
    this.simTime = 0;
    this.countdown = 0;
    this.receiver = 1;
    this.driverControl = false;
    this.driverVy = { left: 0, right: 0 };
    this.aiDriverEnabled = false;
    this.aiTarget = FIELD_H / 2;
    this.aiTimer = 0;
    this.input.clear();
  }

  startMatch(mode: Mode): void {
    this.mode = mode;
    this.score = { p1: 0, p2: 0 };
    this.winner = null;
    this.left = { cy: FIELD_H / 2, vy: 0 };
    this.right = { cy: FIELD_H / 2, vy: 0 };
    this.obstacleClock = 0;
    this.simTime = 0;
    this.driverControl = false;
    this.driverVy = { left: 0, right: 0 };
    this.aiDriverEnabled = false;
    this.aiTarget = FIELD_H / 2;
    this.aiTimer = 0;
    this.beginCountdown(1);
  }

  private beginCountdown(receiver: 1 | 2): void {
    this.receiver = receiver;
    this.screen = 'countdown';
    this.countdown = SERVE_HOLD_S;
    this.ball = { x: FIELD_W / 2, y: FIELD_H / 2, vx: 0, vy: 0, spin: 0, held: true };
    this.trail = [];
  }

  serveLaunch(): GameEvent[] {
    const evs: GameEvent[] = [];
    if (this.screen !== 'countdown' && this.screen !== 'playing') {
      throw new Error('__carom.serve(): no live match to serve into');
    }
    const angle = SERVE_ANGLE_MIN + this.rng() * SERVE_ANGLE_SPAN;
    const sign = this.rng() < 0.5 ? -1 : 1;
    const dir = this.receiver === 1 ? -1 : 1;
    this.ball = {
      x: FIELD_W / 2,
      y: FIELD_H / 2,
      vx: dir * SERVE_SPEED * Math.cos(angle),
      vy: sign * SERVE_SPEED * Math.sin(angle),
      spin: 0,
      held: false,
    };
    this.trail = [];
    this.screen = 'playing';
    evs.push({ type: 'serve' });
    return evs;
  }

  private toTitle(): void {
    this.screen = 'title';
    this.menuIndex = 0;
    this.score = { p1: 0, p2: 0 };
    this.winner = null;
    this.left = { cy: FIELD_H / 2, vy: 0 };
    this.right = { cy: FIELD_H / 2, vy: 0 };
    this.ball = { x: FIELD_W / 2, y: FIELD_H / 2, vx: 0, vy: 0, spin: 0, held: true };
    this.trail = [];
    this.obstacleClock = 0;
  }

  handleKeyDown(code: string): GameEvent[] {
    const evs: GameEvent[] = [];
    if (!this.input.down(code)) return evs;

    if (code === 'KeyM') {
      this.muted = !this.muted;
      evs.push({ type: 'mute', muted: this.muted });
      return evs;
    }
    if (code === 'Backquote') {
      this.debugOverlay = !this.debugOverlay;
      return evs;
    }

    switch (this.screen) {
      case 'title':
        if (code === 'ArrowUp' || code === 'KeyW') {
          this.menuIndex = (this.menuIndex + 2) % 3;
          evs.push({ type: 'menuMove' });
        } else if (code === 'ArrowDown' || code === 'KeyS') {
          this.menuIndex = (this.menuIndex + 1) % 3;
          evs.push({ type: 'menuMove' });
        } else if (code === 'Enter' || code === 'Space') {
          evs.push({ type: 'confirm' });
          if (this.menuIndex === 0) this.startMatch('solo');
          else if (this.menuIndex === 1) this.startMatch('versus');
          else this.screen = 'howto';
        }
        break;
      case 'howto':
        if (code === 'Escape' || code === 'Enter' || code === 'Space') {
          this.screen = 'title';
          evs.push({ type: 'back' });
        }
        break;
      case 'countdown':
      case 'playing':
        if (code === 'Escape' || code === 'KeyP') {
          this.liveScreen = this.screen;
          this.screen = 'paused';
          this.pauseIndex = 0;
          evs.push({ type: 'pauseOn' });
        }
        break;
      case 'paused':
        if (code === 'ArrowUp' || code === 'KeyW') {
          this.pauseIndex = (this.pauseIndex + 2) % 3;
          evs.push({ type: 'menuMove' });
        } else if (code === 'ArrowDown' || code === 'KeyS') {
          this.pauseIndex = (this.pauseIndex + 1) % 3;
          evs.push({ type: 'menuMove' });
        } else if (code === 'Enter' || code === 'Space') {
          evs.push({ type: 'confirm' });
          if (this.pauseIndex === 0) {
            this.screen = this.liveScreen;
            evs.push({ type: 'pauseOff' });
          } else if (this.pauseIndex === 1) {
            this.startMatch(this.mode);
          } else {
            this.toTitle();
            evs.push({ type: 'back' });
          }
        } else if (code === 'Escape' || code === 'KeyP') {
          this.screen = this.liveScreen;
          evs.push({ type: 'pauseOff' });
        }
        break;
      case 'matchover':
        if (code === 'ArrowUp' || code === 'KeyW' || code === 'ArrowDown' || code === 'KeyS') {
          this.overIndex = (this.overIndex + 1) % 2;
          evs.push({ type: 'menuMove' });
        } else if (code === 'Enter' || code === 'Space') {
          evs.push({ type: 'confirm' });
          if (this.overIndex === 0) this.startMatch(this.mode);
          else this.toTitle();
        } else if (code === 'Escape') {
          this.toTitle();
          evs.push({ type: 'back' });
        }
        break;
    }
    return evs;
  }

  handleKeyUp(code: string): void {
    this.input.up(code);
  }

  /** Advance the simulation by exactly one fixed TICK step. */
  step(): GameEvent[] {
    const evs: GameEvent[] = [];
    if (this.screen !== 'countdown' && this.screen !== 'playing') return evs;
    this.simTime += TICK;

    this.updateAiTracking();

    const leftCommand = this.paddleCommand('left');
    const rightCommand = this.paddleCommand('right');
    const oldLeft = this.left.cy;
    const oldRight = this.right.cy;
    this.left.cy = clamp(oldLeft + leftCommand * TICK, PADDLE_MIN_CY, PADDLE_MAX_CY);
    this.right.cy = clamp(oldRight + rightCommand * TICK, PADDLE_MIN_CY, PADDLE_MAX_CY);
    this.left.vy = (this.left.cy - oldLeft) / TICK;
    this.right.vy = (this.right.cy - oldRight) / TICK;

    if (!this.driverControl) this.obstacleClock += TICK;

    if (this.screen === 'countdown') {
      this.countdown -= TICK;
      if (this.countdown <= 0) evs.push(...this.serveLaunch());
      return evs;
    }

    this.stepBall(evs);
    return evs;
  }

  private updateAiTracking(): void {
    this.aiTimer += TICK;
    if (this.aiTimer >= AI_REACTION_S) {
      this.aiTimer -= AI_REACTION_S;
      const approaching = this.screen === 'playing' && !this.ball.held && this.ball.vx > 0;
      this.aiTarget = approaching ? this.ball.y : FIELD_H / 2;
    }
  }

  private aiCommand(): number {
    const err = this.aiTarget - this.right.cy;
    if (Math.abs(err) <= AI_DEADZONE) return 0;
    return Math.sign(err) * Math.min(AI_MAX_SPEED, Math.abs(err) / TICK);
  }

  private paddleCommand(side: Side): number {
    if (this.driverControl) {
      if (side === 'right' && this.mode === 'solo' && this.aiDriverEnabled) return this.aiCommand();
      return this.driverVy[side];
    }
    const held = this.input.held;
    if (side === 'left') {
      const up = held.has('KeyW') || (this.mode === 'solo' && held.has('ArrowUp'));
      const down = held.has('KeyS') || (this.mode === 'solo' && held.has('ArrowDown'));
      return (down ? PADDLE_SPEED : 0) - (up ? PADDLE_SPEED : 0);
    }
    if (this.mode === 'solo') return this.aiCommand();
    const up = held.has('ArrowUp');
    const down = held.has('ArrowDown');
    return (down ? PADDLE_SPEED : 0) - (up ? PADDLE_SPEED : 0);
  }

  private stepBall(evs: GameEvent[]): void {
    const b = this.ball;

    const speed0 = Math.hypot(b.vx, b.vy);
    if (speed0 > 0 && b.spin !== 0) {
      const dx = b.vx / speed0;
      const dy = b.vy / speed0;
      b.vx += -dy * b.spin * TICK;
      b.vy += dx * b.spin * TICK;
      const speed1 = Math.hypot(b.vx, b.vy);
      if (speed1 > 0) {
        b.vx *= speed0 / speed1;
        b.vy *= speed0 / speed1;
      }
    }
    b.spin *= Math.pow(0.5, TICK / SPIN_HALF_LIFE);
    if (Math.abs(b.spin) < 1e-6) b.spin = 0;

    b.x += b.vx * TICK;
    b.y += b.vy * TICK;

    if (b.y < BALL_RADIUS) {
      b.y = BALL_RADIUS + (BALL_RADIUS - b.y);
      if (b.vy < 0) {
        b.vy = -b.vy;
        evs.push({ type: 'wall' });
      }
    } else if (b.y > FIELD_H - BALL_RADIUS) {
      b.y = FIELD_H - BALL_RADIUS - (b.y - (FIELD_H - BALL_RADIUS));
      if (b.vy > 0) {
        b.vy = -b.vy;
        evs.push({ type: 'wall' });
      }
    }

    this.collidePaddle('left', evs);
    this.collidePaddle('right', evs);
    this.collideObstacle(0, evs);
    this.collideObstacle(1, evs);

    this.trail.push({ x: b.x, y: b.y, t: this.simTime });
    while (this.trail.length > 0 && this.trail[0].t < this.simTime - TRAIL_WINDOW_S) {
      this.trail.shift();
    }
    if (this.trail.length > 48) this.trail.splice(0, this.trail.length - 48);

    if (b.x < -BALL_RADIUS) this.pointScored(2, evs);
    else if (b.x > FIELD_W + BALL_RADIUS) this.pointScored(1, evs);
  }

  private collidePaddle(side: Side, evs: GameEvent[]): boolean {
    const b = this.ball;
    const p = side === 'left' ? this.left : this.right;
    const rect = side === 'left' ? LEFT_PADDLE : RIGHT_PADDLE;
    const approaching = side === 'left' ? b.vx < 0 : b.vx > 0;
    if (!approaching) return false;

    const minY = p.cy - PADDLE_HALF_H;
    const maxY = p.cy + PADDLE_HALF_H;
    const qx = clamp(b.x, rect.x1, rect.x2);
    const qy = clamp(b.y, minY, maxY);
    const ddx = b.x - qx;
    const ddy = b.y - qy;
    if (ddx * ddx + ddy * ddy >= BALL_RADIUS * BALL_RADIUS) return false;

    const offset = clamp((b.y - p.cy) / PADDLE_HALF_H, -1, 1);
    const theta = offset * MAX_BOUNCE_ANGLE;
    const speedIn = Math.hypot(b.vx, b.vy);
    const speed = Math.min(speedIn * HIT_SPEED_MULT, MAX_SPEED);
    const dir = side === 'left' ? 1 : -1;
    b.vx = dir * speed * Math.cos(theta);
    b.vy = speed * Math.sin(theta);
    b.spin = clamp(b.spin + p.vy * SPIN_PADDLE_FACTOR, -SPIN_MAX, SPIN_MAX);
    b.x = side === 'left' ? rect.x2 + BALL_RADIUS : rect.x1 - BALL_RADIUS;
    evs.push({ type: 'paddle', side, speed });
    return true;
  }

  private collideObstacle(index: number, evs: GameEvent[]): void {
    const b = this.ball;
    const pose = obstaclePose(this.obstacleClock, index);
    const dx = b.x - pose.cx;
    const dy = b.y - pose.cy;
    const c = Math.cos(pose.theta);
    const s = Math.sin(pose.theta);
    const lx = dx * c + dy * s;
    const ly = -dx * s + dy * c;

    const qx = clamp(lx, -OBSTACLE_HALF_W, OBSTACLE_HALF_W);
    const qy = clamp(ly, -OBSTACLE_HALF_H, OBSTACLE_HALF_H);

    let nlx: number;
    let nly: number;
    let npx: number;
    let npy: number;

    const inside = lx === qx && ly === qy;
    if (!inside) {
      const ddx = lx - qx;
      const ddy = ly - qy;
      const dist = Math.hypot(ddx, ddy);
      if (dist >= BALL_RADIUS) return;
      nlx = ddx / dist;
      nly = ddy / dist;
      npx = qx + nlx * BALL_RADIUS;
      npy = qy + nly * BALL_RADIUS;
    } else {
      const penX = OBSTACLE_HALF_W - Math.abs(lx);
      const penY = OBSTACLE_HALF_H - Math.abs(ly);
      if (penX < penY) {
        nlx = lx < 0 ? -1 : 1;
        nly = 0;
      } else {
        nlx = 0;
        nly = ly < 0 ? -1 : 1;
      }
      const push = (penX < penY ? penX : penY) + BALL_RADIUS;
      npx = lx + nlx * push;
      npy = ly + nly * push;
    }

    b.x = pose.cx + npx * c - npy * s;
    b.y = pose.cy + npx * s + npy * c;

    const nx = nlx * c - nly * s;
    const ny = nlx * s + nly * c;
    const vn = b.vx * nx + b.vy * ny;
    if (vn < 0) {
      b.vx -= 2 * vn * nx;
      b.vy -= 2 * vn * ny;
      evs.push({ type: 'obstacle' });
    }
  }

  private pointScored(scorer: 1 | 2, evs: GameEvent[]): void {
    if (scorer === 1) this.score.p1 += 1;
    else this.score.p2 += 1;
    evs.push({ type: 'score', scorer });

    const { p1, p2 } = this.score;
    if ((p1 >= WIN_SCORE || p2 >= WIN_SCORE) && Math.abs(p1 - p2) >= WIN_MARGIN) {
      this.winner = p1 > p2 ? 'left' : 'right';
      this.screen = 'matchover';
      this.overIndex = 0;
      this.ball.held = true;
      evs.push({ type: 'matchOver', winner: this.winner });
      return;
    }
    this.beginCountdown(scorer === 1 ? 2 : 1);
  }

  snapshot(): Record<string, unknown> {
    return {
      version: VERSION,
      screen: this.screen,
      mode: this.mode,
      score: { p1: this.score.p1, p2: this.score.p2 },
      winner: this.winner,
      muted: this.muted,
      paddles: {
        left: { cy: this.left.cy, vy: this.left.vy },
        right: { cy: this.right.cy, vy: this.right.vy },
      },
      ball: {
        x: this.ball.x,
        y: this.ball.y,
        vx: this.ball.vx,
        vy: this.ball.vy,
        speed: Math.hypot(this.ball.vx, this.ball.vy),
        spin: this.ball.spin,
        held: this.ball.held,
      },
      obstacles: [obstaclePose(this.obstacleClock, 0), obstaclePose(this.obstacleClock, 1)],
      simTime: this.simTime,
    };
  }
}
