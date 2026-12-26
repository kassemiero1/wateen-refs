// The TV and phone pages for the Android app: inside the APK (build.mjs) and as an online update (publish.mjs).
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const tv = path.join(root, '../tv');
const esbuild = createRequire(path.join(tv, 'package.json'))('esbuild');

/** One version for the app and its pages; the code is the number Android compares. */
export function versionInfo() {
  const version = JSON.parse(fs.readFileSync(path.join(tv, 'package.json'), 'utf8')).version;
  const [major, minor, patch] = version.split('.').map(Number);
  return { version, code: major * 10000 + minor * 100 + patch };
}

export async function buildPages(www, { version, code }) {
  // The web app, with changes for older engines than LG's (boxes may have Chromium 52).
  execFileSync(process.execPath, [path.join(tv, 'tools/build.mjs')], { stdio: 'inherit' });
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
  fs.writeFileSync(path.join(www, 'build.json'), JSON.stringify({ version, code }));
}
