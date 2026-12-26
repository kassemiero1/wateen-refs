/*
 * Storage survival test. Version 1.0.0 writes a marker in every place;
 * 1.0.1 only reads them, so a marker it shows must have survived the update.
 * Written in ES5: runs on any webOS TV.
 */
(function () {
  'use strict';
  var SERVICE = 'luna://com.thekr.storagetest.service/';
  var KEY = 'thekr.storagetest';
  var bridges = []; // keep references: an unreferenced bridge can lose its reply
  var results = {};
  var ROWS = [
    ['localStorage', 'Screen storage', 'What Thekr uses now'],
    ['indexedDB', 'Screen database', 'Browser database'],
    ['appFolder', 'Inside the app folder', 'Thekr\'s second copy'],
    ['developerTemp', 'Developer Mode folder', 'Thekr\'s first copy, /media/developer/temp'],
    ['mediaInternal', 'TV internal storage', 'Recommended by LG, /media/internal']
  ];

  function el(id) { return document.getElementById(id); }

  function show(version) {
    var write = version === '1.0.0';
    el('title').textContent = 'Storage test ' + version + (write ? ': step 1 of 2' : ': step 2 of 2');
    var html = '', pending = false;
    ROWS.forEach(function (r) {
      var v = results[r[0]], cls = '', text = 'Checking…', detail = '';
      if (!v) { pending = true; } else if (v.marker) {
        cls = 'ok';
        text = write ? 'Saved' : 'KEPT after the update';
        detail = 'written by ' + v.marker.version + ', ' + new Date(v.marker.at).toLocaleString('en-GB');
      } else {
        cls = 'bad';
        text = v.error ? (write ? 'Could not save' : 'Not readable') : 'LOST';
        detail = v.error || '';
      }
      html += '<tr><td>' + r[1] + '<small>' + r[2] + '</small></td><td class="' + cls + '">' + text + '<small></small></td></tr>';
      r.detail = detail;
    });
    el('rows').innerHTML = html;
    ROWS.forEach(function (r, i) { el('rows').rows[i].cells[1].lastChild.textContent = r.detail; });
    el('hint').textContent = pending ? 'Please wait…' : 'Finished. Take a photo of this screen.';
  }

  function luna(method, payload, cb) {
    if (typeof PalmServiceBridge === 'undefined') { cb({ returnValue: false, errorText: 'not a webOS TV' }); return; }
    var done = false;
    function finish(r) { if (!done) { done = true; cb(r); } }
    var b = new PalmServiceBridge();
    bridges.push(b);
    b.onservicecallback = function (raw) {
      var r;
      try { r = JSON.parse(raw); } catch (e) { r = { returnValue: false, errorText: 'bad reply' }; }
      finish(r);
    };
    setTimeout(function () { finish({ returnValue: false, errorText: 'service did not answer' }); }, 15000);
    b.call(SERVICE + method, JSON.stringify(payload));
  }

  function testLocalStorage(marker, cb) {
    try {
      if (marker) { localStorage.setItem(KEY, JSON.stringify(marker)); }
      cb({ marker: JSON.parse(localStorage.getItem(KEY) || 'null') });
    } catch (e) { cb({ error: String(e.message || e) }); }
  }

  function testIndexedDB(marker, cb) {
    var done = false;
    function finish(r) { if (!done) { done = true; cb(r); } }
    function fail(e) { finish({ error: String((e && e.message) || e || 'failed') }); }
    setTimeout(function () { fail('no answer'); }, 15000);
    try {
      var open = indexedDB.open(KEY, 1);
      open.onupgradeneeded = function () { open.result.createObjectStore('m'); };
      open.onerror = function () { fail(open.error); };
      open.onsuccess = function () {
        try {
          var tx = open.result.transaction('m', marker ? 'readwrite' : 'readonly');
          var store = tx.objectStore('m');
          if (marker) { store.put(marker, 'marker'); }
          var get = store.get('marker');
          tx.oncomplete = function () { finish({ marker: get.result || null }); };
          tx.onerror = function () { fail(tx.error); };
          tx.onabort = function () { fail(tx.error); };
        } catch (e) { fail(e); }
      };
    } catch (e) { fail(e); }
  }

  var xhr = new XMLHttpRequest();
  xhr.open('GET', 'appinfo.json');
  xhr.onload = function () { run(JSON.parse(xhr.responseText).version); };
  xhr.onerror = function () { el('title').textContent = 'Could not read the app version'; };
  xhr.send();

  function run(version) {
    var marker = version === '1.0.0' ? { version: version, at: Date.now() } : null;
    function put(name) { return function (r) { results[name] = r; show(version); }; }
    show(version);
    testLocalStorage(marker, put('localStorage'));
    testIndexedDB(marker, put('indexedDB'));
    luna(marker ? 'write' : 'read', { marker: marker }, function (r) {
      ['appFolder', 'developerTemp', 'mediaInternal'].forEach(function (n) {
        results[n] = r.returnValue ? r.places[n] : { error: r.errorText || 'service error' };
      });
      show(version);
    });
  }
})();
