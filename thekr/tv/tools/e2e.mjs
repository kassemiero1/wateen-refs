// End-to-end check in a headless browser: preview service + TV app + phone panel.
// Sets a PIN on the phone, makes changes, and checks they reach the TV screen.
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'test/output');
fs.mkdirSync(out, { recursive: true });

const svc = spawn(process.execPath, [path.join(root, 'dist/service/preview.js')], { env: { ...process.env, THEKR_HOST: '127.0.0.1' }, stdio: 'pipe' });
await new Promise((r) => svc.stdout.once('data', r));
const base = 'http://127.0.0.1:8730';
let fails = 0;
const check = (ok, name) => { console.log((ok ? '✓ ' : '✗ ') + name); if (!ok) fails++; };

const browser = await chromium.launch();
try {
  // TV app first: it syncs its saved config and creates the pairing link.
  const tvCtx = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
  const tv = await tvCtx.newPage();
  const tvErrors = [];
  tv.on('pageerror', (e) => tvErrors.push(String(e)));
  await tv.goto('file://' + path.join(root, 'dist/app/index.html') + '?svc=' + encodeURIComponent(base));
  await tv.waitForTimeout(1500);
  const pair = await tv.evaluate(() => window.__thekr.config.system.pairToken);
  check(!!pair, 'TV app synced with the service and got a pairing link');
  await tv.keyboard.press('Enter');
  await tv.waitForTimeout(400);
  check(await tv.locator('.ov-qr svg').count() === 1, 'OK button shows the QR code');
  await tv.screenshot({ path: path.join(out, 'overlay-connected.png') });
  await tv.keyboard.press('Escape');

  const ph = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const p = await ph.newPage();
  const phErrors = [];
  p.on('pageerror', (e) => phErrors.push(String(e)));
  await p.goto(base + '/?t=' + pair);
  await p.waitForSelector('#pin1');
  await p.screenshot({ path: path.join(out, 'phone-pin-setup.png') });
  await p.fill('#pin1', '4826'); await p.fill('#pin2', '4826');
  await p.click('[data-a=pinSetup]');
  await p.waitForSelector('nav.tabs');
  check(true, 'phone set the PIN and opened the panel');
  await p.waitForTimeout(300);
  await p.screenshot({ path: path.join(out, 'phone-today.png'), fullPage: true });

  // Announcement from the phone → TV.
  await p.click('[data-tab=ann]');
  await p.click('[data-a=newAnn]');
  await p.fill('#a_title', 'درس الاثنين');
  await p.fill('#a_text', 'درس بعد صلاة المغرب في المصلى الرئيسي');
  await p.click('[data-a=saveAnn]');
  await p.waitForTimeout(500);
  await p.screenshot({ path: path.join(out, 'phone-announcements.png'), fullPage: true });
  const tvAnn = await tv.evaluate(() => window.__thekr.config.announcements.map((a) => a.title));
  check(tvAnn.includes('درس الاثنين'), 'announcement reached the TV app');

  // Urgent message.
  await p.click('[data-a=urgent]');
  await p.fill('#u_text', 'صلاة الجنازة بعد العصر');
  await p.click('[data-a=saveUrgent]');
  await tv.waitForTimeout(1600);
  check((await tv.locator('.urgent-text').textContent()) === 'صلاة الجنازة بعد العصر', 'urgent message shows on the TV');
  await tv.screenshot({ path: path.join(out, 'tv-urgent.png') });

  // Content draft stays off the screen until approved.
  await p.click('[data-tab=content]');
  await p.click('[data-a=newContent]');
  await p.fill('#c_text', '[نص تجريبي للاختبار]');
  await p.fill('#c_src', '[مصدر تجريبي]');
  await p.click('[data-a=saveContent]');
  await p.waitForTimeout(400);
  await p.screenshot({ path: path.join(out, 'phone-content-draft.png'), fullPage: true });
  let st = await tv.evaluate(() => window.__thekr.config.content.map((c) => c.status));
  check(st.length === 1 && st[0] === 'draft', 'new text is a draft on the TV');
  await p.click('[data-a=approveContent]');
  await p.waitForTimeout(200);
  st = await tv.evaluate(() => window.__thekr.config.content.map((c) => c.status));
  check(st[0] === 'draft', 'approval refused without reviewer confirmation');
  await p.fill('#c_by', 'الشيخ');
  await p.check('#c_conf');
  await p.click('[data-a=approveContent]');
  await p.waitForTimeout(400);
  st = await tv.evaluate(() => window.__thekr.config.content.map((c) => c.status));
  check(st[0] === 'approved', 'approved after reviewer name + confirmation');
  await p.click('[data-a=urgentOff]').catch(() => undefined);

  await p.click('[data-tab=prayer]');
  await p.waitForTimeout(200);
  await p.screenshot({ path: path.join(out, 'phone-prayer.png'), fullPage: true });
  await p.fill('#fajr_iq', '30');
  await p.click('[data-a=saveSettings]');
  await p.waitForTimeout(400);
  const fajr = await tv.evaluate(() => window.__thekr.config.settings.prayers.fajr.iqama);
  check(fajr.kind === 'offset' && fajr.minutes === 30, 'iqama setting reached the TV');

  await p.click('[data-tab=more]');
  await p.waitForTimeout(200);
  await p.screenshot({ path: path.join(out, 'phone-more.png'), fullPage: true });
  await p.click('[data-a=devToday]');
  await p.waitForTimeout(400);
  const dm = await tv.evaluate(() => window.__thekr.config.system.devModeRenewedAt);
  check(typeof dm === 'number', 'Dev Mode renewal date reached the TV');

  // A second phone needs the PIN.
  const p2ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const p2 = await p2ctx.newPage();
  await p2.goto(base + '/?t=' + pair);
  await p2.waitForSelector('[data-a=pinLogin]');
  await p2.fill('#pin1', '1111'); await p2.click('[data-a=pinLogin]');
  await p2.waitForTimeout(300);
  check(await p2.locator('.err-text').count() === 1, 'second phone: wrong PIN refused');
  await p2.fill('#pin1', '4826'); await p2.click('[data-a=pinLogin]');
  await p2.waitForSelector('nav.tabs');
  check(true, 'second phone: right PIN accepted');

  // Reload the TV: settings come back from its own storage.
  await tv.reload();
  await tv.waitForTimeout(1500);
  const name = await tv.locator('#mosqueName').textContent();
  check(!!name, 'TV reload keeps settings');
  await tv.screenshot({ path: path.join(out, 'tv-after-changes.png') });
  check(tvErrors.length === 0, 'no TV script errors ' + tvErrors.join(' | '));
  check(phErrors.length === 0, 'no phone script errors ' + phErrors.join(' | '));
} finally {
  await browser.close();
  svc.kill();
}
process.exit(fails ? 1 : 0);
