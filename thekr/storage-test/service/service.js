/* Storage survival test service. ES5/CommonJS for every webOS Node version. */
'use strict';
var fs = require('fs');
var path = require('path');
var Service = require('webos-service');
var service = new Service('com.thekr.storagetest.service');

var ROOT = process.env.STORAGE_TEST_ROOT || '';
var PLACES = {
  appFolder: path.join(__dirname, 'data'),
  developerTemp: ROOT + '/media/developer/temp/thekr-storage-test',
  mediaInternal: ROOT + '/media/internal/thekr-storage-test'
};

function mkdirs(dir) {
  if (fs.existsSync(dir)) { return; }
  mkdirs(path.dirname(dir));
  fs.mkdirSync(dir);
}

function check(dir, marker) {
  var file = path.join(dir, 'marker.json');
  try {
    if (marker) {
      mkdirs(dir);
      fs.writeFileSync(file, JSON.stringify(marker));
    }
    return { marker: JSON.parse(fs.readFileSync(file, 'utf8')) };
  } catch (e) {
    if (!marker && e.code === 'ENOENT') { return { marker: null }; }
    return { error: String(e.message || e) };
  }
}

function checkAll(marker) {
  var out = {};
  Object.keys(PLACES).forEach(function (n) { out[n] = check(PLACES[n], marker); });
  return out;
}

service.register('write', function (message) {
  message.respond({ returnValue: true, places: checkAll(message.payload.marker) });
});
service.register('read', function (message) {
  message.respond({ returnValue: true, places: checkAll(null) });
});
