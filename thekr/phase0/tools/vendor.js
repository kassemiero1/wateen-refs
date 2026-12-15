// Copies third-party browser files into the app so it works with no internet.
'use strict';
var fs = require('fs');
var path = require('path');

var root = path.join(__dirname, '..');
var src = path.join(root, 'node_modules', 'qrcode-generator', 'dist', 'qrcode.js');
if (!fs.existsSync(src)) {
  // Older package layouts keep the file at the package root.
  src = path.join(root, 'node_modules', 'qrcode-generator', 'qrcode.js');
}
var licenseSrc = path.join(root, 'node_modules', 'qrcode-generator', 'LICENSE');
var destDir = path.join(root, 'app', 'lib');
fs.mkdirSync(destDir, { recursive: true });
fs.copyFileSync(src, path.join(destDir, 'qrcode.js'));
if (fs.existsSync(licenseSrc)) {
  fs.copyFileSync(licenseSrc, path.join(destDir, 'qrcode.LICENSE'));
}
console.log('vendored qrcode-generator from ' + path.relative(root, src));
