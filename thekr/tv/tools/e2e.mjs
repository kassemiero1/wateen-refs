// End-to-end check in a headless browser: preview service + TV app + phone panel.
// Sets a PIN on the phone, makes changes, and checks they reach the TV screen.
// THEKR_NODE=<path to an older node> runs the service the way older TVs do.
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

const svc = spawn(process.env.THEKR_NODE || process.execPath, [path.join(root, 'dist/service/preview.js')], { env: { ...process.env, THEKR_HOST: '127.0.0.1' }, stdio: 'pipe' });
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
  // Normal screen: in the centre panel. Adhan/iqama/prayer time: in the side note (or the prayer screen).
  const urgTxt = await tv.evaluate(() => { const e = document.querySelector('.urgent-text, .note.urgent .note-t, #prayerUrgent:not(.hidden)'); return e ? e.textContent : ''; });
  check(urgTxt === 'صلاة الجنازة بعد العصر', 'urgent message shows on the TV');
  await tv.screenshot({ path: path.join(out, 'tv-urgent.png') });

  // Content: source required, then shown; hide works.
  await p.click('[data-tab=content]');
  await p.click('[data-a=newContent]');
  await p.fill('#c_text', '[نص تجريبي للاختبار]');
  await p.click('[data-a=saveContent]');
  await p.waitForTimeout(300);
  check(await tv.evaluate(() => window.__thekr.config.content.length) === 0, 'text without a source is refused');
  await p.fill('#c_src', '[مصدر تجريبي]');
  await p.click('[data-a=saveContent]');
  await p.waitForTimeout(400);
  await p.screenshot({ path: path.join(out, 'phone-content.png'), fullPage: true });
  let st = await tv.evaluate(() => window.__thekr.config.content.map((c) => c.status));
  check(st.length === 1 && st[0] === 'active', 'text with a source is shown on the TV');
  await p.click('[data-a=toggleContent]');
  await p.waitForTimeout(400);
  st = await tv.evaluate(() => window.__thekr.config.content.map((c) => c.status));
  check(st[0] === 'hidden', 'manager can hide a text');
  // Tap a library text to read it in full.
  await p.click('details.libgrp >> nth=0');
  await p.click('details.libgrp >> nth=0 >> [data-a=viewContent] >> nth=0');
  await p.waitForTimeout(200);
  const full = await p.evaluate(() => { const el = document.querySelector('.sheet .full-text'); return el ? el.textContent.length : 0; });
  check(full > 0 && !(await p.evaluate(() => document.querySelector('.sheet .full-text').textContent.endsWith('…'))), 'tapping a text shows it in full');
  await p.screenshot({ path: path.join(out, 'phone-view-text.png') });
  await p.click('.sheet [data-a=close]');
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
  // Turn the urgent message off so it does not cover the demo checks.
  await tv.evaluate(() => { const t = window.__thekr; const c = t.config; c.urgent = null; t.config = c; });
  await p.click('[data-a=devToday]');
  await p.waitForTimeout(400);
  const dm = await tv.evaluate(() => window.__thekr.config.system.devModeRenewedAt);
  check(typeof dm === 'number', 'Dev Mode renewal date reached the TV');

  // Layout preview: choosing a layout shows on the TV before saving; cancel puts it back.
  await p.selectOption('#lk_lday', 'c');
  await p.selectOption('#lk_lnight', 'c');
  await tv.waitForTimeout(900);
  const lPrev = await tv.evaluate(() => document.getElementById('screen').className);
  check(/layout-c/.test(lPrev), 'layout preview shows on the TV (' + lPrev + ')');
  await p.click('[data-a=cancelLook]');
  await tv.waitForTimeout(700);
  const lBack = await tv.evaluate(() => document.getElementById('screen').className);
  check(/layout-a/.test(lBack), 'cancel puts the layout back (' + lBack + ')');

  // Upright TV: the picture turns and an upright layout is used, live.
  await p.selectOption('#lk_orient', 'portrait-right');
  await tv.waitForTimeout(900);
  const up = await tv.evaluate(() => ({ st: document.getElementById('stage').className, sc: document.getElementById('screen').className }));
  check(/portrait/.test(up.st) && /layout-v1/.test(up.sc), 'upright TV preview turns the screen (' + up.sc + ')');
  await p.click('[data-a=cancelLook]');
  await tv.waitForTimeout(700);
  const flat = await tv.evaluate(() => document.getElementById('stage').className);
  check(!/portrait/.test(flat), 'cancel turns it back');

  // Logo: upload from the phone, resized there, shown on the TV.
  await p.setInputFiles('#logoFile', path.join(root, 'test/fixtures/sample-logo.png'));
  await tv.waitForTimeout(1200);
  const logo = await tv.evaluate(() => { const i = document.getElementById('mosqueLogo'); return { cfg: (window.__thekr.config.logo || '').slice(0, 22), shown: !i.classList.contains('hidden') && !!i.getAttribute('src') }; });
  check(logo.cfg === 'data:image/png;base64,' && logo.shown, 'logo uploaded from the phone shows on the TV');
  await p.waitForTimeout(300);
  await p.setInputFiles('#logoFile2', path.join(root, 'test/fixtures/sample-logo-white.png'));
  await tv.waitForTimeout(1200);
  const l2 = await tv.evaluate(() => (window.__thekr.config.logo2 || '').slice(0, 22));
  check(l2 === 'data:image/png;base64,', 'second colour version of the logo reaches the TV');
  await p.waitForTimeout(300);
  await p.selectOption('#lk_logo', 'replace');
  await tv.waitForTimeout(900);
  const rep = await tv.evaluate(() => document.getElementById('mosque').className);
  check(/logo-replace/.test(rep), 'logo placement preview reaches the TV');
  await p.click('[data-a=cancelLook]');
  await tv.waitForTimeout(500);

  // Sounds: preview from the phone plays on the TV.
  await p.click('[data-a=testSound][data-k=iqama]');
  await tv.waitForTimeout(500);
  const sl = await tv.evaluate(() => window.__thekr.soundLog.map((x) => x.kind));
  check(sl.includes('iqama'), 'sound preview reached the TV (' + sl.join(',') + ')');

  // Demo: Ramadan + prayer from the phone.
  await p.check('#dm_ram');
  await p.click('[data-a=demo][data-k=adhan]');
  await tv.waitForTimeout(5500);
  const d1 = await tv.evaluate(() => ({ demo: !!window.__thekr.demo, sounds: window.__thekr.soundLog.map((x) => x.kind) }));
  check(d1.demo && d1.sounds.filter((k) => k === 'alert').length >= 1, 'demo Ramadan + adhan runs and the alert beep plays');
  check((await tv.locator('#hijri').textContent()).includes('رمضان'), 'demo date is in Ramadan');
  await tv.screenshot({ path: path.join(out, 'demo-ramadan-adhan.png') });
  await p.click('[data-a=demo][data-k=prayer]');
  await tv.waitForTimeout(1500);
  check(await tv.locator('#prayerScreen:not(.hidden)').count() === 1, 'demo Ramadan + prayer shows the prayer screen');
  await p.click('[data-a=demo][data-k=iqama]');
  await tv.waitForTimeout(5500);
  const s2 = await tv.evaluate(() => window.__thekr.soundLog.map((x) => x.kind));
  check(s2[s2.length - 1] === 'iqama', 'demo iqama plays the iqama chime, not the alert');
  await p.uncheck('#dm_ram'); await p.check('#dm_fri');
  await p.click('[data-a=demo][data-k=friday]');
  await tv.waitForTimeout(1500);
  await tv.screenshot({ path: path.join(out, 'demo-friday.png') });
  check((await tv.locator('.chip').first().textContent()).includes('الجمعة'), 'demo Friday shows the khutbah card');
  await p.click('[data-a=demo][data-k=stop]');
  await tv.waitForTimeout(800);
  check(!(await tv.evaluate(() => !!window.__thekr.demo)), 'demo stops from the phone');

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
