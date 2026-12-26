// Builds the Android TV app: the TV screen from thekr/tv inside a full-screen WebView.
//   node build.mjs "<mosque name>"   → dist/Thekr-<version>.apk
// Needs ANDROID_SDK_ROOT (build-tools 35.0.0, platform 34), JDK 11+, and the signing key:
//   THEKR_KEYSTORE (path) and THEKR_KEYSTORE_PASS. The key is not in this repository. Every
//   update must be signed with the same key, or Android refuses to install it over the old one.
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const tv = path.join(root, '../tv');
const esbuild = createRequire(path.join(tv, 'package.json'))('esbuild');
const env = (name) => { if (!process.env[name]) throw new Error('set ' + name); return process.env[name]; };
const sdk = env('ANDROID_SDK_ROOT');
const tool = (name) => path.join(sdk, 'build-tools/35.0.0', name);
const jar = path.join(sdk, 'platforms/android-34/android.jar');
const run = (cmd, args) => execFileSync(cmd, args, { stdio: ['ignore', 'inherit', 'inherit'] });
const version = JSON.parse(fs.readFileSync(path.join(tv, 'package.json'), 'utf8')).version;
const [major, minor, patch] = version.split('.').map(Number);
const versionCode = major * 10000 + minor * 100 + patch;
const mosque = process.argv[2] || '';

const out = path.join(root, 'dist');
const www = path.join(out, 'assets/www');
fs.rmSync(out, { recursive: true, force: true });
for (const d of ['classes', 'dex', 'gen']) fs.mkdirSync(path.join(out, d), { recursive: true });

// The web app, with changes for older engines than LG's (boxes may have Chromium 52).
run(process.execPath, [path.join(tv, 'tools/build.mjs')]);
fs.cpSync(path.join(tv, 'dist/app'), www, { recursive: true });
for (const f of ['appinfo.json', 'icon.png', 'largeIcon.png']) fs.rmSync(path.join(www, f));
const define = { __THEKR_VERSION__: JSON.stringify(version), __THEKR_PLATFORM__: '"android"', __THEKR_BUILT__: String(Date.now()) };
const bundle = (from, to, options) => esbuild.build({ entryPoints: [from], outfile: to, bundle: true, format: 'iife', define, legalComments: 'eof', logLevel: 'warning', ...options });
const old = { target: ['es2015'], inject: [path.join(root, 'web/polyfills.js')] };
await bundle(path.join(tv, 'src/app/main.ts'), path.join(www, 'app.js'), old);
// The phone panel's service, with Node's modules replaced by web/node/*.ts.
const nodeModules = {
  name: 'node-modules',
  setup(b) { b.onResolve({ filter: /^(http|fs|os|path|crypto|url)$/ }, (a) => ({ path: path.join(root, 'web/node', a.path + '.ts') })); },
};
await bundle(path.join(root, 'web/service.ts'), path.join(www, 'service.js'), {
  ...old, inject: [...old.inject, path.join(root, 'web/node/buffer.ts')], plugins: [nodeModules], define: { ...define, 'process.version': 'ThekrDevice' },
});
const phone = path.join(www, 'phone');
fs.cpSync(path.join(tv, 'dist/service/public'), phone, { recursive: true });
await bundle(path.join(tv, 'src/phone/phone.ts'), path.join(phone, 'phone.js'), { target: ['es2018', 'safari12'] });
{
  const page = path.join(www, 'index.html');
  fs.writeFileSync(page, fs.readFileSync(page, 'utf8').replace('<script src="app.js">', '<script src="service.js"></script>\n<script src="app.js">'));
}
// Before Chromium 66 `gap` is unknown: grids want `grid-gap`, and flexgap.ts reads `--gap`.
const cssFile = path.join(www, 'app.css');
fs.writeFileSync(cssFile, '* { --gap: initial; }\n' + fs.readFileSync(cssFile, 'utf8')
  .replace(/([;{]\s*)(row-|column-)?gap: ([^;}]+)/g, (_, before, side = '', v) => `${before}grid-${side}gap: ${v}; --${side}gap: ${v}; ${side}gap: ${v}`)
  .replace('--gap: initial;', '--gap: initial; --row-gap: initial; --column-gap: initial;'));
if (mosque) {
  const start = JSON.stringify(JSON.stringify({ version: 1, rev: 1, mosque: { name: mosque, subtitle: '' } })).replace(/</g, '\\u003c');
  const page = path.join(www, 'index.html');
  fs.writeFileSync(page, fs.readFileSync(page, 'utf8').replace('<script src="lib/qrcode.js">',
    () => '<script>try{if(!localStorage.getItem("thekr.config"))localStorage.setItem("thekr.config",' + start + ')}catch(e){}</script>\n<script src="lib/qrcode.js">'));
}

// Java + resources → signed APK.
const raw = path.join(out, 'raw.apk');
run(tool('aapt2'), ['compile', '--dir', path.join(root, 'res'), '-o', path.join(out, 'res.zip')]);
run(tool('aapt2'), ['link', '-I', jar, '--manifest', path.join(root, 'AndroidManifest.xml'), '--min-sdk-version', '21', '--target-sdk-version', '34',
  '--version-code', String(versionCode), '--version-name', version, '--java', path.join(out, 'gen'), '-A', path.join(out, 'assets'), '-o', raw, path.join(out, 'res.zip')]);
const files = (dir, ext) => fs.readdirSync(dir, { recursive: true }).filter((f) => f.endsWith(ext)).map((f) => path.join(dir, f));
run('javac', ['--release', '8', '-Xlint:-options', '-encoding', 'UTF-8', '-classpath', jar, '-d', path.join(out, 'classes'), ...files(path.join(root, 'java'), '.java'), ...files(path.join(out, 'gen'), '.java')]);
run(tool('d8'), ['--release', '--min-api', '21', '--lib', jar, '--output', path.join(out, 'dex'), ...files(path.join(out, 'classes'), '.class')]);
run('jar', ['uf', raw, '-C', path.join(out, 'dex'), 'classes.dex']);
const aligned = path.join(out, 'aligned.apk');
run(tool('zipalign'), ['-f', '4', raw, aligned]);
env('THEKR_KEYSTORE_PASS');
const apk = path.join(out, 'Thekr-' + version + '.apk');
run(tool('apksigner'), ['sign', '--ks', env('THEKR_KEYSTORE'), '--ks-pass', 'env:THEKR_KEYSTORE_PASS', '--out', apk, aligned]);
console.log('built ' + apk + ' (' + (fs.statSync(apk).size / 1e6).toFixed(1) + ' MB)');
