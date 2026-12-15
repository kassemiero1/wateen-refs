// Browser preview test: runs the TV screen and the phone page in Chromium on this
// computer, sends a message from the phone page, and checks the TV screen shows it.
// It cannot prove webOS behaviour; it proves the pages and the round trip work.
'use strict';
var path = require('path');
var fs = require('fs');
var assert = require('assert');

process.env.NODE_PATH = [path.join(__dirname, 'mocks'), process.env.NODE_PATH].filter(Boolean).join(path.delimiter);
require('module').Module._initPaths();
process.env.THEKR_DEV = '1'; // fixed token "dev" for the preview

var svc = require('../service/service.js');
var Service = require('webos-service');
var { chromium, devices } = require('playwright');

var outDir = path.join(__dirname, 'output');
fs.mkdirSync(outDir, { recursive: true });

(async function () {
  console.log('browser.test.js');
  await new Promise(function (resolve) { Service.last.call('start', {}, {}, resolve); });
  assert.strictEqual(svc.state.port, 8730, 'preview expects port 8730');

  var browser = await chromium.launch();
  var errors = [];

  var tv = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
  tv.on('pageerror', function (e) { errors.push('tv: ' + e.message); });
  await tv.goto('file://' + path.join(__dirname, '..', 'app', 'index.html') + '?devtoken=dev');
  await tv.waitForFunction(function () {
    var li = document.querySelectorAll('#checks li.ok');
    return li.length >= 6 && document.querySelector('#qr svg');
  }, null, { timeout: 10000 });
  console.log('  ✓ TV screen loads, checks pass in preview, QR code drawn');

  var phoneCtx = await browser.newContext(Object.assign({}, devices['Pixel 7']));
  var phone = await phoneCtx.newPage();
  phone.on('pageerror', function (e) { errors.push('phone: ' + e.message); });
  await phone.goto('http://127.0.0.1:8730/?t=dev');
  await phone.waitForSelector('#dot.ok', { timeout: 10000 });
  console.log('  ✓ phone page connects to the service');

  await phone.fill('#text', 'السلام عليكم ورحمة الله');
  await phone.click('#send');
  await phone.waitForFunction(function () { return /وصلت/.test(document.getElementById('result').textContent); }, null, { timeout: 5000 });
  await tv.waitForFunction(function () {
    return document.getElementById('lastMessage').textContent === 'السلام عليكم ورحمة الله';
  }, null, { timeout: 5000 });
  console.log('  ✓ message sent from phone appears on TV screen');

  await tv.waitForTimeout(1300); // let the flash animation finish before the screenshot
  await tv.screenshot({ path: path.join(outDir, 'tv-preview.png') });
  await phone.waitForSelector('#log li');
  await phone.screenshot({ path: path.join(outDir, 'phone-preview.png') });
  console.log('  ✓ screenshots saved to test/output/');

  var wrong = await browser.newPage();
  await wrong.goto('http://127.0.0.1:8730/?t=wrong');
  await wrong.waitForSelector('#dot.bad', { timeout: 10000 });
  console.log('  ✓ phone page with a wrong token shows an error');

  assert.deepStrictEqual(errors, [], 'no JavaScript errors');
  console.log('  ✓ no JavaScript errors on either page');

  await browser.close();
  svc.state.server.close();
  console.log('browser.test.js: passed');
  process.exit(0);
})().catch(function (e) {
  console.error('FAILED: ' + (e && e.stack || e));
  process.exit(1);
});
