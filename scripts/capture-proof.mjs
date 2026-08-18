// Carom — proof-of-implementation captures (specs/proof.md) plus a smoke test
// of the window.__carom API. Serves the built dist/ and drives the real game
// in the project-local Playwright Chromium.
//
// Outputs (committed): proof/title.png, proof/gameplay.png, proof/game-over.png,
// proof/rally.webm

import { chromium } from 'playwright';
import http from 'node:http';
import { readFile, mkdir, rm } from 'node:fs/promises';
import { mkdtempSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
const proofDir = path.join(root, 'proof');
const PORT = 4599;
const BASE_URL = `http://127.0.0.1:${PORT}/`;

// ---------------------------------------------------------------- utilities

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.png': 'image/png',
};

async function startServer() {
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url || '/', BASE_URL);
    try {
      let file = path.normalize(path.join(dist, decodeURIComponent(url.pathname)));
      if (!file.startsWith(dist)) file = path.join(dist, 'index.html');
      let data;
      try {
        data = await readFile(file);
      } catch {
        file = path.join(dist, 'index.html');
        data = await readFile(file);
      }
      res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' });
      res.end(data);
    } catch {
      res.writeHead(404).end('not found');
    }
  });
  await new Promise((resolve) => server.listen(PORT, '127.0.0.1', resolve));
  return server;
}

let failures = 0;
function check(name, cond, extra = '') {
  if (cond) console.log(`  PASS  ${name}`);
  else {
    failures++;
    console.error(`  FAIL  ${name}${extra ? ` — ${extra}` : ''}`);
  }
}

const pageErrors = [];
function watchPage(page) {
  page.on('pageerror', (err) => pageErrors.push(String(err)));
  page.on('console', (msg) => {
    if (msg.type() === 'error') pageErrors.push(msg.text());
  });
}

async function newGamePage(context, errors) {
  const page = await context.newPage();
  page.on('pageerror', (err) => errors.push(String(err)));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  await page.goto(BASE_URL);
  await page.waitForFunction(() => Boolean(window.__carom), undefined, { timeout: 10_000 });
  await page.waitForTimeout(200);
  return page;
}

// ---------------------------------------------------------------- main

await readFile(path.join(dist, 'index.html')); // throws if dist/ is missing

await rm(proofDir, { recursive: true, force: true });
await mkdir(proofDir, { recursive: true });

const server = await startServer();
const browser = await chromium.launch({ args: ['--no-sandbox'] });

try {
  // -------------------------------------------------- title screen capture
  const shotContext = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    deviceScaleFactor: 1,
  });
  const page = await newGamePage(shotContext, pageErrors);

  const version = await page.evaluate(() => window.__carom.version);
  check('window.__carom present with version 1', version === 1);
  const initial = await page.evaluate(() => window.__carom.snapshot());
  check('initial screen is title', initial.screen === 'title', JSON.stringify(initial.screen));

  await page.screenshot({ path: path.join(proofDir, 'title.png') });
  console.log('captured proof/title.png');

  // -------------------------------------------------- API smoke test
  console.log('API smoke test:');

  const menuNav = await page.evaluate(() => {
    const c = window.__carom;
    c.reset({ seed: 1 });
    const atTitle = c.snapshot().screen === 'title';
    c.press('ArrowDown'); // select VERSUS
    c.press('Enter');
    const s = c.snapshot();
    return { atTitle, screen: s.screen, mode: s.mode, held: s.ball.held };
  });
  check('press() drives menu navigation into a match', menuNav.atTitle && menuNav.screen === 'countdown' && menuNav.mode === 'versus' && menuNav.held);

  const heldMove = await page.evaluate(() => {
    const c = window.__carom;
    c.keyDown('KeyS');
    c.step(30);
    const cy = c.snapshot().paddles.left.cy;
    c.keyUp('KeyS');
    return cy;
  });
  check('held movement key moves paddle at 720 px/s in countdown (360 -> 540)', Math.abs(heldMove - 540) < 0.5, String(heldMove));

  const spin = await page.evaluate(() => {
    const c = window.__carom;
    c.reset({ seed: 5 });
    c.startMatch('versus');
    c.serve();
    c.setPaddle('left', { cy: 300, vy: 720 });
    c.setBall(0, { x: 120, y: 362, vx: -520, vy: 0, spin: 0 });
    c.step(12);
    const s = c.snapshot();
    return { vx: s.ball.vx, spin: s.ball.spin, speed: s.ball.speed };
  });
  check('paddle bounce reflects the ball', spin.vx > 0, JSON.stringify(spin));
  check('paddle motion imparts spin (~612 from vy 720)', spin.spin > 500 && spin.spin <= 900, JSON.stringify(spin));
  check('paddle hit accelerates ball (~540.8)', Math.abs(spin.speed - 540.8) < 4, String(spin.speed));

  const toLoud = await page.evaluate(() => {
    const c = window.__carom;
    const threw = [];
    try { c.step(-1); } catch { threw.push('step(-1)'); }
    try { c.step(1.5); } catch { threw.push('step(1.5)'); }
    try { c.setBall(1, {}); } catch { threw.push('setBall(1)'); }
    try { c.startMatch('bogus'); } catch { threw.push('startMatch(bogus)'); }
    try { c.setObstacleClock(-3); } catch { threw.push('setObstacleClock(-3)'); }
    c.reset({ seed: 2 });
    const zero = c.step(0);
    return { threw, zeroOk: zero.screen === 'title' };
  });
  check('invalid API calls fail loudly', toLoud.threw.length === 5 && toLoud.zeroOk, JSON.stringify(toLoud));

  const determinism = await page.evaluate(() => {
    const c = window.__carom;
    const run = () => {
      c.reset({ seed: 42 });
      c.startMatch('solo');
      c.serve();
      c.keyDown('KeyW');
      c.step(600);
      c.keyUp('KeyW');
      return JSON.stringify(c.snapshot());
    };
    const a = run();
    const b = run();
    return { equal: a === b, a: JSON.parse(a) };
  });
  check('same seed + same steps => identical state (deterministic core)', determinism.equal);
  check('AI played during the deterministic run (right paddle left center)', Math.abs(determinism.a.paddles.right.cy - 360) > 5, String(determinism.a.paddles.right.cy));
  check('obstacle clock advanced and obstacles report poses', determinism.a.obstacles.length === 2 && determinism.a.obstacles[0].theta > 0);

  const point = await page.evaluate(() => {
    const c = window.__carom;
    c.reset({ seed: 8 });
    c.startMatch('versus');
    c.serve();
    c.setPaddle('right', { cy: 120 });
    c.setBall(0, { x: 1180, y: 520, vx: 760, vy: 0 });
    let s;
    for (let i = 0; i < 240; i++) {
      s = c.step(1);
      if (s.screen === 'countdown') break;
    }
    return s;
  });
  check('driven point scores for the left player and re-serves toward the receiver', point.screen === 'countdown' && point.score.p1 === 1 && point.score.p2 === 0 && point.ball.held, JSON.stringify(point));

  // -------------------------------------------------- gameplay capture
  await page.evaluate(() => {
    const c = window.__carom;
    c.reset({ seed: 7 });
    c.startMatch('versus');
    c.setScore(3, 5);
    c.setPaddle('left', { cy: 292 });
    c.setPaddle('right', { cy: 452 });
    c.setObstacleClock(1.05);
    c.serve();
    c.setBall(0, { x: 320, y: 250, vx: 590, vy: 96, spin: 280 });
    c.step(12);
    return c.snapshot();
  });
  await page.waitForTimeout(120);
  await page.screenshot({ path: path.join(proofDir, 'gameplay.png') });
  console.log('captured proof/gameplay.png');

  // -------------------------------------------------- match-over capture
  const over = await page.evaluate(() => {
    const c = window.__carom;
    c.reset({ seed: 3 });
    c.startMatch('solo');
    c.setScore(9, 10);
    c.setPaddle('left', { cy: 150 });
    c.setPaddle('right', { cy: 360 });
    c.serve();
    c.setBall(0, { x: 100, y: 520, vx: -780, vy: 40 });
    let s;
    for (let i = 0; i < 240; i++) {
      s = c.step(1);
      if (s.screen === 'matchover') break;
    }
    return s;
  });
  check('match over reached with winner and final score', over.screen === 'matchover' && over.winner === 'right' && over.score.p1 === 9 && over.score.p2 === 11, JSON.stringify(over));
  await page.waitForTimeout(150);
  await page.screenshot({ path: path.join(proofDir, 'game-over.png') });
  console.log('captured proof/game-over.png');

  // -------------------------------------------------- rally clip capture
  const tmpVideo = mkdtempSync(path.join(os.tmpdir(), 'carom-video-'));
  const videoContext = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    deviceScaleFactor: 1,
    recordVideo: { dir: tmpVideo, size: { width: 1280, height: 720 } },
  });
  const videoPage = await newGamePage(videoContext, pageErrors);

  await videoPage.evaluate(() => {
    const c = window.__carom;
    c.reset({ seed: 11 });
    c.startMatch('versus');
    c.serve();
    c.setAutoStep(true);
  });

  let held = { l: null, r: null };
  const start = Date.now();
  while (Date.now() - start < 7000) {
    held = await videoPage.evaluate(
      ({ held }) => {
        const c = window.__carom;
        const s = c.snapshot();
        const decide = (cy, approaching, upKey, downKey) => {
          const target = approaching && !s.ball.held ? s.ball.y : 360;
          const err = target - cy;
          if (err > 14) return downKey;
          if (err < -14) return upKey;
          return null;
        };
        const wantL = decide(s.paddles.left.cy, s.ball.vx < 0, 'KeyW', 'KeyS');
        const wantR = decide(s.paddles.right.cy, s.ball.vx > 0, 'ArrowUp', 'ArrowDown');
        if (held.l && held.l !== wantL) c.keyUp(held.l);
        if (wantL && wantL !== held.l) c.keyDown(wantL);
        if (held.r && held.r !== wantR) c.keyUp(held.r);
        if (wantR && wantR !== held.r) c.keyDown(wantR);
        return { l: wantL, r: wantR };
      },
      { held },
    );
    await new Promise((r) => setTimeout(r, 40));
  }
  const rallyState = await videoPage.evaluate(() => window.__carom.snapshot()).catch(() => null);
  if (held.l) await videoPage.evaluate((k) => window.__carom.keyUp(k), held.l);
  if (held.r) await videoPage.evaluate((k) => window.__carom.keyUp(k), held.r);

  const videoPath = await videoPage.video().path();
  await videoContext.close();
  const { rename } = await import('node:fs/promises');
  await rename(videoPath, path.join(proofDir, 'rally.webm'));
  await rm(tmpVideo, { recursive: true, force: true });
  console.log('captured proof/rally.webm');

  check('rally clip recorded (ball reached a live rally)', rallyState !== null && rallyState.simTime > 2, rallyState ? String(rallyState.simTime) : 'no snapshot');

  await shotContext.close();
} finally {
  await browser.close();
  server.close();
}

check('no page errors or console errors during all captures', pageErrors.length === 0, pageErrors.slice(0, 3).join(' | '));

for (const f of ['title.png', 'gameplay.png', 'game-over.png', 'rally.webm']) {
  check(`proof/${f} exists`, statSync(path.join(proofDir, f)).size > 0);
}

if (failures > 0) {
  console.error(`\n${failures} check(s) failed`);
  process.exit(1);
}
console.log('\nAll proof captures and checks passed.');
