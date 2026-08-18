// Carom — Canvas 2D renderer.
//
// Purely presentational: it reads the simulation state and draws it. It never
// mutates game state and the simulation never reads from it.

import {
  AI_MAX_SPEED,
  BALL_RADIUS,
  CaromGame,
  clamp,
  FIELD_H,
  FIELD_W,
  LEFT_PADDLE,
  MAX_SPEED,
  obstaclePose,
  OBSTACLE_HALF_H,
  OBSTACLE_HALF_W,
  PADDLE_H,
  PADDLE_W,
  RIGHT_PADDLE,
  SERVE_HOLD_S,
  SPIN_MAX,
  TRAIL_WINDOW_S,
} from './sim';

const MONO =
  'ui-monospace, "SF Mono", "Cascadia Mono", "JetBrains Mono", Menlo, Consolas, "Liberation Mono", monospace';

export const COLORS = {
  bg: '#0b0e14',
  p1: '#3ae7c4',
  p2: '#ff5c8a',
  ball: '#f2f5f7',
  obstacle: '#ffb454',
  net: '#243044',
  text: '#e6edf3',
  dim: '#8a94a6',
};

function font(px: number, weight = 400): string {
  return `${weight} ${px}px ${MONO}`;
}

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

export class Renderer {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private game: CaromGame;

  constructor(canvas: HTMLCanvasElement, game: CaromGame) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable');
    this.ctx = ctx;
    this.game = game;
  }

  resize(): void {
    const dpr = Math.max(1, Math.min(4, window.devicePixelRatio || 1));
    const w = Math.max(1, Math.floor(window.innerWidth * dpr));
    const h = Math.max(1, Math.floor(window.innerHeight * dpr));
    if (this.canvas.width !== w) this.canvas.width = w;
    if (this.canvas.height !== h) this.canvas.height = h;
    this.canvas.style.width = `${window.innerWidth}px`;
    this.canvas.style.height = `${window.innerHeight}px`;
  }

  draw(nowMs: number): void {
    const ctx = this.ctx;
    const cw = this.canvas.width;
    const ch = this.canvas.height;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = COLORS.bg;
    ctx.fillRect(0, 0, cw, ch);

    const scale = Math.min(cw / FIELD_W, ch / FIELD_H);
    const ox = (cw - FIELD_W * scale) / 2;
    const oy = (ch - FIELD_H * scale) / 2;
    ctx.setTransform(scale, 0, 0, scale, ox, oy);

    const g = this.game;
    const inMatch =
      g.screen === 'countdown' || g.screen === 'playing' || g.screen === 'paused' || g.screen === 'matchover';
    const dimmed = g.screen === 'title' || g.screen === 'howto' || g.screen === 'paused' || g.screen === 'matchover';

    this.drawField(dimmed, nowMs);

    if (g.screen === 'title') this.drawTitle(nowMs);
    else if (g.screen === 'howto') this.drawHowTo();
    else if (inMatch) {
      this.drawHud();
      if (g.screen === 'countdown') this.drawCountdown();
      if (g.screen === 'paused') this.drawPaused();
      if (g.screen === 'matchover') this.drawMatchOver();
    }

    if (g.debugOverlay) this.drawDebugOverlay();
  }

  private drawField(dimmed: boolean, nowMs: number): void {
    const ctx = this.ctx;
    const g = this.game;
    const alpha = dimmed ? 0.3 : 1;

    ctx.save();
    ctx.globalAlpha = alpha;

    ctx.strokeStyle = COLORS.net;
    ctx.lineWidth = 4;
    ctx.setLineDash([14, 20]);
    ctx.beginPath();
    ctx.moveTo(FIELD_W / 2, 12);
    ctx.lineTo(FIELD_W / 2, FIELD_H - 12);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = 'rgba(230, 237, 243, 0.18)';
    ctx.fillRect(0, 0, FIELD_W, 2);
    ctx.fillRect(0, FIELD_H - 2, FIELD_W, 2);

    for (let i = 0; i < 2; i++) {
      const pose = obstaclePose(g.obstacleClock, i);
      ctx.save();
      ctx.translate(pose.cx, pose.cy);
      ctx.rotate(pose.theta);
      ctx.shadowColor = COLORS.obstacle;
      ctx.shadowBlur = dimmed ? 8 : 22;
      ctx.fillStyle = COLORS.obstacle;
      roundRectPath(ctx, -OBSTACLE_HALF_W, -OBSTACLE_HALF_H, OBSTACLE_HALF_W * 2, OBSTACLE_HALF_H * 2, 8);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
      roundRectPath(ctx, -OBSTACLE_HALF_W + 4, -OBSTACLE_HALF_H + 6, OBSTACLE_HALF_W * 2 - 8, OBSTACLE_HALF_H * 2 - 12, 5);
      ctx.fill();
      ctx.restore();
    }

    this.drawPaddle(LEFT_PADDLE.x1, g.left.cy, COLORS.p1, dimmed);
    this.drawPaddle(RIGHT_PADDLE.x1, g.right.cy, COLORS.p2, dimmed);

    if (!g.ball.held) this.drawTrail();
    this.drawBall(nowMs);

    ctx.restore();
  }

  private drawPaddle(x: number, cy: number, color: string, dimmed: boolean): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.shadowColor = color;
    ctx.shadowBlur = dimmed ? 8 : 24;
    ctx.fillStyle = color;
    roundRectPath(ctx, x, cy - PADDLE_H / 2, PADDLE_W, PADDLE_H, 8);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.30)';
    roundRectPath(ctx, x + 4, cy - PADDLE_H / 2 + 6, PADDLE_W - 8, PADDLE_H - 12, 4);
    ctx.fill();
    ctx.restore();
  }

  private drawTrail(): void {
    const ctx = this.ctx;
    const g = this.game;
    if (g.screen === 'countdown') return;
    const pts = g.trail;
    if (pts.length < 2) return;

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = COLORS.ball;
    const n = pts.length;
    for (let i = 0; i < n - 1; i++) {
      const t01 = (i + 1) / (n - 1);
      const fade = Math.pow(t01, 1.7);
      ctx.globalAlpha = 0.55 * fade;
      ctx.lineWidth = 1.5 + (BALL_RADIUS * 2) * fade;
      ctx.beginPath();
      ctx.moveTo(pts[i].x, pts[i].y);
      ctx.lineTo(pts[i + 1].x, pts[i + 1].y);
      ctx.stroke();
    }
    const last = pts[n - 1];
    ctx.globalAlpha = 0.55;
    ctx.lineWidth = BALL_RADIUS * 2;
    ctx.beginPath();
    ctx.moveTo(last.x, last.y);
    ctx.lineTo(g.ball.x, g.ball.y);
    ctx.stroke();
    ctx.restore();
  }

  private drawBall(nowMs: number): void {
    const ctx = this.ctx;
    const b = this.game.ball;
    const pulse = this.game.ball.held ? 1 + 0.05 * Math.sin(nowMs / 170) : 1;
    const r = BALL_RADIUS * pulse;
    ctx.save();
    ctx.shadowColor = COLORS.ball;
    ctx.shadowBlur = 20;
    ctx.fillStyle = COLORS.ball;
    ctx.beginPath();
    ctx.arc(b.x, b.y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
    const grad = ctx.createRadialGradient(b.x - r * 0.3, b.y - r * 0.35, r * 0.1, b.x, b.y, r);
    grad.addColorStop(0, 'rgba(255,255,255,0.95)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(b.x, b.y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private drawHud(): void {
    const ctx = this.ctx;
    const g = this.game;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.font = font(76, 700);
    ctx.fillStyle = COLORS.text;
    ctx.shadowColor = COLORS.p1;
    ctx.shadowBlur = 14;
    ctx.fillText(String(g.score.p1), 520, 40);
    ctx.shadowColor = COLORS.p2;
    ctx.fillText(String(g.score.p2), 760, 40);
    ctx.shadowBlur = 0;

    ctx.textAlign = 'left';
    ctx.font = font(15, 700);
    ctx.fillStyle = COLORS.dim;
    ctx.fillText(g.mode === 'solo' ? 'SOLO' : 'VERSUS', 28, 26);

    if (g.muted) {
      ctx.textAlign = 'right';
      ctx.fillText('MUTED', FIELD_W - 28, 26);
    }
    ctx.restore();
  }

  private drawCountdown(): void {
    const ctx = this.ctx;
    const g = this.game;
    const frac = clamp(g.countdown / SERVE_HOLD_S, 0, 1);
    ctx.save();
    ctx.strokeStyle = COLORS.dim;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(g.ball.x, g.ball.y, 30, 0, Math.PI * 2);
    ctx.globalAlpha = 0.35;
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = COLORS.text;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(g.ball.x, g.ball.y, 30, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac);
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = font(22, 700);
    ctx.fillStyle = COLORS.text;
    ctx.globalAlpha = 0.9;
    ctx.fillText('READY', FIELD_W / 2, FIELD_H / 2 - 78);
    ctx.font = font(15);
    ctx.fillStyle = COLORS.dim;
    ctx.globalAlpha = 0.85;
    ctx.fillText(
      g.receiver === 1 ? 'SERVING TO PLAYER ONE' : g.mode === 'solo' ? 'SERVING TO AI' : 'SERVING TO PLAYER TWO',
      FIELD_W / 2,
      FIELD_H / 2 + 78,
    );
    ctx.restore();
  }

  private panel(alpha = 0.72): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.fillStyle = `rgba(5, 7, 11, ${alpha})`;
    ctx.fillRect(0, 0, FIELD_W, FIELD_H);
    ctx.restore();
  }

  private drawMenuItems(items: string[], selected: number, y: number, gap = 54, size = 28): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = font(size, 700);
    const widest = items.reduce((m, s) => Math.max(m, ctx.measureText(s).width), 0);
    const x = FIELD_W / 2 - widest / 2;
    items.forEach((label, i) => {
      const yy = y + i * gap;
      const sel = i === selected;
      ctx.font = font(size, sel ? 700 : 400);
      if (sel) {
        ctx.shadowColor = COLORS.ball;
        ctx.shadowBlur = 12;
        ctx.fillStyle = COLORS.text;
        ctx.fillText('> ', x - 40, yy);
        ctx.fillText(label, x, yy);
      } else {
        ctx.shadowBlur = 0;
        ctx.fillStyle = COLORS.dim;
        ctx.fillText(label, x, yy);
      }
    });
    ctx.restore();
  }

  private drawTitle(nowMs: number): void {
    const ctx = this.ctx;
    const g = this.game;
    this.panel(0.66);

    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const glow = 22 + 8 * Math.sin(nowMs / 700);
    ctx.font = font(124, 700);
    ctx.shadowColor = COLORS.p1;
    ctx.shadowBlur = glow;
    ctx.fillStyle = COLORS.text;
    ctx.fillText('CAROM', FIELD_W / 2 - 2, 208);
    ctx.shadowColor = COLORS.p2;
    ctx.shadowBlur = glow;
    ctx.globalAlpha = 0.5;
    ctx.fillText('CAROM', FIELD_W / 2 + 2, 208);
    ctx.globalAlpha = 1;
    ctx.shadowBlur = 0;

    ctx.font = font(22, 400);
    ctx.fillStyle = COLORS.dim;
    const tag = 'NEON PADDLE DUEL';
    const spaced = tag.split('').join('\u200a\u200a');
    ctx.fillText(spaced, FIELD_W / 2, 286);

    this.drawMenuItems(['SOLO', 'VERSUS', 'HOW TO PLAY'], g.menuIndex, 420);

    ctx.font = font(14);
    ctx.fillStyle = COLORS.dim;
    ctx.globalAlpha = 0.8;
    ctx.fillText('W/S or \u2191/\u2193 select \u00b7 ENTER confirm \u00b7 M mute \u00b7 ` debug overlay', FIELD_W / 2, 668);
    ctx.restore();
  }

  private drawHowTo(): void {
    const ctx = this.ctx;
    this.panel(0.78);
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    ctx.font = font(40, 700);
    ctx.fillStyle = COLORS.text;
    ctx.shadowColor = COLORS.p1;
    ctx.shadowBlur = 16;
    ctx.fillText('HOW TO PLAY', FIELD_W / 2, 96);
    ctx.shadowBlur = 0;

    const line = (label: string, text: string, y: number, color = COLORS.dim) => {
      ctx.textAlign = 'right';
      ctx.font = font(18, 700);
      ctx.fillStyle = COLORS.text;
      ctx.fillText(label, 300, y);
      ctx.textAlign = 'left';
      ctx.font = font(18);
      ctx.fillStyle = color;
      ctx.fillText(text, 330, y);
    };

    line('GOAL', 'First to 11 points, win by 2. Ball out behind a paddle scores.', 190);
    line('SOLO', 'You are the left paddle \u2014 move with W/S or \u2191/\u2193 vs the AI.', 242);
    line('VERSUS', 'P1 left paddle W/S \u00b7 P2 right paddle \u2191/\u2193.', 294);
    line('SPIN', 'Move your paddle as you strike: its motion bends the ball\u2019s flight.', 346, COLORS.p1);
    line('ANGLES', 'Strike with the paddle edge for steep angles, the center for flat.', 398);
    line('HAZARDS', 'The two orange bars sway, tilt and spin \u2014 bank shots off them.', 450, COLORS.obstacle);
    line('PAUSE', 'ESC or P in a match \u00b7 M mutes anywhere.', 502);

    ctx.textAlign = 'center';
    ctx.font = font(16);
    ctx.fillStyle = COLORS.dim;
    ctx.fillText('ESC \u00b7 ENTER \u00b7 SPACE \u2014 back to menu', FIELD_W / 2, 606);
    ctx.restore();
  }

  private drawPaused(): void {
    const ctx = this.ctx;
    const g = this.game;
    this.panel(0.72);
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = font(54, 700);
    ctx.fillStyle = COLORS.text;
    ctx.shadowColor = COLORS.p1;
    ctx.shadowBlur = 18;
    ctx.fillText('PAUSED', FIELD_W / 2, 220);
    ctx.shadowBlur = 0;
    this.drawMenuItems(['RESUME', 'RESTART', 'QUIT TO MENU'], g.pauseIndex, 340);
    ctx.restore();
  }

  private drawMatchOver(): void {
    const ctx = this.ctx;
    const g = this.game;
    this.panel(0.78);
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const winnerLeft = g.winner === 'left';
    const accent = winnerLeft ? COLORS.p1 : COLORS.p2;
    let headline: string;
    if (g.mode === 'solo') headline = winnerLeft ? 'PLAYER ONE WINS' : 'AI WINS';
    else headline = winnerLeft ? 'PLAYER ONE WINS' : 'PLAYER TWO WINS';

    ctx.font = font(48, 700);
    ctx.fillStyle = COLORS.text;
    ctx.shadowColor = accent;
    ctx.shadowBlur = 24;
    ctx.fillText(headline, FIELD_W / 2, 200);
    ctx.shadowBlur = 0;

    ctx.font = font(16);
    ctx.fillStyle = COLORS.dim;
    ctx.fillText('FINAL SCORE', FIELD_W / 2, 268);

    ctx.font = font(92, 700);
    ctx.fillStyle = COLORS.text;
    ctx.fillText(`${g.score.p1} \u2014 ${g.score.p2}`, FIELD_W / 2, 348);

    this.drawMenuItems(['PLAY AGAIN', 'MENU'], g.overIndex, 480);

    ctx.font = font(14);
    ctx.fillStyle = COLORS.dim;
    ctx.globalAlpha = 0.85;
    ctx.fillText('ENTER select \u00b7 ESC menu', FIELD_W / 2, 610);
    ctx.restore();
  }

  private drawDebugOverlay(): void {
    const ctx = this.ctx;
    const g = this.game;
    const f = (n: number): string => n.toFixed(1);

    const s = g.snapshot() as {
      screen: string;
      mode: string;
      score: { p1: number; p2: number };
      ball: { x: number; y: number; vx: number; vy: number; speed: number; spin: number; held: boolean };
      paddles: { left: { cy: number; vy: number }; right: { cy: number; vy: number } };
      obstacles: { cx: number; cy: number; theta: number }[];
      simTime: number;
    };

    const lines = [
      `screen ${s.screen}   mode ${s.mode}`,
      `score  ${s.score.p1} : ${s.score.p2}`,
      `ball   x ${f(s.ball.x)}  y ${f(s.ball.y)}`,
      `       vx ${f(s.ball.vx)}  vy ${f(s.ball.vy)}`,
      `       speed ${f(s.ball.speed)}  spin ${f(s.ball.spin)}`,
      `       held ${s.ball.held}`,
      `L paddle  cy ${f(s.paddles.left.cy)}  vy ${f(s.paddles.left.vy)}`,
      `R paddle  cy ${f(s.paddles.right.cy)}  vy ${f(s.paddles.right.vy)}`,
      `obs A  cx ${f(s.obstacles[0].cx)} cy ${f(s.obstacles[0].cy)} th ${s.obstacles[0].theta.toFixed(3)}`,
      `obs B  cx ${f(s.obstacles[1].cx)} cy ${f(s.obstacles[1].cy)} th ${s.obstacles[1].theta.toFixed(3)}`,
      `simTime ${s.simTime.toFixed(2)}  step ${1 / 120}s`,
      `AI max ${AI_MAX_SPEED}  spin cap ${SPIN_MAX}  trail ${TRAIL_WINDOW_S}s  cap ${MAX_SPEED}`,
    ];

    const x = 20;
    const y = 56;
    const lh = 17;
    const w = 344;
    const h = lines.length * lh + 16;

    ctx.save();
    ctx.fillStyle = 'rgba(5, 7, 11, 0.88)';
    ctx.strokeStyle = 'rgba(138, 148, 166, 0.45)';
    ctx.lineWidth = 1;
    ctx.fillRect(x, y, w, h);
    ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
    ctx.font = font(12.5);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    lines.forEach((ln, i) => {
      ctx.fillStyle = i === 0 ? COLORS.text : COLORS.dim;
      ctx.fillText(ln, x + 10, y + 9 + i * lh);
    });
    ctx.restore();
  }
}
