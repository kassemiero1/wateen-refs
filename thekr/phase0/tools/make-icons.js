// Renders the placeholder app icons (80x80 and 130x130 PNG) with the pre-installed
// Playwright browser. Placeholder only: the real Thekr icon comes with the design phase.
'use strict';
var path = require('path');
var { chromium } = require('playwright');

function svg(size) {
  return '<svg xmlns="http://www.w3.org/2000/svg" width="' + size + '" height="' + size + '" viewBox="0 0 100 100">' +
    '<rect width="100" height="100" rx="18" fill="#0f1714"/>' +
    '<circle cx="50" cy="50" r="38" fill="none" stroke="#d9b45a" stroke-width="3"/>' +
    '<text x="50" y="63" text-anchor="middle" font-family="Tahoma, sans-serif" font-size="38" font-weight="700" fill="#d9b45a">ذكر</text>' +
    '</svg>';
}

(async function () {
  var browser = await chromium.launch();
  var page = await browser.newPage({ deviceScaleFactor: 1 });
  var sizes = [['icon.png', 80], ['largeIcon.png', 130]];
  for (var i = 0; i < sizes.length; i++) {
    var name = sizes[i][0], size = sizes[i][1];
    await page.setViewportSize({ width: size, height: size });
    await page.setContent('<html><body style="margin:0;background:transparent">' + svg(size) + '</body></html>');
    await page.screenshot({ path: path.join(__dirname, '..', 'app', name), omitBackground: true });
    console.log('wrote app/' + name);
  }
  await browser.close();
})();
