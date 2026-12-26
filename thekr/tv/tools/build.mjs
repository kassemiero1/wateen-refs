// Builds dist/app (TV web app) and dist/service (webOS JS service + phone panel).
import * as esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const VERSION = pkg.version;
const dist = path.join(root, 'dist');
const appDir = path.join(dist, 'app');
const svcDir = path.join(dist, 'service');
const pubDir = path.join(svcDir, 'public');
fs.rmSync(dist, { recursive: true, force: true });
for (const d of [appDir, svcDir, pubDir]) fs.mkdirSync(d, { recursive: true });

// thekr/android/build.mjs builds the same sources with platform "android".
const define = { __THEKR_VERSION__: JSON.stringify(VERSION), __THEKR_PLATFORM__: '"lg"', __THEKR_BUILT__: '0' };

// TV app: webOS 25 is Chromium 120; es2017 keeps older LG models possible later.
await esbuild.build({ entryPoints: [path.join(root, 'src/app/main.ts')], bundle: true, format: 'iife', target: ['es2017'], outfile: path.join(appDir, 'app.js'), define, legalComments: 'eof', logLevel: 'warning' });
// Phone panel: Safari 12+ / Chrome on Android.
await esbuild.build({ entryPoints: [path.join(root, 'src/phone/phone.ts')], bundle: true, format: 'iife', target: ['es2018', 'safari12'], outfile: path.join(pubDir, 'phone.js'), define, legalComments: 'eof', logLevel: 'warning' });
// Service: CommonJS for the TV's Node; 'webos-service' is provided by the TV.
await esbuild.build({ entryPoints: [path.join(root, 'src/service/main.ts')], bundle: true, platform: 'node', format: 'cjs', target: ['node8'], outfile: path.join(svcDir, 'service.js'), external: ['webos-service'], define, legalComments: 'eof', logLevel: 'warning' });
await esbuild.build({ entryPoints: [path.join(root, 'src/service/preview.ts')], bundle: true, platform: 'node', format: 'cjs', target: ['node8'], outfile: path.join(svcDir, 'preview.js'), define, logLevel: 'warning' });

const copy = (from, to) => { fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(from, to); };
copy(path.join(root, 'src/app/index.html'), path.join(appDir, 'index.html'));
copy(path.join(root, 'src/app/app.css'), path.join(appDir, 'app.css'));
copy(path.join(root, 'src/phone/phone.html'), path.join(pubDir, 'phone.html'));
// The phone's small pictures of the TV use the TV's own theme colours.
const themes = fs.readFileSync(path.join(root, 'src/app/app.css'), 'utf8').match(/^\.theme-.*$/gm).join('\n');
fs.writeFileSync(path.join(pubDir, 'phone.css'), fs.readFileSync(path.join(root, 'src/phone/phone.css'), 'utf8') + '\n' + themes + '\n');

// QR library (MIT) for the TV overlay.
const qr = path.join(root, 'node_modules/qrcode-generator/dist/qrcode.js');
copy(fs.existsSync(qr) ? qr : path.join(root, 'node_modules/qrcode-generator/qrcode.js'), path.join(appDir, 'lib/qrcode.js'));
{
  const html = path.join(appDir, 'index.html');
  fs.writeFileSync(html, fs.readFileSync(html, 'utf8').replace('<script src="app.js"></script>', '<script src="lib/qrcode.js"></script>\n<script src="app.js"></script>'));
}

// Fonts (SIL OFL), bundled so the screen never needs the internet.
const fonts = [
  ['IBM Plex Sans Arabic', '@fontsource/ibm-plex-sans-arabic', 'ibm-plex-sans-arabic', [300, 400, 500, 600], ['arabic', 'latin']],
  ['Amiri', '@fontsource/amiri', 'amiri', [400, 700], ['arabic', 'latin']],
  ['Noto Naskh Arabic', '@fontsource/noto-naskh-arabic', 'noto-naskh-arabic', [400, 700], ['arabic']],
  ['Scheherazade New', '@fontsource/scheherazade-new', 'scheherazade-new', [400, 700], ['arabic', 'latin']],
];
let css = '';
for (const [family, pkgName, stem, weights, subsets] of fonts) {
  const src = path.join(root, 'node_modules', pkgName, 'files');
  for (const w of weights) for (const s of subsets) {
    const f = `${stem}-${s}-${w}-normal.woff2`;
    if (!fs.existsSync(path.join(src, f))) continue;
    for (const out of [appDir, pubDir]) copy(path.join(src, f), path.join(out, 'fonts', f));
    const range = s === 'arabic' ? 'U+0600-06FF, U+0750-077F, U+0870-088E, U+0890-0891, U+0897-08E1, U+08E3-08FF, U+200C-200E, U+2010-2011, U+204F, U+2E41, U+FB50-FDFF, U+FE70-FE74, U+FE76-FEFC'
      : 'U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD';
    css += `@font-face{font-family:'${family}';font-style:normal;font-weight:${w};font-display:block;src:url(${f}) format('woff2');unicode-range:${range}}\n`;
  }
  const lic = path.join(root, 'node_modules', pkgName, 'LICENSE');
  if (fs.existsSync(lic)) for (const out of [appDir, pubDir]) copy(lic, path.join(out, 'fonts', stem + '.LICENSE'));
}
for (const out of [appDir, pubDir]) fs.writeFileSync(path.join(out, 'fonts', 'fonts.css'), css);

// webOS metadata.
copy(path.join(root, 'webos/icon.png'), path.join(appDir, 'icon.png'));
copy(path.join(root, 'webos/largeIcon.png'), path.join(appDir, 'largeIcon.png'));
fs.writeFileSync(path.join(appDir, 'appinfo.json'), JSON.stringify({
  id: 'com.thekr.app', version: VERSION, vendor: 'Thekr', type: 'web', main: 'index.html', title: 'ذكر Thekr',
  icon: 'icon.png', largeIcon: 'largeIcon.png', resolution: '1920x1080', disableBackHistoryAPI: true, requiredACG: [],
}, null, 2));
fs.writeFileSync(path.join(svcDir, 'package.json'), JSON.stringify({ name: 'com.thekr.app.service', version: VERSION, main: 'service.js' }, null, 2));
fs.writeFileSync(path.join(svcDir, 'services.json'), JSON.stringify({
  id: 'com.thekr.app.service', description: 'Thekr local control service',
  services: [{ name: 'com.thekr.app.service', description: 'Phone control panel on the mosque network' }],
}, null, 2));
console.log('built Thekr TV ' + VERSION + ' → dist/');
