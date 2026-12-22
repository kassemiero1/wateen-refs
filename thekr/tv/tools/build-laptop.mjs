// Builds one offline HTML file with the TV screen and phone panel side by side.
// Run after tools/build.mjs: node tools/build-laptop.mjs → dist/laptop/Thekr.html
import * as esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const version = JSON.parse(read('package.json')).version;
const script = (js) => js.replace(/<\/script/gi, '<\\/script');
const put = (html, from, to) => {
  if (!html.includes(from)) throw new Error('missing in page: ' + from);
  return html.replace(from, () => to);
};

const fonts = read('dist/app/fonts/fonts.css').replace(/url\(([^)]+)\)/g, (_, f) =>
  'url(data:font/woff2;base64,' + fs.readFileSync(path.join(root, 'dist/app/fonts', f)).toString('base64') + ')');
const install = '<script>parent.thekrInstall(window)</script>';
const link = '<link rel="stylesheet" href="fonts/fonts.css">';

let tv = read('dist/app/index.html');
tv = put(tv, link, install + '<style>/*FONTS*/</style>');
tv = put(tv, '<link rel="stylesheet" href="app.css">', '<style>' + read('dist/app/app.css') + '\n#audioNote{display:none}</style>');
tv = put(tv, '<script src="lib/qrcode.js"></script>', '<script>' + script(read('dist/app/lib/qrcode.js')) + '</script>');
tv = put(tv, '<script src="app.js"></script>', '<script>' + script(read('dist/app/app.js')) + '</script>');

let phone = read('dist/service/public/phone.html');
phone = put(phone, link, install + '<style>/*FONTS*/</style>');
phone = put(phone, '<link rel="stylesheet" href="phone.css">', '<style>' + read('dist/service/public/phone.css') + '</style>');
phone = put(phone, '<script src="phone.js"></script>', '<script>' + script(read('dist/service/public/phone.js')) + '</script>');

const shell = await esbuild.build({ entryPoints: [path.join(root, 'src/laptop/shell.ts')], bundle: true, write: false, format: 'iife', target: ['es2018'], define: { __THEKR_VERSION__: JSON.stringify(version) }, legalComments: 'eof', logLevel: 'warning' });
const plex = fonts.split('\n').filter((l) => l.includes('IBM Plex')).join('\n');
let html = read('src/laptop/shell.html');
html = put(html, '/*FONTS*/', plex);
html = put(html, '/*PAGES*/', JSON.stringify({ fonts, tv, phone }).replace(/</g, '\\u003c'));
html = put(html, '/*SHELL*/', script(shell.outputFiles[0].text));
fs.mkdirSync(path.join(root, 'dist/laptop'), { recursive: true });
const out = path.join(root, 'dist/laptop/Thekr.html');
fs.writeFileSync(out, html);
console.log('built ' + out + ' (' + (html.length / 1e6).toFixed(1) + ' MB)');
