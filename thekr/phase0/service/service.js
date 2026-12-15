/*
 * Thekr — Phase 0 test service for LG webOS.
 *
 * Purpose: prove that a JS service bundled with a webOS TV app can
 *   1. stay alive while the app is open,
 *   2. open an HTTP server reachable from a phone on the same Wi-Fi,
 *   3. pass messages from the phone to the TV app.
 *
 * Written in conservative JavaScript (CommonJS, no optional chaining) because
 * the Node.js version inside webOS TV depends on the TV's platform version.
 */
'use strict';

var http = require('http');
var fs = require('fs');
var os = require('os');
var path = require('path');
var crypto = require('crypto');

var SERVICE_ID = 'com.thekr.app.service';
var FIRST_PORT = 8730;
var LAST_PORT = 8739;
var MAX_BODY_BYTES = 16 * 1024;
var MAX_MESSAGES = 20;

var Service = require('webos-service');
var service = new Service(SERVICE_ID);

var state = {
  server: null,
  port: null,
  token: process.env.THEKR_DEV === '1' ? 'dev' : crypto.randomBytes(8).toString('hex'),
  startedAt: Date.now(),
  listenError: null,
  messages: [],
  lunaSubscribers: {},
  sseClients: []
};

/* ---------- keep the service alive while the app needs it ----------
 * Started only after the first 'start' call has been answered, so a refusal
 * from the activity manager can never stop the service from replying. */
var keepAliveActivity = null;
var keepAliveRequested = false;
function requestKeepAlive() {
  if (keepAliveRequested) { return; }
  keepAliveRequested = true;
  try {
    if (service.activityManager && typeof service.activityManager.create === 'function') {
      service.activityManager.create('keepAlive', function (activity) {
        keepAliveActivity = activity;
      });
    }
  } catch (e) {
    console.error('[thekr] keepAlive activity failed: ' + e.message);
  }
}

/* ---------- helpers ---------- */
function lanAddresses() {
  var result = [];
  var ifaces = os.networkInterfaces();
  Object.keys(ifaces).forEach(function (name) {
    (ifaces[name] || []).forEach(function (addr) {
      var isV4 = addr.family === 'IPv4' || addr.family === 4;
      if (isV4 && !addr.internal) {
        result.push({ name: name, address: addr.address });
      }
    });
  });
  // Prefer Wi-Fi / Ethernet style interface names first.
  result.sort(function (a, b) {
    function rank(n) { return /^(wlan|wl|eth|en)/.test(n) ? 0 : 1; }
    return rank(a.name) - rank(b.name);
  });
  return result;
}

function primaryUrl() {
  var addrs = lanAddresses();
  if (!addrs.length || !state.port) { return null; }
  return 'http://' + addrs[0].address + ':' + state.port + '/?t=' + state.token;
}

function statusPayload() {
  return {
    returnValue: true,
    running: !!state.server,
    port: state.port,
    token: state.token,
    url: primaryUrl(),
    addresses: lanAddresses(),
    uptimeMs: Date.now() - state.startedAt,
    keepAlive: !!keepAliveActivity,
    listenError: state.listenError,
    messageCount: state.messages.length,
    lastMessage: state.messages.length ? state.messages[state.messages.length - 1] : null,
    node: process.version
  };
}

function broadcast(event) {
  // To the TV app via Luna subscriptions.
  Object.keys(state.lunaSubscribers).forEach(function (key) {
    try {
      state.lunaSubscribers[key].respond({ returnValue: true, subscribed: true, event: event });
    } catch (e) {
      delete state.lunaSubscribers[key];
    }
  });
  // To any browser listening with Server-Sent Events (TV app fallback, phone).
  var line = 'data: ' + JSON.stringify(event) + '\n\n';
  state.sseClients = state.sseClients.filter(function (res) {
    try { res.write(line); return true; } catch (e) { return false; }
  });
}

function sendJson(res, code, body) {
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*'
  });
  res.end(JSON.stringify(body));
}

function tokenOk(url) {
  var given = url.searchParams.get('t') || '';
  var expected = state.token;
  if (given.length !== expected.length) { return false; }
  return crypto.timingSafeEqual(Buffer.from(given), Buffer.from(expected));
}

function readBody(req, cb) {
  var chunks = [];
  var size = 0;
  var aborted = false;
  req.on('data', function (chunk) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) {
      aborted = true;
      cb(new Error('too large'));
      req.destroy();
      return;
    }
    chunks.push(chunk);
  });
  req.on('end', function () {
    if (!aborted) { cb(null, Buffer.concat(chunks).toString('utf8')); }
  });
}

/* ---------- HTTP server (phone control page + API) ---------- */
function handle(req, res) {
  var url = new URL(req.url, 'http://localhost');

  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type'
    });
    res.end();
    return;
  }

  if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
    fs.readFile(path.join(__dirname, 'phone.html'), function (err, data) {
      if (err) { sendJson(res, 500, { ok: false, error: 'page missing' }); return; }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(data);
    });
    return;
  }

  if (url.pathname.indexOf('/api/') === 0 && !tokenOk(url)) {
    sendJson(res, 403, { ok: false, error: 'bad token' });
    return;
  }

  if (req.method === 'GET' && url.pathname === '/api/status') {
    var s = statusPayload();
    sendJson(res, 200, {
      ok: true,
      uptimeMs: s.uptimeMs,
      messageCount: s.messageCount,
      lastMessage: s.lastMessage,
      node: s.node
    });
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/message') {
    readBody(req, function (err, raw) {
      if (err) { sendJson(res, 413, { ok: false, error: 'too large' }); return; }
      var text = '';
      try { text = String(JSON.parse(raw || '{}').text || '').slice(0, 200); } catch (e) { text = ''; }
      if (!text) { sendJson(res, 400, { ok: false, error: 'empty' }); return; }
      var msg = { text: text, at: Date.now(), from: req.socket.remoteAddress };
      state.messages.push(msg);
      if (state.messages.length > MAX_MESSAGES) { state.messages.shift(); }
      broadcast({ type: 'message', message: msg });
      sendJson(res, 200, { ok: true, received: msg });
    });
    return;
  }

  if (req.method === 'GET' && url.pathname === '/api/events') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-store',
      'Connection': 'keep-alive',
      'Access-Control-Allow-Origin': '*'
    });
    res.write('data: ' + JSON.stringify({ type: 'hello', uptimeMs: Date.now() - state.startedAt }) + '\n\n');
    state.sseClients.push(res);
    req.on('close', function () {
      state.sseClients = state.sseClients.filter(function (r) { return r !== res; });
    });
    return;
  }

  sendJson(res, 404, { ok: false, error: 'not found' });
}

function listen(port, done) {
  if (state.server) { done(null); return; }
  if (port > LAST_PORT) { done(new Error('no free port ' + FIRST_PORT + '-' + LAST_PORT)); return; }
  var server = http.createServer(handle);
  server.once('error', function (err) {
    if (err.code === 'EADDRINUSE') { listen(port + 1, done); } else { done(err); }
  });
  server.listen(port, '0.0.0.0', function () {
    state.server = server;
    state.port = port;
    done(null);
  });
}

/* ---------- Luna methods called by the TV app ---------- */
service.register('start', function (message) {
  try {
    listen(FIRST_PORT, function (err) {
      state.listenError = err ? err.message : null;
      if (err) {
        message.respond({ returnValue: false, errorText: 'listen: ' + err.message });
      } else {
        message.respond(statusPayload());
      }
      requestKeepAlive();
    });
  } catch (e) {
    message.respond({ returnValue: false, errorText: 'start threw: ' + e.message });
  }
});

service.register('status', function (message) {
  message.respond(statusPayload());
});

service.register('events', function (message) {
  if (message.isSubscription) {
    state.lunaSubscribers[message.uniqueToken] = message;
  }
  message.respond({ returnValue: true, subscribed: !!message.isSubscription });
}, function (message) {
  delete state.lunaSubscribers[message.uniqueToken];
});

module.exports = { state: state, handle: handle, listen: listen };
