// Builds the Android TV app: the TV screen from thekr/tv inside a full-screen WebView.
//   node build.mjs "<mosque name>"   → dist/Thekr-<version>.apk
// Needs ANDROID_SDK_ROOT (build-tools 35.0.0, platform 34), JDK 11+, and the signing key:
//   THEKR_KEYSTORE (path) and THEKR_KEYSTORE_PASS. The key is not in this repository. Every
//   update must be signed with the same key, or Android refuses to install it over the old one.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import tls from 'node:tls';
import { fileURLToPath } from 'node:url';
import { buildPages, versionInfo } from './pages.mjs';

const root = path.dirname(fileURLToPath(import.meta.url));
const env = (name) => { if (!process.env[name]) throw new Error('set ' + name); return process.env[name]; };
const sdk = env('ANDROID_SDK_ROOT');
const tool = (name) => path.join(sdk, 'build-tools/35.0.0', name);
const jar = path.join(sdk, 'platforms/android-34/android.jar');
const run = (cmd, args) => execFileSync(cmd, args, { stdio: ['ignore', 'inherit', 'inherit'] });
const { version, code: versionCode } = versionInfo();
const mosque = process.argv[2] || '';

const out = path.join(root, 'dist');
const www = path.join(out, 'assets/www');
fs.rmSync(out, { recursive: true, force: true });
for (const d of ['classes', 'dex', 'gen']) fs.mkdirSync(path.join(out, d), { recursive: true });

await buildPages(www, { version, code: versionCode });
if (mosque) {
  const start = JSON.stringify(JSON.stringify({ version: 1, rev: 1, mosque: { name: mosque, subtitle: '' } })).replace(/</g, '\\u003c');
  const page = path.join(www, 'index.html');
  fs.writeFileSync(page, fs.readFileSync(page, 'utf8').replace('<script src="lib/qrcode.js">',
    () => '<script>try{if(!localStorage.getItem("thekr.config"))localStorage.setItem("thekr.config",' + start + ')}catch(e){}</script>\n<script src="lib/qrcode.js">'));
}

// For Updater.java: today's root certificates, and the certificate that signs updates (the app's own).
fs.writeFileSync(path.join(out, 'assets/roots.pem'), tls.rootCertificates.concat(process.env.THEKR_TEST_ROOT ? fs.readFileSync(process.env.THEKR_TEST_ROOT, 'utf8') : []).join('\n'));
env('THEKR_KEYSTORE_PASS');
run('keytool', ['-exportcert', '-keystore', env('THEKR_KEYSTORE'), '-storepass:env', 'THEKR_KEYSTORE_PASS', '-alias', 'thekr', '-file', path.join(out, 'assets/update-cert.der')]);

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
const apk = path.join(out, 'Thekr-' + version + '.apk');
run(tool('apksigner'), ['sign', '--ks', env('THEKR_KEYSTORE'), '--ks-pass', 'env:THEKR_KEYSTORE_PASS', '--out', apk, aligned]);
console.log('built ' + apk + ' (' + (fs.statSync(apk).size / 1e6).toFixed(1) + ' MB)');
