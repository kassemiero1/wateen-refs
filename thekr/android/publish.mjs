// Makes the files for an online update of the boxes, in box-updates/ at the top of the repository
// (or in THEKR_UPDATE_DIR). Committing and pushing that folder to the branch in BASE publishes it.
//   node publish.mjs [--app]
// Raise the version in ../tv/package.json first: boxes only take higher versions. Commit
// all files together: update.json names the others.
//   --app  also offers a new APK (build it first with build.mjs, without a mosque name). Needed
//          when java/, res/ or AndroidManifest.xml changed; somebody must then press Install on the
//          box, so prefer page updates.
// NEEDS_APP below is the oldest app version whose Java code these pages can use.
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildPages, versionInfo } from './pages.mjs';

const NEEDS_APP = 500; // 0.5.0
const ANNOUNCED_APP = path.join(path.dirname(fileURLToPath(import.meta.url)), 'announced-app.json');
const BASE = process.env.THEKR_UPDATE_BASE || 'https://raw.githubusercontent.com/kassemiero1/wateen-refs/claude/project-thread-otq72y/box-updates/';

const root = path.dirname(fileURLToPath(import.meta.url));
const out = path.resolve(process.env.THEKR_UPDATE_DIR || path.join(root, '../../box-updates'));
const www = path.join(out, 'www');
const { version, code } = versionInfo();
const sha256 = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');

// Old files go, except an app still on offer.
const offered = !process.argv.includes('--app') && fs.existsSync(ANNOUNCED_APP) ? path.basename(JSON.parse(fs.readFileSync(ANNOUNCED_APP, 'utf8')).url) : '';
fs.mkdirSync(out, { recursive: true });
for (const f of fs.readdirSync(out)) if (f !== offered) fs.rmSync(path.join(out, f), { recursive: true });
fs.mkdirSync(www, { recursive: true });
await buildPages(www, { version, code });
const zip = `page-${version}.zip`;
execFileSync('jar', ['cMf', path.join(out, zip), '-C', www, '.'], { stdio: 'inherit' });
fs.rmSync(www, { recursive: true });

const update = { page: { version, code, needsApp: NEEDS_APP, url: BASE + zip, sha256: sha256(path.join(out, zip)) } };
if (process.argv.includes('--app')) {
  const apk = `Thekr-${version}.apk`;
  fs.copyFileSync(path.join(root, 'dist', apk), path.join(out, apk));
  fs.writeFileSync(ANNOUNCED_APP, JSON.stringify({ version, code, url: BASE + apk, sha256: sha256(path.join(out, apk)) }, null, 2) + '\n');
}
// A new app stays on offer in later page updates.
if (fs.existsSync(ANNOUNCED_APP)) update.app = JSON.parse(fs.readFileSync(ANNOUNCED_APP, 'utf8'));

const { THEKR_KEYSTORE: store, THEKR_KEYSTORE_PASS: pass } = process.env;
if (!store || !pass) throw new Error('set THEKR_KEYSTORE and THEKR_KEYSTORE_PASS (see build.mjs)');
const key = execFileSync('openssl', ['pkcs12', '-in', store, '-nocerts', '-nodes', '-passin', 'env:THEKR_KEYSTORE_PASS'], { encoding: 'utf8' });
const text = Buffer.from(JSON.stringify(update));
fs.writeFileSync(path.join(out, 'update.json'), JSON.stringify({ text: text.toString('base64'), signature: crypto.sign('sha256', text, key).toString('base64') }));
console.log('update ' + version + ' in ' + out + ': ' + fs.readdirSync(out).join(', '));
