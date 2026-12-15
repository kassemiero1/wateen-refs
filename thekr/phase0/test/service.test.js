// Local test of the Phase 0 service, run on a computer with a mock of 'webos-service'.
// It proves the service logic; it does NOT prove the TV allows it (that is the on-TV test).
'use strict';
var path = require('path');
var http = require('http');
var assert = require('assert');

process.env.NODE_PATH = [path.join(__dirname, 'mocks'), process.env.NODE_PATH].filter(Boolean).join(path.delimiter);
require('module').Module._initPaths();
delete process.env.THEKR_DEV;

var svc = require('../service/service.js');
var Service = require('webos-service');
var service = Service.last;

function request(method, urlPath, body, headers) {
  return new Promise(function (resolve, reject) {
    var req = http.request({ host: '127.0.0.1', port: svc.state.port, method: method, path: urlPath, headers: headers || {} }, function (res) {
      var chunks = [];
      res.on('data', function (c) { chunks.push(c); });
      res.on('end', function () { resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') }); });
    });
    req.on('error', reject);
    if (body) { req.write(body); }
    req.end();
  });
}

function callMethod(name, payload, opts) {
  return new Promise(function (resolve) { service.call(name, payload, opts, resolve); });
}

var passed = 0;
function ok(name) { passed++; console.log('  ✓ ' + name); }

(async function () {
  console.log('service.test.js');

  var start = await callMethod('start', {});
  assert.strictEqual(start.returnValue, true);
  assert.ok(start.port >= 8730 && start.port <= 8739);
  assert.ok(/^[0-9a-f]{16}$/.test(start.token), 'random 16-hex token');
  ok('start opens the server on port ' + start.port + (start.url ? ' (' + start.url.replace(/t=.*/, 't=…') + ')' : ' (no LAN address in this container)'));

  var again = await callMethod('start', {});
  assert.strictEqual(again.port, start.port);
  ok('start is idempotent');

  var events = [];
  service.call('events', {}, { subscribe: true }, function (res) { events.push(res); });
  assert.strictEqual(events[0].subscribed, true);
  ok('events subscription accepted');

  var page = await request('GET', '/');
  assert.strictEqual(page.status, 200);
  assert.ok(page.body.indexOf('ذكر') >= 0);
  ok('phone page served');

  var noTok = await request('GET', '/api/status');
  assert.strictEqual(noTok.status, 403);
  var badTok = await request('GET', '/api/status?t=0000000000000000');
  assert.strictEqual(badTok.status, 403);
  ok('API refuses missing and wrong tokens');

  var t = '?t=' + start.token;
  var status = await request('GET', '/api/status' + t);
  assert.strictEqual(status.status, 200);
  assert.strictEqual(JSON.parse(status.body).ok, true);
  ok('status works with the right token');

  // Server-Sent Events listener
  var sseData = '';
  var sseReq = http.get({ host: '127.0.0.1', port: svc.state.port, path: '/api/events' + t }, function (res) {
    res.on('data', function (c) { sseData += c.toString('utf8'); });
  });
  await new Promise(function (r) { setTimeout(r, 100); });

  var post = await request('POST', '/api/message' + t, JSON.stringify({ text: 'السلام عليكم' }), { 'Content-Type': 'application/json' });
  assert.strictEqual(post.status, 200);
  await new Promise(function (r) { setTimeout(r, 100); });
  var pushed = events.filter(function (e) { return e.event && e.event.type === 'message'; });
  assert.strictEqual(pushed.length, 1);
  assert.strictEqual(pushed[0].event.message.text, 'السلام عليكم');
  ok('phone message reaches the TV app subscription');
  assert.ok(sseData.indexOf('"type":"hello"') >= 0 && sseData.indexOf('السلام عليكم') >= 0);
  ok('phone message also reaches SSE listeners');
  sseReq.destroy();

  var empty = await request('POST', '/api/message' + t, JSON.stringify({ text: '' }), { 'Content-Type': 'application/json' });
  assert.strictEqual(empty.status, 400);
  var big = await request('POST', '/api/message' + t, JSON.stringify({ text: 'x'.repeat(20000) }), { 'Content-Type': 'application/json' }).catch(function () { return { status: 413 }; });
  assert.strictEqual(big.status, 413);
  var junk = await request('POST', '/api/message' + t, '{not json', { 'Content-Type': 'application/json' });
  assert.strictEqual(junk.status, 400);
  ok('empty, oversized and malformed messages are rejected');

  var longText = 'ب'.repeat(500);
  var trimmed = await request('POST', '/api/message' + t, JSON.stringify({ text: longText }), { 'Content-Type': 'application/json' });
  assert.strictEqual(JSON.parse(trimmed.body).received.text.length, 200);
  ok('messages are capped at 200 characters');

  var cors = await request('OPTIONS', '/api/message' + t);
  assert.strictEqual(cors.status, 204);
  assert.strictEqual(cors.headers['access-control-allow-origin'], '*');
  ok('CORS preflight answered (TV app page can call the service)');

  var missing = await request('GET', '/api/nope' + t);
  assert.strictEqual(missing.status, 404);
  ok('unknown routes return 404');

  svc.state.server.close();
  console.log('service.test.js: ' + passed + ' checks passed');
  process.exit(0);
})().catch(function (e) {
  console.error('FAILED: ' + (e && e.stack || e));
  process.exit(1);
});
