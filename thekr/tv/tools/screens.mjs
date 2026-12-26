// Renders the TV screen in each state with a headless browser and saves PNGs
// to test/output/. Uses a fixed clock so every state can be reached on demand.
import { createRequire } from 'node:module';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { prepare, shots } from './shots.mjs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'test/output');
fs.mkdirSync(out, { recursive: true });
const svc = process.env.SVC || 'http://127.0.0.1:1';
const scale = Number(process.env.SCALE || 1);

const only = process.argv[2];

const browser = await chromium.launch();
for (const [name, at, o] of shots) {
  if (only && !name.includes(only)) continue;
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: scale });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error' && !/127\.0\.0\.1:1|ERR_CONNECTION|Failed to load resource|open-meteo/.test(m.text())) errors.push(m.text()); });
  await page.clock.setFixedTime(at);
  await page.addInitScript(prepare, o);
  const q = '?svc=' + encodeURIComponent(svc) + (o.overlay ? '&overlay=' + o.overlay : '');
  await page.goto('file://' + path.join(root, 'dist/app/index.html') + q);
  await page.waitForTimeout(o.sample ? 300 : 1200);
  if (o.sample) {
    // Show the announcement card first, then the approved sample.
    await page.evaluate(() => { const t = window.__thekr; const c = t.config; c.display.rotateSeconds = 300; t.config = c; });
    await page.waitForTimeout(900);
  }
  if (o.pick) {
    // Step the clock until the wanted card is on screen.
    for (let i = 0; i < (o.steps || 40); i++) {
      const txt = await page.evaluate(() => document.body.innerText);
      if (txt.includes(o.pick)) break;
      await page.evaluate((k) => window.__thekr.setNowOffset(k * 20000), i + 1);
      await page.waitForTimeout(150);
    }
  }
  await page.screenshot({ path: path.join(out, name + '.png') });
  console.log((errors.length ? '✗ ' : '✓ ') + name + (errors.length ? '  ' + errors.join(' | ') : ''));
  await ctx.close();
}
await browser.close();
