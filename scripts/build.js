'use strict';
// Builds dist/4today.exe (single portable file).
// It swaps in our own launcher script (build/portable.nsi) so the app is unpacked only on the first start.
const builder = require('electron-builder');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const pkg = require(path.join(ROOT, 'package.json'));

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    const p = path.join(dir, d.name);
    return d.isDirectory() ? walk(p) : [p];
  });
}

// A build id that changes whenever the app's files change, so a new version never reuses an old unpacked copy.
const hash = crypto.createHash('sha256');
for (const f of ['main.js', 'preload.js', 'package.json', 'build/icon.png', ...walk(path.join(ROOT, 'app')).map((p) => path.relative(ROOT, p))].sort()) {
  hash.update(f.replace(/\\/g, '/'));
  hash.update(fs.readFileSync(path.join(ROOT, f)));
}
const buildId = `${pkg.version}-${hash.digest('hex').slice(0, 10)}`;

const template = path.join(path.dirname(require.resolve('app-builder-lib/package.json')), 'templates', 'nsis', 'portable.nsi');
if (!fs.existsSync(template + '.orig')) fs.copyFileSync(template, template + '.orig');
fs.copyFileSync(path.join(ROOT, 'build', 'portable.nsi'), template);

const config = {
  ...pkg.build,
  portable: { ...pkg.build.portable, unpackDirName: buildId, splashImage: 'build/splash.bmp' },
};

console.log('build id:', buildId);
builder.build({
  targets: builder.Platform.WINDOWS.createTarget('portable', builder.Arch.x64),
  config,
}).then((files) => {
  console.log('built:', files.join(', '));
}).catch((err) => {
  console.error(err);
  process.exit(1);
});
