/*
 * Thekr — Phase 0 test app for LG webOS.
 * Shows a checklist of what works on this TV. Every check reports its real
 * result; nothing is faked. In a normal desktop browser (no webOS bridge) the
 * page runs in "preview mode" against a locally started copy of the service.
 */
(function () {
  'use strict';

  var SERVICE_URI = 'luna://com.thekr.app.service/';
  var PREVIEW_PORT = 8730;
  var PREVIEW_TOKEN = new URLSearchParams(location.search).get('devtoken') || 'dev';

  var checks = {};
  var order = [
    ['app', 'التطبيق يعمل بملء الشاشة'],
    ['storage', 'حفظ البيانات بعد إعادة التشغيل'],
    ['bridge', 'الاتصال بخدمات النظام (Luna)'],
    ['service', 'تشغيل الخدمة الخلفية'],
    ['lan', 'عنوان الشبكة المحلية'],
    ['subscribe', 'استقبال الأحداث من الخدمة'],
    ['localhttp', 'وصول التطبيق إلى الخدمة عبر HTTP'],
    ['phone', 'استلام رسالة من الجوال']
  ];
  var serviceInfo = null;
  var startedAt = Date.now();
  var isWebOS = typeof window.PalmServiceBridge !== 'undefined';
  var liveBridges = []; // keep references so subscriptions are not garbage-collected

  /* ---------- checklist UI ---------- */
  function renderChecks() {
    var ul = document.getElementById('checks');
    ul.innerHTML = '';
    order.forEach(function (item) {
      var c = checks[item[0]] || { state: 'wait', detail: '' };
      var li = document.createElement('li');
      li.className = c.state;
      var icon = document.createElement('span');
      icon.className = 'icon';
      icon.textContent = c.state === 'ok' ? '✓' : c.state === 'bad' ? '✕' : '…';
      var label = document.createElement('span');
      label.textContent = item[1];
      var detail = document.createElement('span');
      detail.className = 'detail';
      detail.textContent = c.detail || '';
      li.appendChild(icon); li.appendChild(label); li.appendChild(detail);
      ul.appendChild(li);
    });
  }
  function setCheck(key, state, detail) {
    checks[key] = { state: state, detail: detail || '' };
    renderChecks();
  }

  /* ---------- clock ---------- */
  function pad(n) { return n < 10 ? '0' + n : '' + n; }
  function tick() {
    var d = new Date();
    document.getElementById('time').textContent = pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
    var dateText;
    try {
      dateText = new Intl.DateTimeFormat('ar-SA-u-ca-islamic-umalqura', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(d);
    } catch (e) {
      dateText = d.toDateString();
    }
    document.getElementById('date').textContent = dateText;
    var up = Math.floor((Date.now() - startedAt) / 1000);
    document.getElementById('uptime').textContent = 'Running ' + Math.floor(up / 3600) + 'h ' + Math.floor(up / 60) % 60 + 'm ' + (up % 60) + 's';
  }

  /* ---------- Luna bridge (webOS) ---------- */
  function luna(method, params, onResponse) {
    var bridge = new window.PalmServiceBridge();
    bridge.onservicecallback = function (raw) {
      var msg;
      try { msg = JSON.parse(raw); } catch (e) { msg = { returnValue: false, errorText: 'bad JSON' }; }
      onResponse(msg);
    };
    // Keep every bridge referenced: an unreferenced PalmServiceBridge can be
    // garbage-collected before its reply arrives, and the reply is then lost.
    liveBridges.push(bridge);
    bridge.call(SERVICE_URI + method, JSON.stringify(params || {}));
    return bridge;
  }

  /* ---------- shared steps ---------- */
  function showMessage(m) {
    var el = document.getElementById('lastMessage');
    el.textContent = m.text;
    el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash');
    setCheck('phone', 'ok', new Date(m.at).toLocaleTimeString());
  }

  function showConnectInfo(url) {
    document.getElementById('url').textContent = url;
    if (typeof window.qrcode === 'function') {
      var qr = window.qrcode(0, 'M');
      qr.addData(url);
      qr.make();
      document.getElementById('qr').innerHTML = qr.createSvgTag({ cellSize: 8, margin: 2, scalable: true });
    } else {
      document.getElementById('qr').innerHTML = '<span class="qr-wait">QR library missing</span>';
    }
  }

  function testLocalHttp(port, token) {
    var url = 'http://127.0.0.1:' + port + '/api/status?t=' + encodeURIComponent(token);
    fetch(url).then(function (r) { return r.json(); }).then(function (b) {
      setCheck('localhttp', b.ok ? 'ok' : 'bad', b.ok ? ('node ' + b.node) : (b.error || 'error'));
    }).catch(function (e) {
      setCheck('localhttp', 'bad', String(e && e.message || e));
    });
  }

  function listenSse(port, token, markSubscribe) {
    if (!window.EventSource) { return; }
    var es = new EventSource('http://127.0.0.1:' + port + '/api/events?t=' + encodeURIComponent(token));
    es.onopen = function () { if (markSubscribe) { setCheck('subscribe', 'ok', 'SSE (preview)'); } };
    es.onmessage = function (e) {
      var ev = JSON.parse(e.data);
      if (ev.type === 'message') { showMessage(ev.message); }
    };
  }

  /* ---------- webOS path ---------- */
  function runOnWebOS() {
    setCheck('bridge', 'ok', 'PalmServiceBridge');
    document.getElementById('mode').textContent = '';
    setCheck('service', 'wait', 'starting…');
    var startAnswered = false;
    setTimeout(function () {
      if (!startAnswered) { setCheck('service', 'bad', 'no reply after 15 s'); }
    }, 15000);
    luna('start', {}, function (res) {
      startAnswered = true;
      if (!res.returnValue) {
        setCheck('service', 'bad', (res.errorCode !== undefined ? res.errorCode + ' ' : '') + (res.errorText || 'start failed'));
        return;
      }
      serviceInfo = res;
      setCheck('service', 'ok', 'port ' + res.port + ' · ' + res.node);
      if (res.url) {
        setCheck('lan', 'ok', res.addresses.map(function (a) { return a.name + ' ' + a.address; }).join(', '));
        showConnectInfo(res.url);
      } else {
        setCheck('lan', 'bad', 'no LAN address');
      }
      testLocalHttp(res.port, res.token);
      // Subscription keeps the service alive and delivers phone messages.
      luna('events', { subscribe: true }, function (ev) {
        if (ev.returnValue === false) { setCheck('subscribe', 'bad', ev.errorText || 'error'); return; }
        if (ev.subscribed) { setCheck('subscribe', 'ok', 'Luna subscription'); }
        if (ev.event && ev.event.type === 'message') { showMessage(ev.event.message); }
      });
    });
  }

  /* ---------- desktop preview path ---------- */
  function runPreview() {
    setCheck('bridge', 'bad', 'not webOS (preview)');
    document.getElementById('mode').textContent = 'وضع المعاينة على الحاسب — ليست نتيجة التلفاز';
    fetch('http://127.0.0.1:' + PREVIEW_PORT + '/api/status?t=' + encodeURIComponent(PREVIEW_TOKEN))
      .then(function (r) { return r.json(); })
      .then(function (b) {
        if (!b.ok) { throw new Error(b.error); }
        setCheck('service', 'ok', 'local preview service');
        setCheck('lan', 'ok', '127.0.0.1 (preview)');
        setCheck('localhttp', 'ok', 'node ' + b.node);
        showConnectInfo('http://127.0.0.1:' + PREVIEW_PORT + '/?t=' + PREVIEW_TOKEN);
        listenSse(PREVIEW_PORT, PREVIEW_TOKEN, true);
      })
      .catch(function (e) { setCheck('service', 'bad', 'preview service not running'); });
  }

  /* ---------- boot ---------- */
  function boot() {
    renderChecks();
    setCheck('app', 'ok', window.innerWidth + '×' + window.innerHeight);
    try {
      var n = parseInt(localStorage.getItem('thekr.launches') || '0', 10) + 1;
      localStorage.setItem('thekr.launches', String(n));
      setCheck('storage', 'ok', 'launch #' + n);
    } catch (e) {
      setCheck('storage', 'bad', String(e.message || e));
    }
    var ua = navigator.userAgent;
    var m = ua.match(/(Web0S|webOS)[^;)]*/i);
    document.getElementById('platform').textContent = m ? m[0] : ua.slice(0, 80);
    tick();
    setInterval(tick, 1000);
    if (isWebOS) { runOnWebOS(); } else { runPreview(); }
  }

  document.addEventListener('DOMContentLoaded', boot);
})();
