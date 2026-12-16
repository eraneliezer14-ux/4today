'use strict';
// Builds the phone / browser version of 4today (an installable web app) from the same app files as the desktop version.
// Usage: node scripts/build-web.js [output folder]   (default: web-dist)
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');
const OUT = path.resolve(process.argv[2] || path.join(ROOT, 'web-dist'));
const pkg = require(path.join(ROOT, 'package.json'));

function copy(from, to) {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(from, to);
}

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

// 1) the shared app files
for (const f of ['app.js', 'sounds.js', 'confetti.js', 'styles.css', 'icon.svg', 'fonts/Rubik.ttf', 'fonts/OFL.txt']) {
  copy(path.join(ROOT, 'app', f), path.join(OUT, f));
}
// 2) the phone-only files
for (const f of ['web.js', 'mobile.css']) copy(path.join(ROOT, 'web', f), path.join(OUT, f));
for (const f of fs.readdirSync(path.join(ROOT, 'web', 'icons'))) copy(path.join(ROOT, 'web', 'icons', f), path.join(OUT, f));

// 3) index.html with the phone additions
let html = fs.readFileSync(path.join(ROOT, 'app', 'index.html'), 'utf8');
const swap = (from, to) => {
  if (!html.includes(from)) throw new Error('index.html changed, cannot find: ' + from);
  html = html.replace(from, to);
};
swap('<meta name="viewport" content="width=device-width, initial-scale=1">',
  '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">\n' +
  '  <meta name="theme-color" content="#eef1f8">\n' +
  '  <meta name="apple-mobile-web-app-capable" content="yes">\n' +
  '  <meta name="mobile-web-app-capable" content="yes">\n' +
  '  <meta name="apple-mobile-web-app-title" content="4today">\n' +
  '  <meta name="apple-mobile-web-app-status-bar-style" content="default">\n' +
  '  <meta name="description" content="4today - רשימת משימות צבעונית בעברית">\n' +
  '  <link rel="manifest" href="manifest.webmanifest">\n' +
  '  <link rel="apple-touch-icon" href="apple-touch-icon.png">');
swap('<link rel="stylesheet" href="styles.css">', '<link rel="stylesheet" href="styles.css">\n  <link rel="stylesheet" href="mobile.css">');
swap('<script src="sounds.js"></script>', '<script src="web.js"></script>\n  <script src="sounds.js"></script>');
// a version tag on the files so phones never mix old and new
const files = fs.readdirSync(OUT, { recursive: true }).filter((f) => fs.statSync(path.join(OUT, f)).isFile()).map((f) => f.replace(/\\/g, '/'));
const hash = crypto.createHash('sha256');
for (const f of files.sort()) { hash.update(f); hash.update(fs.readFileSync(path.join(OUT, f))); }
hash.update(html);
const version = `${pkg.version}-${hash.digest('hex').slice(0, 10)}`;
fs.writeFileSync(path.join(OUT, 'index.html'), html);

// 4) web app manifest
const manifest = {
  id: './',
  name: '4today',
  short_name: '4today',
  description: 'רשימת משימות צבעונית בעברית',
  lang: 'he',
  dir: 'rtl',
  start_url: './',
  scope: './',
  display: 'standalone',
  orientation: 'portrait',
  background_color: '#eef1f8',
  theme_color: '#eef1f8',
  icons: [
    { src: 'icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
    { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
    { src: 'maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    { src: 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
  ],
};
fs.writeFileSync(path.join(OUT, 'manifest.webmanifest'), JSON.stringify(manifest, null, 2));

// 5) service worker with the list of files to keep offline
const offline = ['./', 'index.html', 'manifest.webmanifest', ...fs.readdirSync(OUT, { recursive: true })
  .filter((f) => fs.statSync(path.join(OUT, f)).isFile())
  .map((f) => f.replace(/\\/g, '/'))
  .filter((f) => !['index.html', 'manifest.webmanifest', 'fonts/OFL.txt'].includes(f))];
const sw = fs.readFileSync(path.join(ROOT, 'web', 'sw.js'), 'utf8')
  .replace('__VERSION__', version)
  .replace('__FILES__', JSON.stringify([...new Set(offline)]));
fs.writeFileSync(path.join(OUT, 'sw.js'), sw);

console.log('web version', version, '->', OUT);
console.log(fs.readdirSync(OUT, { recursive: true }).join('\n'));
