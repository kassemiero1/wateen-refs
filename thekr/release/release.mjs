// Checks and publishes an online update of the boxes. For the owner's and the Sheikh's Claude alike.
// Run from anywhere in the repository; see README.md beside this file for the whole routine.
//   node thekr/release/release.mjs status                      what is live, what is waiting
//   node thekr/release/release.mjs sync                        bring in what the other publisher added
//   node thekr/release/release.mjs key                         is this the real signing key?
//   node thekr/release/release.mjs picture OUTDIR ID [ID...]   the texts as the TV shows them
//   node thekr/release/release.mjs prepare X.Y.Z [--with-app-changes]
//   node thekr/release/release.mjs publish X.Y.Z               only after an explicit yes to X.Y.Z
//   node thekr/release/release.mjs check X.Y.Z                 can the boxes download it?
//   node thekr/release/release.mjs restore OLD X.Y.Z           OLD's screens and texts as new version X.Y.Z
// The signing key (thekr.p12 and password.txt) is read from THEKR_KEY_DIR. It is never printed,
// and a commit that contains it is refused: this repository is public.
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const BRANCH = 'claude/project-thread-otq72y'; // the boxes read their updates from this branch
const BASE = process.env.THEKR_UPDATE_BASE || `https://raw.githubusercontent.com/kassemiero1/wateen-refs/${BRANCH}/box-updates/`;
const KEY_DIR = process.env.THEKR_KEY_DIR || '/mnt/project-files/thekr-key';
const REMOTE = process.env.THEKR_REMOTE || 'origin';
// Religious content and its records. A change anywhere else in the app needs --with-app-changes.
const CONTENT = [/^thekr\/content\//, /^thekr\/core\/src\/library-data\.ts$/, /^thekr\/release\//, /^box-updates\//, /\.(md|ipk)$/, /\/test\//];
// What a box shows. The approval record stays: it says who approved which wording.
const SCREENS = ['thekr/core/src', 'thekr/core/test', 'thekr/tv/src', 'thekr/tv/test', 'thekr/tv/tools/build.mjs', 'thekr/tv/package.json', 'thekr/tv/package-lock.json', 'thekr/android/web', 'thekr/android/pages.mjs'];

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '../..');
const at = (...p) => path.join(root, ...p);
const LIBRARY = 'thekr/content/library.json';
let undo = () => {}; // puts a clean tree back when "prepare" or "restore" stops half way
const stop = (why) => { undo(); console.error('STOPPED: ' + why); process.exit(1); };
const run = (cmd, args, options = {}) => execFileSync(cmd, args, { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'], ...options });
const git = (...args) => run('git', args).trim();
const tryGit = (...args) => { try { return git(...args); } catch { return null; } };
const codeOf = (v) => {
  if (!/^\d+\.\d{1,2}\.\d{1,2}$/.test(v || '')) stop('write the version as three numbers, for example 0.6.2');
  const [a, b, c] = v.split('.').map(Number);
  return a * 10000 + b * 100 + c;
};
const readUpdate = (json) => { const u = JSON.parse(json); return { ...JSON.parse(Buffer.from(u.text, 'base64')), raw: Buffer.from(u.text, 'base64'), signature: Buffer.from(u.signature, 'base64') }; };

function fetchLive() {
  git('fetch', REMOTE, `+refs/heads/${BRANCH}:refs/thekr/live`);
  return readUpdate(git('show', 'refs/thekr/live:box-updates/update.json'));
}
const releaseCommit = (ref) => git('log', '-1', '--format=%H', ref, '--', 'box-updates/update.json');

/** The library in a commit; releases before the file was in the repository used its first version. */
function libraryAt(commit) {
  const text = tryGit('show', `${commit}:${LIBRARY}`);
  if (text) return text;
  const first = git('log', '--diff-filter=A', '--format=%H', 'HEAD', '--', LIBRARY).split('\n').pop();
  return git('show', `${first}:${LIBRARY}`);
}

/** The same recipe as fingerprint() in apply_changes.py. */
export function fingerprint(i) {
  const e = i.explanation_source;
  const parts = [i.text_ar, i.title_ar, i.question_ar, i.narrator_ar, i.source.ref_ar, i.grade_ar, i.explanation_ar, e && typeof e === 'object' ? e.ref_ar : e];
  return 'F-' + crypto.createHash('sha256').update(parts.map((p) => String(p || '')).join('\n')).digest('hex').slice(0, 10);
}

function differences(sinceCommit) {
  const files = git('diff', '--name-only', sinceCommit, 'HEAD', '--', 'thekr').split('\n').filter(Boolean);
  const old = new Map(JSON.parse(libraryAt(sinceCommit)).items.map((i) => [i.id, i]));
  const now = JSON.parse(fs.readFileSync(at(LIBRARY), 'utf8')).items;
  const approvals = JSON.parse(fs.readFileSync(at('thekr/content/approvals.json'), 'utf8'));
  const shown = (i) => i.enabled_default !== false;
  const changed = now.filter((i) => JSON.stringify(i) !== JSON.stringify(old.get(i.id)));
  return {
    app: files.filter((f) => !CONTENT.some((c) => c.test(f)) && f !== 'thekr/tv/package.json'),
    texts: changed.map((i) => i.id),
    hidden: changed.filter((i) => !shown(i)).map((i) => i.id),
    removed: [...old.keys()].filter((id) => !now.some((i) => i.id === id)),
    unapproved: changed.filter((i) => shown(i) && (approvals[i.id] || {}).fingerprint !== fingerprint(i)).map((i) => i.id),
  };
}

function signingKey() {
  const store = path.join(KEY_DIR, 'thekr.p12');
  const passFile = path.join(KEY_DIR, 'password.txt');
  if (!fs.existsSync(store) || !fs.existsSync(passFile)) stop(`the key files thekr.p12 and password.txt are not in ${KEY_DIR}`);
  if (path.resolve(KEY_DIR).startsWith(path.resolve(root) + path.sep)) stop('the key must be kept outside the repository, which is public');
  return { store, pass: fs.readFileSync(passFile, 'utf8').trim() };
}

/** The boxes accept only the key that signed what is live now. */
function checkKey(live) {
  const { store, pass } = signingKey();
  let pem;
  try { pem = run('openssl', ['pkcs12', '-in', store, '-nocerts', '-nodes', '-passin', 'env:P'], { env: { ...process.env, P: pass } }); } catch { stop('the password does not open the key file'); }
  if (!crypto.verify('sha256', live.raw, crypto.createPublicKey(pem), live.signature)) stop('this is not the key the boxes trust');
  return { store, pass };
}

/** Looks in every commit that would be pushed, also at files deleted again: they stay readable on GitHub. */
function refuseSecrets(from, pass) {
  for (const line of git('rev-list', '--objects', `${from}..HEAD`).split('\n')) {
    const [id, ...rest] = line.split(' ');
    const f = rest.join(' ');
    if (!f || git('cat-file', '-t', id) !== 'blob') continue;
    const fix = 'Nothing was pushed. Take it out of every commit first, not only the last one';
    if (/\.(p12|pfx|jks|keystore|pem|key)$|password/i.test(f)) stop(`${f} looks like a key or password file. ${fix}`);
    const body = run('git', ['cat-file', 'blob', id], { encoding: 'buffer' });
    if ((pass && body.includes(pass)) || /-----BEGIN [A-Z ]*PRIVATE KEY/.test(body.toString('latin1'))) stop(`${f} contains the key or its password. ${fix}`);
  }
}

function clean() {
  if (git('status', '--porcelain')) stop('there are uncommitted files. Commit or remove them first:\n' + git('status', '--short'));
}
const cleanTree = () => { git('restore', '--staged', '--worktree', '.'); git('clean', '-fdq', 'box-updates'); };
function onLatest() {
  if (tryGit('merge-base', '--is-ancestor', 'refs/thekr/live', 'HEAD') === null) stop(`the other publisher has added work to ${BRANCH}. Run "sync", then "prepare" again`);
}

function status() {
  const live = fetchLive();
  console.log(`Live on the boxes: ${live.page.version}, released ${git('log', '-1', '--format=%cI', releaseCommit('refs/thekr/live'))}`);
  console.log(tryGit('merge-base', '--is-ancestor', 'refs/thekr/live', 'HEAD') === null ? 'This copy is OLD: the branch has work that is missing here. Run "sync" first.' : 'This copy has everything on the branch.');
  if (!fs.existsSync(at(LIBRARY))) return console.log(LIBRARY + ' is missing here. Start from ' + BRANCH + '.');
  const d = differences(releaseCommit('refs/thekr/live'));
  console.log(`Not released yet: ${d.texts.length} changed texts (${d.hidden.length} hidden, ${d.unapproved.length} without approval), ${d.removed.length} removed, ${d.app.length} app files.`);
  if (d.unapproved.length) console.log('Without approval: ' + d.unapproved.join(', '));
  if (d.app.length) console.log('App files, for the owner to decide:\n  ' + d.app.join('\n  '));
  const [a, b, c] = live.page.version.split('.').map(Number);
  console.log(`Next free version: ${c < 99 ? `${a}.${b}.${c + 1}` : `${a}.${b + 1}.0`}`);
}

/** Merges the branch. Files made by "prepare" come from there; "prepare" makes them again. */
function sync() {
  clean();
  fetchLive();
  if (tryGit('merge', '--no-edit', 'refs/thekr/live') === null) {
    git('rm', '-rfq', '--ignore-unmatch', 'box-updates');
    git('checkout', 'refs/thekr/live', '--', 'box-updates', 'thekr/tv/package.json', 'thekr/core/src/library-data.ts');
    const left = git('diff', '--name-only', '--diff-filter=U').split('\n').filter(Boolean);
    if (left.length) stop('both of you changed the same place. Resolve these by hand, keeping both decisions, and ask about any text where they differ:\n  ' + left.join('\n  '));
    git('commit', '--no-edit');
  }
  console.log('This copy now has everything on the branch.');
}

function install(again = false) {
  for (const part of ['core', 'tv']) if (again || !fs.existsSync(at('thekr', part, 'node_modules'))) run('npm', ['ci', '--no-audit', '--no-fund'], { cwd: at('thekr', part) });
}
function importLibrary() {
  const core = at('thekr/core');
  run('npm', ['run', 'build'], { cwd: core });
  const said = run(process.execPath, ['tools/import-library.mjs', at(LIBRARY)], { cwd: core, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  if (!/rejected 0$/.test(said)) stop(`the app refuses some texts (${said}). A text needs "verified": true, set only after comparing it with its source. To see which: node thekr/core/tools/import-library.mjs ${at(LIBRARY)}`);
  return said;
}

function prepare(version, { appChanges = false, restoring = '' } = {}) {
  const code = codeOf(version);
  const live = fetchLive();
  if (code <= live.page.code) stop(`${version} is not higher than ${live.page.version}, which is live. Boxes ignore it`);
  if (live.app && code <= live.app.code) stop(`${version} is not higher than the app on offer, ${live.app.version}`);
  if (!restoring) clean();
  onLatest();
  const { store, pass } = checkKey(live);
  const d = differences(releaseCommit('refs/thekr/live'));
  if (d.app.length && !appChanges && !restoring) stop(`besides texts, this would release changes to the app itself:\n  ${d.app.join('\n  ')}\nAsk the owner. If they agree to release them, add --with-app-changes`);
  if (d.unapproved.length && !restoring) stop('these texts were changed and have no approval of their current wording: ' + d.unapproved.join(', '));
  if (d.removed.length) console.log('Warning: removed from the library, better hidden: ' + d.removed.join(', '));

  undo = cleanTree;
  install(Boolean(restoring));
  console.log('Texts: ' + importLibrary());
  const file = at('thekr/tv/package.json');
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/"version": "[^"]*"/, `"version": "${version}"`));
  for (const part of ['core', 'tv']) {
    try { run('npm', ['test'], { cwd: at('thekr', part) }); } catch (e) { stop(`a test failed in ${part}. Nothing is released.\n` + String(e.stdout || e.message).slice(-3000)); }
    console.log('Tests passed: ' + part);
  }
  try { run(process.execPath, ['publish.mjs'], { cwd: at('thekr/android'), env: { ...process.env, THEKR_KEYSTORE: store, THEKR_KEYSTORE_PASS: pass } }); } catch (e) { stop('the update could not be built: ' + String(e.stderr || e.message).split(pass).join('***').slice(-1500)); }
  git('add', 'thekr', 'box-updates');
  git('commit', '-m', restoring ? `Box update ${version}: back to ${restoring}` : `Box update ${version}`);
  undo = () => {};
  refuseSecrets('refs/thekr/live', pass);
  console.log(`READY, NOT RELEASED: ${version} (live is ${live.page.version}). ${d.texts.length} texts changed: ${d.texts.join(', ') || 'none'}.`);
  console.log(`Show the pictures and ask for an explicit yes to ${version}. Then: node thekr/release/release.mjs publish ${version}`);
}

function publish(version) {
  codeOf(version);
  clean();
  const live = fetchLive();
  onLatest();
  const { pass } = checkKey(live);
  const mine = readUpdate(fs.readFileSync(at('box-updates/update.json'), 'utf8'));
  if (mine.page.version !== version) stop(`the update prepared here is ${mine.page.version}, not ${version}`);
  if (mine.page.code <= live.page.code) stop(`${version} is not higher than ${live.page.version}, which is live. Prepare a higher one`);
  if (releaseCommit('HEAD') !== git('rev-parse', 'HEAD')) stop('something was committed after "prepare". Run "prepare" again so that it is tested and included');
  const { store } = signingKey();
  const pem = run('openssl', ['pkcs12', '-in', store, '-nocerts', '-nodes', '-passin', 'env:P'], { env: { ...process.env, P: pass } });
  if (!crypto.verify('sha256', mine.raw, crypto.createPublicKey(pem), mine.signature)) stop('the prepared update has a wrong signature');
  if (crypto.createHash('sha256').update(fs.readFileSync(at('box-updates', path.basename(mine.page.url)))).digest('hex') !== mine.page.sha256) stop('the prepared file is damaged');
  refuseSecrets('refs/thekr/live', pass);
  // A plain push: if the other publisher was faster, GitHub refuses it and nothing is lost.
  try { git('push', REMOTE, `HEAD:refs/heads/${BRANCH}`); } catch (e) { stop('GitHub refused the push, nothing was released:\n' + String(e.stderr).slice(-800)); }
  console.log(`RELEASED: ${version}. Boxes can download it within about 5 minutes. Next: node thekr/release/release.mjs check ${version}`);
}

async function check(version) {
  const get = async (url) => { const r = await fetch(url, { cache: 'no-store' }); if (!r.ok) stop(`${url} answers ${r.status}`); return Buffer.from(await r.arrayBuffer()); };
  const live = readUpdate(String(await get(BASE + 'update.json')));
  if (live.page.version !== version) stop(`the boxes still see ${live.page.version}. GitHub can take 5 minutes; try again then`);
  if (crypto.createHash('sha256').update(await get(live.page.url)).digest('hex') !== live.page.sha256) stop('the file the boxes download does not match');
  console.log(`The boxes can download ${version}. The TV shows its version on the last line of «المزيد» in the phone panel.`);
}

function restore(old, version) {
  codeOf(old); codeOf(version);
  clean();
  const live = fetchLive();
  onLatest();
  if (codeOf(old) >= live.page.code) stop(`${live.page.version} is live now; name the older version to go back to`);
  const commit = git('log', '--format=%H', 'refs/thekr/live', '--', 'box-updates/update.json').split('\n')
    .find((c) => readUpdate(git('show', `${c}:box-updates/update.json`)).page.version === old);
  if (!commit) stop(`${old} was never released to the boxes`);
  const since = differences(releaseCommit('refs/thekr/live'));
  if (since.app.length) console.log('Note: app changes that were not released yet are set aside too (they stay in the history). Tell the owner:\n  ' + since.app.join('\n  '));
  undo = cleanTree;
  for (const p of SCREENS) if (tryGit('cat-file', '-e', `${commit}:${p}`) !== null) git('restore', `--source=${commit}`, '--staged', '--worktree', '--', p);
  fs.writeFileSync(at(LIBRARY), libraryAt(commit) + '\n');
  prepare(version, { restoring: old });
}

/** Each text alone on the real screen, wide and upright. */
async function picture(out, ids) {
  if (!out || !ids.length) stop('give a folder and at least one text id');
  install();
  importLibrary();
  run('npm', ['run', 'build'], { cwd: at('thekr/core') });
  run('npm', ['run', 'build'], { cwd: at('thekr/tv') });
  const { LIBRARY_DATA } = await import(pathToFileURL(at('thekr/core/build/src/library-data.js')).href);
  const { chromium } = createRequire(import.meta.url)('playwright');
  fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  for (const id of ids) {
    const item = LIBRARY_DATA.find((i) => i.id === id);
    if (!item) stop('no such text: ' + id);
    for (const [name, layout, orientation] of [['wide', 'a', 'landscape'], ['upright', 'v1', 'portrait-right']]) {
      const page = await (await browser.newContext({ viewport: { width: 1920, height: 1080 } })).newPage();
      await page.clock.setFixedTime(Date.UTC(2026, 11, 16, 9, 30));
      await page.addInitScript(({ item, layout, orientation }) => {
        const off = ['quran', 'tafsir', 'hadith', 'nawawi40', 'tawhid', 'athar', 'fatawa', 'adhkar', 'month', 'sunnah', 'night', 'prayer', 'adab', 'days', 'origins', 'mistakes', 'masjid', 'virtues', 'names', 'prophets', 'shamail', 'sahaba', 'qa', 'series', 'kids'];
        const text = { ...item, id: 'preview', category: 'reminder', status: 'active', months: [], hijriMonths: [], occasions: [], series: undefined, seriesOnly: undefined };
        localStorage.setItem('thekr.config', JSON.stringify({
          version: 1, rev: 1, mosque: { name: 'معاينة', subtitle: '', notice: '', khutbahTitle: '', khatib: '' }, content: [text],
          contentPrefs: { auto: false, categoriesOff: off, morningMinutesAfterSunrise: 120, suhoorMinutes: 60, rotation: 'continuous', perPeriod: 6, tafsir: 'mukhtasar', hadithExplanations: true },
          display: { theme: 'auto', dayTheme: 'jidar', nightTheme: 'sajjad', numerals: 'arabic', layout: { day: layout, night: layout }, orientation, rotateSeconds: 60, weather: { enabled: false } },
        }));
      }, { item, layout, orientation });
      await page.goto(pathToFileURL(at('thekr/tv/dist/app/index.html')).href + '?svc=' + encodeURIComponent('http://127.0.0.1:1'));
      const words = item.text.replace(/\s+/g, ' ').trim().slice(0, 15);
      let seen = false;
      for (let i = 0; i < 40 && !seen; i++) {
        await page.waitForTimeout(150);
        seen = (await page.evaluate(() => document.body.innerText.replace(/\s+/g, ' '))).includes(words);
        if (!seen) await page.evaluate((k) => window.__thekr && window.__thekr.setNowOffset(k * 20000), i + 1);
      }
      if (!seen) stop(`${id} did not appear on the ${name} screen`);
      await page.keyboard.press('Shift'); // the hint about sound goes away
      await page.waitForTimeout(1200);
      const file = path.join(out, `${id}-${name}.png`);
      const shot = await page.screenshot();
      if (name === 'wide') fs.writeFileSync(file, shot);
      else { // turned the way people see the upright screen
        const turned = await (await browser.newContext({ viewport: { width: 1080, height: 1920 } })).newPage();
        await turned.setContent(`<body style="margin:0"><img style="position:absolute;transform-origin:0 0;transform:translateY(1920px) rotate(-90deg)" src="data:image/png;base64,${shot.toString('base64')}">`);
        await turned.screenshot({ path: file });
        await turned.close();
      }
      console.log(file);
      await page.close();
    }
  }
  await browser.close();
}

const [command, ...args] = process.argv.slice(2);
const flags = args.filter((a) => a.startsWith('--'));
const [a, b] = args.filter((x) => !x.startsWith('--'));
if (command === 'status') status();
else if (command === 'sync') sync();
else if (command === 'key') { checkKey(fetchLive()); console.log('This is the key the boxes trust.'); }
else if (command === 'picture') await picture(a, args.slice(1));
else if (command === 'prepare') prepare(a, { appChanges: flags.includes('--with-app-changes') });
else if (command === 'publish') publish(a);
else if (command === 'check') { codeOf(a); await check(a); }
else if (command === 'restore') restore(a, b);
else { console.log(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\nimport ')[0]); process.exitCode = 1; }
