// A saved copy with one value this version does not know: the service must keep the rest
// (name, PIN, logo) and put the copy aside as it was.
'use strict';
const path = require('path');
const fs = require('fs');
const os = require('os');
const { test, after } = require('node:test');
const assert = require('node:assert/strict');

process.env.NODE_PATH = path.join(__dirname, 'mocks');
require('module').Module._initPaths();
const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'thekr-')), 'config.json');
process.env.THEKR_BACKUP = file;
delete process.env.THEKR_DEV;
const logo = 'data:image/png;base64,iVBORw0KGgo=';
const saved = JSON.stringify({
  version: 1, rev: 12, mosque: { name: 'مسجد الاختبار' }, display: { theme: 'from-a-newer-version', clock24: true }, logo,
  system: { pinHash: 'hash', pinSalt: 'salt', sessions: [], pairToken: 'link', clockOffsetMs: 0 },
});
fs.writeFileSync(file, saved);

const thekr = require('../dist/service/service.js');
const svc = require('webos-service').last;

test('one unknown value in the saved copy does not cost the name, PIN or logo', () => {
  const c = thekr.state.config;
  assert.equal(c.rev, 12);
  assert.equal(c.mosque.name, 'مسجد الاختبار');
  assert.equal(c.logo, logo);
  assert.equal(c.system.pinHash, 'hash');
  assert.equal(c.system.pairToken, 'link');
  assert.equal(c.display.clock24, true);
  assert.equal(c.display.theme, 'auto');
  assert.equal(fs.readFileSync(file + '.original', 'utf8'), saved);
});

after(() => { void svc; setTimeout(() => process.exit(process.exitCode || 0), 50).unref(); });
