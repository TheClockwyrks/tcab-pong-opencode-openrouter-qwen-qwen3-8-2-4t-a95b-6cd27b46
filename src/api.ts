// Carom — window.__carom debugging and automation API (specs/instrumentation.md).
//
// Everything here drives or reads the real simulation: it never fakes outcomes.
// The API is inert until called; normal play is untouched.

import { CaromGame, clamp, PADDLE_MAX_CY, PADDLE_MIN_CY, SPIN_MAX, type GameEvent, type Mode, type Side } from './sim';

export interface ApiHooks {
  setAutoStep(enabled: boolean): void;
  isAutoStep(): boolean;
  feed(events: GameEvent[]): void;
}

function failNumber(name: string, value: unknown, opts: { integer?: boolean; min?: number } = {}): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new TypeError(`__carom: ${name} must be a finite number, got ${String(value)}`);
  }
  if (opts.integer && !Number.isInteger(value)) {
    throw new RangeError(`__carom: ${name} must be an integer, got ${value}`);
  }
  if (opts.min !== undefined && value < opts.min) {
    throw new RangeError(`__carom: ${name} must be >= ${opts.min}, got ${value}`);
  }
  return value;
}

function takeEvs(game: CaromGame, hooks: ApiHooks, evs: GameEvent[]): void {
  if (evs.length > 0) hooks.feed(evs);
}

export function installApi(game: CaromGame, hooks: ApiHooks): void {
  const api = {
    version: 1,

    reset(options?: { seed?: number }) {
      let seed: number | undefined;
      if (options !== undefined && options !== null) {
        if (typeof options !== 'object') {
          throw new TypeError('__carom.reset(options): options must be an object');
        }
        if ('seed' in options) seed = failNumber('reset(options.seed)', options.seed);
      }
      hooks.setAutoStep(false);
      game.reset(seed);
      takeEvs(game, hooks, []);
      return api.snapshot();
    },

    step(ticks: number) {
      failNumber('step(ticks)', ticks, { integer: true, min: 0 });
      hooks.setAutoStep(false);
      for (let i = 0; i < ticks; i++) {
        const evs = game.step();
        if (evs.length > 0) hooks.feed(evs);
      }
      return api.snapshot();
    },

    setAutoStep(enabled: boolean) {
      if (typeof enabled !== 'boolean') {
        throw new TypeError('__carom.setAutoStep(enabled): enabled must be a boolean');
      }
      hooks.setAutoStep(enabled);
    },

    snapshot() {
      return game.snapshot();
    },

    startMatch(mode: Mode) {
      if (mode !== 'solo' && mode !== 'versus') {
        throw new TypeError('__carom.startMatch(mode): mode must be "solo" or "versus"');
      }
      game.startMatch(mode);
      takeEvs(game, hooks, []);
      return api.snapshot();
    },

    serve() {
      const evs = game.serveLaunch();
      takeEvs(game, hooks, evs);
      return api.snapshot();
    },

    setScore(p1: number, p2: number) {
      game.score.p1 = Math.trunc(failNumber('setScore(p1)', p1, { min: 0 }));
      game.score.p2 = Math.trunc(failNumber('setScore(p2)', p2, { min: 0 }));
      return api.snapshot();
    },

    setPaddle(side: Side, state: { cy?: number; vy?: number }) {
      if (side !== 'left' && side !== 'right') {
        throw new TypeError('__carom.setPaddle(side): side must be "left" or "right"');
      }
      if (state === null || typeof state !== 'object') {
        throw new TypeError('__carom.setPaddle(side, state): state must be an object');
      }
      game.driverControl = true;
      const paddle = side === 'left' ? game.left : game.right;
      if ('cy' in state) paddle.cy = clamp(failNumber('setPaddle(state.cy)', state.cy), PADDLE_MIN_CY, PADDLE_MAX_CY);
      if ('vy' in state) game.driverVy[side] = failNumber('setPaddle(state.vy)', state.vy);
      return api.snapshot();
    },

    setBall(index: number, state: { x?: number; y?: number; vx?: number; vy?: number; spin?: number }) {
      failNumber('setBall(index)', index, { integer: true, min: 0 });
      if (index !== 0) {
        throw new RangeError('__carom.setBall(index): only ball index 0 exists');
      }
      if (state === null || typeof state !== 'object') {
        throw new TypeError('__carom.setBall(index, state): state must be an object');
      }
      game.driverControl = true;
      const b = game.ball;
      if ('x' in state) b.x = failNumber('setBall(state.x)', state.x);
      if ('y' in state) b.y = failNumber('setBall(state.y)', state.y);
      if ('vx' in state) b.vx = failNumber('setBall(state.vx)', state.vx);
      if ('vy' in state) b.vy = failNumber('setBall(state.vy)', state.vy);
      if ('spin' in state) b.spin = clamp(failNumber('setBall(state.spin)', state.spin), -SPIN_MAX, SPIN_MAX);
      return api.snapshot();
    },

    setAiControl(enabled: boolean) {
      if (typeof enabled !== 'boolean') {
        throw new TypeError('__carom.setAiControl(enabled): enabled must be a boolean');
      }
      game.driverControl = true;
      game.aiDriverEnabled = enabled;
      return api.snapshot();
    },

    setObstacleClock(t: number) {
      game.obstacleClock = failNumber('setObstacleClock(t)', t, { min: 0 });
      game.driverControl = true;
      return api.snapshot();
    },

    keyDown(code: string) {
      if (typeof code !== 'string' || code.length === 0) {
        throw new TypeError('__carom.keyDown(code): code must be a non-empty KeyboardEvent.code string');
      }
      const evs = game.handleKeyDown(code);
      takeEvs(game, hooks, evs);
    },

    keyUp(code: string) {
      if (typeof code !== 'string' || code.length === 0) {
        throw new TypeError('__carom.keyUp(code): code must be a non-empty KeyboardEvent.code string');
      }
      game.handleKeyUp(code);
    },

    press(code: string) {
      api.keyDown(code);
      api.keyUp(code);
    },
  };

  (window as unknown as { __carom: typeof api }).__carom = api;
}
