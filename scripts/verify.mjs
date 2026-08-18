// Carom — extended verification: gameplay rules, oriented-obstacle bounces,
// pause/menu navigation, and pixel-level sanity checks on the proof captures.
// Run after `npm run build` and (for the pixel checks) `npm run proof`.

import { chromium } from 'playwright';
import http from 'node:http';
import { readFile, mkdir, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
const proofDir = path.join(root, 'proof');
const PORT = 4598;
const BASE_URL = `http://127.0.0.1:${PORT}/`;

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.png': 'image/png' };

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
await new Promise((r) => server.listen(PORT, '127.0.0.1', r));

let failures = 0;
function check(name, cond, extra = '') {
  if (cond) console.log(`  PASS  ${name}`);
  else {
    failures++;
    console.error(`  FAIL  ${name}${extra ? ` — ${extra}` : ''}`);
  }
}

const pageErrors = [];
const browser = await chromium.launch({ args: ['--no-sandbox'] });
const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
const page = await context.newPage();
page.on('pageerror', (e) => pageErrors.push(String(e)));
page.on('console', (m) => m.type() === 'error' && pageErrors.push(m.text()));
await page.goto(BASE_URL);
await page.waitForFunction(() => Boolean(window.__carom));

// ------------------------------------------------ deuce / win-by-two

const deuce = await page.evaluate(() => {
  const c = window.__carom;
  const drivePoint = (towardLeft) => {
    c.serve();
    c.setPaddle('left', { cy: towardLeft ? 640 : 360 });
    c.setPaddle('right', { cy: towardLeft ? 360 : 80 });
    c.setBall(0, towardLeft
      ? { x: 130, y: 560, vx: -800, vy: 0 }
      : { x: 1150, y: 560, vx: 800, vy: 0 });
    for (let i = 0; i < 120; i++) {
      const s = c.step(1);
      if (s.screen !== 'playing') return s;
    }
    return c.snapshot();
  };
  c.reset({ seed: 20 });
  c.startMatch('versus');
  const results = [];
  c.setScore(10, 10);
  results.push(drivePoint(false)); // 11-10, keep playing
  results.push(drivePoint(true));  // 11-11, keep playing
  results.push(drivePoint(false)); // 12-11, keep playing
  results.push(drivePoint(false)); // 13-11, match over
  return results.map((s) => ({ screen: s.screen, score: s.score, winner: s.winner }));
});
check('11-10 does not end the match', deuce[0].screen === 'countdown' && deuce[0].score.p1 === 11 && deuce[0].score.p2 === 10, JSON.stringify(deuce[0]));
check('11-11 (deuce) does not end the match', deuce[1].screen === 'countdown' && deuce[1].score.p1 === 11 && deuce[1].score.p2 === 11, JSON.stringify(deuce[1]));
check('12-11 does not end the match', deuce[2].screen === 'countdown' && deuce[2].score.p1 === 12 && deuce[2].score.p2 === 11, JSON.stringify(deuce[2]));
check('13-11 ends the match with left winner', deuce[3].screen === 'matchover' && deuce[3].winner === 'left', JSON.stringify(deuce[3]));

// ------------------------------------------------ oriented obstacle bounce

const obb = await page.evaluate(() => {
  const c = window.__carom;
  c.reset({ seed: 4 });
  c.startMatch('versus');
  c.serve();
  c.setObstacleClock(0.45); // A tilted 27 deg, frozen
  c.setBall(0, { x: 490, y: 430, vx: 0, vy: -450 });
  c.setPaddle('left', { cy: 360 });
  c.setPaddle('right', { cy: 360 });
  const before = c.snapshot().ball;
  let after = before;
  for (let i = 0; i < 180; i++) {
    c.step(1);
    const s = c.snapshot();
    after = s.ball;
    if (i > 4 && after.vy > 0) break;
  }
  return { before, after };
});
const bounceAngle = Math.abs(
  Math.atan2(obb.after.vy, obb.after.vx) - Math.atan2(obb.before.vy, obb.before.vx),
);
check('obstacle bounce preserves speed', Math.abs(obb.after.speed - 450) < 1, JSON.stringify(obb.after));
check('tilted obstacle deflects the ball (non-axis bounce)', obb.after.vy > 0 && Math.abs(obb.after.vx) > 15 && bounceAngle > 0.08, JSON.stringify(obb.after));

// ------------------------------------------------ pause menu navigation

const pauseNav = await page.evaluate(() => {
  const c = window.__carom;
  c.reset({ seed: 6 });
  c.startMatch('versus');
  const seq = [];
  c.press('Escape');
  seq.push(c.snapshot().screen); // paused
  c.press('ArrowDown');
  c.press('Enter'); // RESTART
  const restarted = c.snapshot();
  seq.push(restarted.screen); // countdown again
  c.press('Escape');
  c.press('ArrowDown');
  c.press('ArrowDown'); // QUIT TO MENU
  c.press('Enter');
  seq.push(c.snapshot().screen); // title
  return { seq, simTimeAfterRestart: restarted.simTime };
});
check('pause menu: pause / restart / quit all navigate', pauseNav.seq.join(',') === 'paused,countdown,title', pauseNav.seq.join(','));
check('restart resets the match clock', pauseNav.simTimeAfterRestart <= 0.01, String(pauseNav.simTimeAfterRestart));

// ------------------------------------------------ pause freezes, resume continues

const freeze = await page.evaluate(() => {
  const c = window.__carom;
  c.reset({ seed: 12 });
  c.startMatch('versus');
  c.serve();
  c.step(10);
  const before = c.snapshot().ball.x;
  c.press('Escape');
  for (let i = 0; i < 30; i++) c.step(1);
  const frozen = c.snapshot().ball.x;
  c.press('Escape'); // Resume is the first item
  c.step(30);
  const after = c.snapshot().ball.x;
  return { before, frozen, after, screen: c.snapshot().screen };
});
check('paused field is frozen, resume continues', freeze.before === freeze.frozen && freeze.after !== freeze.frozen && freeze.screen === 'playing', JSON.stringify(freeze));

// ------------------------------------------------ mute toggle + overlay key

const mute = await page.evaluate(() => {
  const c = window.__carom;
  const m0 = c.snapshot().muted;
  c.press('KeyM');
  const m1 = c.snapshot().muted;
  c.press('KeyM');
  const m2 = c.snapshot().muted;
  c.press('Backquote'); // debug overlay on (render-side, no snapshot field)
  return { m0, m1, m2 };
});
check('M toggles mute on any screen', mute.m0 === false && mute.m1 === true && mute.m2 === false, JSON.stringify(mute));

// overlay screenshot sanity: text appears top-left when toggled
await page.evaluate(() => window.__carom.press('Escape')); // pause the live field behind the overlay
const overlayShot = path.join(dist, 'overlay-check.png');
await page.screenshot({ path: overlayShot });

// ------------------------------------------------ serve angles

const serves = await page.evaluate(() => {
  const c = window.__carom;
  c.reset({ seed: 99 });
  c.startMatch('versus');
  const out = [];
  for (let i = 0; i < 10; i++) {
    c.serve();
    const b = c.snapshot().ball;
    out.push({ deg: (Math.atan2(Math.abs(b.vy), Math.abs(b.vx)) * 180) / Math.PI, leftward: b.vx < 0 });
    c.setBall(0, { x: 640, y: 360, vx: 0, vy: 0 });
  }
  return out;
});
check('first serves travel toward player one', serves.every((s) => s.leftward), JSON.stringify(serves));
check('serve angles within 5..30 deg of horizontal with vertical component', serves.every((s) => s.deg >= 4.9 && s.deg <= 30.1), JSON.stringify(serves.map((s) => s.deg.toFixed(1))));

// ------------------------------------------------ spin curves the flight

const curve = await page.evaluate(() => {
  const c = window.__carom;
  c.reset({ seed: 14 });
  c.startMatch('versus');
  c.serve();
  c.setBall(0, { x: 300, y: 340, vx: 520, vy: 0, spin: 600 });
  let dyFlat;
  for (let i = 0; i < 60; i++) {
    c.step(1);
    dyFlat = c.snapshot().ball.y;
  }
  const withSpin = dyFlat;
  c.setBall(0, { x: 300, y: 340, vx: 520, vy: 0, spin: 0 });
  let dyNo;
  for (let i = 0; i < 60; i++) {
    c.step(1);
    dyNo = c.snapshot().ball.y;
  }
  return { withSpin, noSpin: dyNo };
});
check('spin curves the flight (lateral drift vs no spin)', Math.abs(curve.withSpin - curve.noSpin) > 8, JSON.stringify(curve));

// ------------------------------------------------ pixel checks on proof captures

async function loadImage(file) {
  const data = await readFile(file);
  const b64 = data.toString('base64');
  return await page.evaluateHandle(async (src) => {
    const img = new Image();
    await new Promise((res, rej) => {
      img.onload = res;
      img.onerror = rej;
      img.src = src;
    });
    const cvs = document.createElement('canvas');
    cvs.width = img.width;
    cvs.height = img.height;
    cvs.getContext('2d').drawImage(img, 0, 0);
    return cvs;
  }, `data:image/png;base64,${b64}`);
}

async function regionStats(handle, x, y, w, h) {
  return await page.evaluate(
    ([cvs, x, y, w, h]) => {
      const d = cvs.getContext('2d').getImageData(x, y, w, h).data;
      let nonBg = 0;
      let bright = 0;
      const counts = {};
      for (let i = 0; i < d.length; i += 4) {
        const r = d[i], g = d[i + 1], b = d[i + 2];
        const isBg = Math.abs(r - 11) < 28 && Math.abs(g - 14) < 28 && Math.abs(b - 20) < 28;
        if (!isBg) nonBg++;
        if (r > 150 && g > 150 && b > 150) bright++;
        const key = `${r >> 5}-${g >> 5}-${b >> 5}`;
        counts[key] = (counts[key] || 0) + 1;
      }
      const total = w * h;
      // dominant non-bg bucket
      let domColor = [0, 0, 0], domCount = 0;
      for (let i = 0; i < d.length; i += 4) {
        const r = d[i], g = d[i + 1], b = d[i + 2];
        const isBg = Math.abs(r - 11) < 28 && Math.abs(g - 14) < 28 && Math.abs(b - 20) < 28;
        if (!isBg) {
          const key = `${r >> 5}-${g >> 5}-${b >> 5}`;
          if (counts[key] > domCount) {
            domCount = counts[key];
            domColor = [r, g, b];
          }
        }
      }
      return { nonBg: nonBg / total, bright: bright / total, domColor };
    },
    [handle, x, y, w, h],
  );
}

function closeTo([r, g, b], [R, G, B], tol) {
  return Math.abs(r - R) <= tol && Math.abs(g - G) <= tol && Math.abs(b - B) <= tol;
}

if (existsSync(path.join(proofDir, 'title.png'))) {
  const title = await loadImage(path.join(proofDir, 'title.png'));
  const dims = await page.evaluate((c) => [c.width, c.height], title);
  check('title capture is 1280x720', dims[0] === 1280 && dims[1] === 720, dims.join('x'));
  const corner = await regionStats(title, 20, 20, 60, 40);
  check('title background is near #0b0e14', corner.nonBg < 0.05, JSON.stringify(corner));
  const menuArea = await regionStats(title, 340, 380, 600, 200);
  check('title menu items are drawn', menuArea.nonBg > 0.02, JSON.stringify(menuArea.nonBg));
  const logoArea = await regionStats(title, 340, 130, 600, 160);
  check('title CAROM logo is drawn bright', logoArea.bright > 0.05, JSON.stringify(logoArea));
  const paddleL = await regionStats(title, 44, 300, 24, 120);
  const paddleR = await regionStats(title, 1212, 300, 24, 120);
  check('left paddle present with player-one teal tint', paddleL.domColor[1] > paddleL.domColor[0] + 10 && paddleL.domColor[2] > paddleL.domColor[0], JSON.stringify(paddleL.domColor));
  check('right paddle present with player-two tint', paddleR.domColor[0] > paddleR.domColor[2], JSON.stringify(paddleR.domColor));

  const gameplay = await loadImage(path.join(proofDir, 'gameplay.png'));
  const hud = await regionStats(gameplay, 440, 36, 400, 90);
  check('HUD scores drawn bright near top center', hud.bright > 0.04 && closeTo(hud.domColor, [230, 237, 243], 60), JSON.stringify(hud));
  const leftHalf = await regionStats(gameplay, 40, 60, 600, 600);
  const rightHalf = await regionStats(gameplay, 640, 60, 600, 600);
  check('left paddle visible in gameplay', leftHalf.nonBg > 0.004, JSON.stringify(leftHalf.nonBg));
  check('right paddle visible in gameplay', rightHalf.nonBg > 0.004, JSON.stringify(rightHalf.nonBg));
  const midBand = await regionStats(gameplay, 380, 140, 520, 440);
  check('obstacles visible mid-field (orange tint present)', midBand.domColor[0] > midBand.domColor[2] + 20, JSON.stringify(midBand.domColor));
  const ballZone = await regionStats(gameplay, 200, 150, 420, 300);
  check('ball and trail are bright in the playfield', ballZone.bright > 0.001, JSON.stringify(ballZone));

  const over = await loadImage(path.join(proofDir, 'game-over.png'));
  const headline = await regionStats(over, 240, 140, 800, 140);
  check('game-over headline is drawn bright', headline.bright > 0.015 && headline.nonBg > 0.05, JSON.stringify(headline));
  const finalScore = await regionStats(over, 340, 280, 600, 140);
  check('game-over final score is drawn bright', finalScore.bright > 0.04, JSON.stringify(finalScore));
  const overMenu = await regionStats(over, 340, 440, 600, 120);
  check('game-over menu (PLAY AGAIN / MENU) is drawn', overMenu.nonBg > 0.02, JSON.stringify(overMenu));
} else {
  check('proof captures exist for pixel checks', false, 'run `npm run proof` first');
}

// overlay check screenshot region: first text line lives near (30, 64)
const overlayImg = await loadImage(overlayShot);
const overlayRegion = await regionStats(overlayImg, 30, 62, 300, 20);
check('debug overlay renders text when toggled', overlayRegion.nonBg > 0.03, JSON.stringify(overlayRegion.nonBg));
await rm(overlayShot, { force: true });

check('no page or console errors', pageErrors.length === 0, pageErrors.slice(0, 3).join(' | '));

await browser.close();
server.close();

if (failures > 0) {
  console.error(`\n${failures} check(s) failed`);
  process.exit(1);
}
console.log('\nAll extended verification checks passed.');
