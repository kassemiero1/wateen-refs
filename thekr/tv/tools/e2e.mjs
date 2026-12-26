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
  await p.waitForTimeout(200);
  // One day's texts: see, add, swap, remove, more, undo, back to automatic.
  const plan = () => tv.evaluate(() => { const v = Object.values(window.__thekr.config.dayPlans); return v[0] || null; });
  const rows = () => p.locator('#dayList .dt').count();
  check(await rows() === 10, 'today lists its 10 texts (' + await rows() + ')');
  await p.screenshot({ path: path.join(out, 'phone-day.png'), fullPage: true });
  await p.click('[data-a=dayCount][data-v="1"]'); await p.waitForTimeout(400);
  check(await rows() === 11 && (await plan()).length === 11, 'plus adds one text to the day');
  await p.click('.toast [data-a=undo]'); await p.waitForTimeout(400);
  check(await rows() === 10 && await plan() === null, 'undo takes it back');
  // A slow TV: quick taps all count, and a form opened meanwhile stays open.
  await p.route('**/api/op', async (r) => { await new Promise((x) => setTimeout(x, 700)); await r.continue(); });
  for (let k = 0; k < 3; k++) await p.click('[data-a=dayCount][data-v="1"]');
  await p.click('[data-a=dayAdd]'); await p.fill('#d_q', 'الجار');
  await p.waitForTimeout(3000);
  check((await plan() || []).length === 13, 'three quick taps on a slow TV add three texts');
  check(await p.inputValue('#d_q').catch(() => '') === 'الجار', 'the form opened meanwhile stays open');
  await p.unroute('**/api/op');
  await p.click('.sheet [data-a=close]'); await p.click('[data-a=dayAuto]'); await p.waitForTimeout(400);
  await p.click('[data-a=dayAdd]'); await p.waitForTimeout(200);
  await p.fill('#d_q', 'الجار'); await p.click('[data-a=dayFilter][data-v=hadith]');
  const found = await p.locator('.pk:not(.hidden)').count();
  await p.screenshot({ path: path.join(out, 'phone-day-add.png') });
  check(found > 0 && found < 40, 'search finds hadiths about the neighbour (' + found + ')');
  const picked = await p.locator('.pk:not(.hidden)').first().getAttribute('data-id');
  await p.locator('.pk:not(.hidden)').first().click(); await p.waitForTimeout(400);
  check((await plan())[0] === picked && await rows() === 11, 'picked hadith is first on the day');
  await p.click('#dayList [data-a=daySwap] >> nth=1'); await p.waitForTimeout(200);
  const other = await p.locator('.pk').first().getAttribute('data-id');
  await p.locator('.pk').first().click(); await p.waitForTimeout(400);
  check((await plan())[1] === other && await rows() === 11, 'swap keeps the place and the number');
  await p.click('#dayList [data-a=dayRemove] >> nth=1'); await p.waitForTimeout(400);
  check(!(await plan()).includes(other) && await rows() === 10, 'remove takes one off');
  await p.screenshot({ path: path.join(out, 'phone-day-edited.png'), fullPage: true });
  await p.click('.days button >> nth=1'); await p.waitForTimeout(200);
  check(await p.locator('[data-a=dayAuto]').count() === 0, 'tomorrow is untouched');
  await p.click('.days button >> nth=0'); await p.waitForTimeout(200);
  await p.click('[data-a=dayAuto]'); await p.waitForTimeout(400);
  check(await plan() === null, 'the day goes back to automatic');
  await p.click('[data-a=dayAdd]'); await p.click('[data-a=dayWrite]'); await p.waitForTimeout(200);
  await p.fill('#c_text', '[نص اليوم]'); await p.click('[data-a=saveContent]'); await p.waitForTimeout(300);
  check(await plan() === null, 'a written text without a source is refused here too');
  await p.fill('#c_src', '[مصدر]'); await p.click('[data-a=saveContent]'); await p.waitForTimeout(900);
  check((await plan() || []).length === 11, 'a written text joins the day');
  await p.click('[data-a=lib][data-v=all]'); await p.click('[data-a=openContent]'); await p.click('[data-a=delContent]'); await p.click('[data-a=confirmYes]'); await p.waitForTimeout(500);
  check((await plan() || []).length === 10, 'deleting a text takes it off its days');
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

  const page = async (name) => { if (await p.locator('.back').count()) { await p.click('.back'); await p.waitForTimeout(150); } await p.click('[data-a=page][data-v=' + name + ']'); await p.waitForTimeout(150); };
  const shot = async (name) => { await p.waitForTimeout(150); await p.screenshot({ path: path.join(out, 'phone-' + name + '.png'), fullPage: true }); };
  const cls = (id) => tv.evaluate((x) => document.getElementById(x).className, id);

  // Colours: a tap is saved and shown on the TV; only the lists that count are there.
  await page('colors');
  await shot('colors-pair');
  check(await p.locator('.pics').count() === 2, 'day and night colours are two lists');
  await p.click('[data-a=themeMode][data-v=one]');
  await p.waitForTimeout(500);
  check(await p.locator('.pics').count() === 1, 'one colour all day is one list');
  await p.click('[data-a=pickTheme][data-v=hajar]');
  await tv.waitForTimeout(1300);
  check((await tv.evaluate(() => document.body.className)) === 'theme-hajar', 'tapped colour is on the TV');
  await shot('colors-one');
  await p.click('.toast [data-a=undo]');
  await tv.waitForTimeout(1300);
  check((await tv.evaluate(() => document.body.className)) !== 'theme-hajar', 'undo puts the colour back');
  // Quick taps: the last one wins, none is lost.
  for (const t of ['hajar', 'mihrab', 'jidar', 'sajjad']) await p.click('[data-a=pickTheme][data-v=' + t + ']');
  await tv.waitForTimeout(1200);
  check((await tv.evaluate(() => document.body.className)) === 'theme-sajjad' && await p.locator('[data-v=sajjad][aria-pressed=true]').count() === 1, 'after quick taps the last colour is on the TV and the phone');

  // Clock and numbers.
  await page('clock');
  await p.click('[data-a=pickNum][data-v=latin]'); await p.click('[data-a=pickClock][data-v="24"]'); await p.click('[data-set=showSeconds]');
  await tv.waitForTimeout(1200);
  const clk = await tv.evaluate(() => [document.getElementById('clockHm').textContent, document.getElementById('clockMer').textContent, document.getElementById('clockSec').textContent]);
  check(/^\d\d?:\d\d$/.test(clk[0]) && !clk[1] && !clk[2], 'numbers, 24 hours and no seconds reach the TV (' + clk.join('|') + ')');
  await shot('clock');

  // Layouts and an upright TV.
  await page('layout');
  await p.click('[data-a=pickLayout][data-v=c]');
  await tv.waitForTimeout(1300);
  check(/layout-c/.test(await cls('screen')), 'tapped layout is on the TV');
  await shot('layout');
  await p.click('[data-a=upright][data-v=yes]');
  await tv.waitForTimeout(1300);
  check(/portrait/.test(await cls('stage')) && /layout-v1/.test(await cls('screen')), 'upright TV turns the screen');
  await p.click('[data-a=layoutMode][data-v=auto]');
  await shot('layout-upright');
  await p.click('[data-a=upright][data-v=no]');
  await tv.waitForTimeout(1300);
  check(!/portrait/.test(await cls('stage')), 'and back');

  // Sizes: shown while dragging, saved on release.
  await page('text');
  await p.locator('[data-range=textScale]').evaluate((el) => { el.value = '130'; el.dispatchEvent(new Event('input', { bubbles: true })); });
  await tv.waitForTimeout(1300);
  check(await tv.locator('#demoBadge:not(.hidden)').count() === 1, 'size is previewed on the TV while dragging');
  await p.locator('[data-range=textScale]').evaluate((el) => { el.value = '130'; el.dispatchEvent(new Event('change', { bubbles: true })); });
  await p.click('[data-a=step][data-k=rotateSeconds][data-v="5"]');
  await tv.waitForTimeout(1300);
  const sz = await tv.evaluate(() => [window.__thekr.config.display.look.textScale, window.__thekr.config.display.rotateSeconds]);
  check(sz[0] === 130 && sz[1] === 25, 'size and seconds are saved (' + sz.join(',') + ')');
  await shot('text');
  await page('mosque');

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
  await p.click('[data-a=pickLogo][data-v=replace]');
  await tv.waitForTimeout(1300);
  check(/logo-replace/.test(await cls('mosque')), 'logo placement reaches the TV (' + await cls('mosque') + ' / ' + await tv.evaluate(() => window.__thekr.config.display.look.logoPlacement) + ')');
  await shot('mosque');
  await p.click('[data-a=pickLogo][data-v=beside]');
  await tv.waitForTimeout(500);
  await page('sound');
  await p.click('[data-a=pickTone][data-v=alert]');
  await tv.waitForTimeout(500);
  check(await tv.evaluate(() => window.__thekr.config.display.sound.iqamaTone) === 'alert', 'iqama sound choice reaches the TV');
  await shot('sound');

  // Sounds: preview from the phone plays on the TV.
  await p.click('[data-a=testSound][data-k=iqama]');
  await tv.waitForTimeout(500);
  const sl = await tv.evaluate(() => window.__thekr.soundLog.map((x) => x.kind));
  check(sl.includes('iqama'), 'sound preview reached the TV (' + sl.join(',') + ')');

  // Demo: Ramadan + prayer from the phone.
  await page('try');
  await shot('try');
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
