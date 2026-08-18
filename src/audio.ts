// Carom — Web Audio synth blips. No audio files; the game stays fully playable
// if audio cannot start, and nothing plays until the player interacts.

import type { GameEvent } from './sim';

export class Sfx {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;

  unlock(): void {
    try {
      if (!this.ctx) {
        const Ctor: typeof AudioContext | undefined =
          window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!Ctor) return;
        this.ctx = new Ctor();
        this.master = this.ctx.createGain();
        this.master.gain.value = 0.5;
        this.master.connect(this.ctx.destination);
      }
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => undefined);
      }
    } catch {
      this.ctx = null;
      this.master = null;
    }
  }

  private blip(
    freq: number,
    dur = 0.06,
    type: OscillatorType = 'square',
    vol = 0.2,
    slideTo?: number,
  ): void {
    try {
      if (!this.ctx || !this.master || this.ctx.state !== 'running') return;
      const t0 = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, t0);
      if (slideTo !== undefined) osc.frequency.exponentialRampToValueAtTime(Math.max(30, slideTo), t0 + dur);
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(vol, t0 + 0.006);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc.connect(gain);
      gain.connect(this.master);
      osc.start(t0);
      osc.stop(t0 + dur + 0.02);
      osc.onended = () => {
        osc.disconnect();
        gain.disconnect();
      };
    } catch {
      // audio must never break the game
    }
  }

  feed(events: GameEvent[], muted: boolean): void {
    if (muted || events.length === 0) return;
    for (const e of events) {
      switch (e.type) {
        case 'paddle':
          this.blip(360 + 320 * (e.speed / 980), 0.055, 'square', 0.22, 500 + 340 * (e.speed / 980));
          break;
        case 'wall':
          this.blip(230, 0.04, 'triangle', 0.16);
          break;
        case 'obstacle':
          this.blip(285, 0.045, 'triangle', 0.19, 240);
          break;
        case 'score':
          this.blip(e.scorer === 1 ? 520 : 470, 0.09, 'square', 0.2, 220);
          this.blip(e.scorer === 1 ? 660 : 600, 0.12, 'sine', 0.14);
          break;
        case 'serve':
          this.blip(470, 0.05, 'sine', 0.16, 620);
          break;
        case 'matchOver':
          this.blip(392, 0.1, 'square', 0.16);
          window.setTimeout(() => this.blip(523, 0.1, 'square', 0.16), 110);
          window.setTimeout(() => this.blip(659, 0.16, 'square', 0.18), 220);
          break;
        case 'menuMove':
          this.blip(330, 0.03, 'square', 0.07);
          break;
        case 'confirm':
          this.blip(520, 0.05, 'square', 0.1, 640);
          break;
        case 'back':
          this.blip(420, 0.04, 'square', 0.08, 300);
          break;
        case 'pauseOn':
          this.blip(300, 0.06, 'triangle', 0.12, 210);
          break;
        case 'pauseOff':
          this.blip(210, 0.06, 'triangle', 0.12, 300);
          break;
        case 'mute':
          break;
      }
    }
  }
}
