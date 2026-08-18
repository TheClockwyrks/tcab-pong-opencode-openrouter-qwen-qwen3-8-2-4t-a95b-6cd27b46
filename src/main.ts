// Carom — entry point. Wires the deterministic sim core to the canvas, the
// keyboard, the synthesized audio, the animation loop, and window.__carom.

import { installApi } from './api';
import { Sfx } from './audio';
import { Renderer } from './render';
import { CaromGame, TICK, type GameEvent } from './sim';

const GAME_KEYS = new Set([
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'KeyW',
  'KeyS',
  'KeyP',
  'KeyM',
  'Enter',
  'Space',
  'Escape',
  'Backquote',
]);

function main(): void {
  const canvas = document.getElementById('game') as HTMLCanvasElement | null;
  if (!canvas) throw new Error('missing #game canvas');

  const seed = (Math.floor(Math.random() * 0x100000000) ^ Date.now()) >>> 0;
  const game = new CaromGame(seed);
  const sfx = new Sfx();
  const renderer = new Renderer(canvas, game);

  const feed = (events: GameEvent[]): void => sfx.feed(events, game.muted);

  window.addEventListener('keydown', (e: KeyboardEvent) => {
    if (GAME_KEYS.has(e.code)) e.preventDefault();
    if (e.repeat) return;
    sfx.unlock();
    feed(game.handleKeyDown(e.code));
  });
  window.addEventListener('keyup', (e: KeyboardEvent) => {
    if (GAME_KEYS.has(e.code)) e.preventDefault();
    game.handleKeyUp(e.code);
  });
  window.addEventListener('pointerdown', () => sfx.unlock());
  window.addEventListener('blur', () => game.input.clear());
  window.addEventListener('resize', () => renderer.resize());
  renderer.resize();

  let autoStep = true;
  let accumulator = 0;
  let last = performance.now();

  installApi(game, {
    setAutoStep: (enabled) => {
      autoStep = enabled;
      accumulator = 0;
    },
    isAutoStep: () => autoStep,
    feed,
  });

  const frame = (now: number): void => {
    let dt = (now - last) / 1000;
    last = now;
    if (dt > 0.25) dt = 0.25;
    if (autoStep) {
      accumulator += dt;
      while (accumulator >= TICK) {
        accumulator -= TICK;
        const evs = game.step();
        if (evs.length > 0) feed(evs);
      }
    }
    renderer.draw(now);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

main();
