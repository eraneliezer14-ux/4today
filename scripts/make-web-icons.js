'use strict';
// Run with Electron: makes the phone icons in web/icons (home-screen tile for iPhone, maskable tile for Android).
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'web', 'icons');

app.whenReady().then(async () => {
  const svg = fs.readFileSync(path.join(ROOT, 'app', 'icon.svg'), 'utf8');
  const win = new BrowserWindow({ show: false });
  await win.loadURL('data:text/html,<html><body></body></html>');
  const out = await win.webContents.executeJavaScript(`
    (async () => {
      const img = new Image();
      img.src = 'data:image/svg+xml;base64,' + btoa(${JSON.stringify(svg)});
      await img.decode();
      // tile: soft light square (the phone rounds the corners), circle in the middle
      const tile = (size, circle) => {
        const c = document.createElement('canvas'); c.width = size; c.height = size;
        const x = c.getContext('2d');
        const g = x.createLinearGradient(0, 0, size, size);
        g.addColorStop(0, '#f4f2ff'); g.addColorStop(1, '#e6f8ec');
        x.fillStyle = g; x.fillRect(0, 0, size, size);
        const glow = x.createRadialGradient(size * 0.5, size * 0.52, 0, size * 0.5, size * 0.52, size * 0.5);
        glow.addColorStop(0, 'rgba(34,197,94,0.22)'); glow.addColorStop(1, 'rgba(34,197,94,0)');
        x.fillStyle = glow; x.fillRect(0, 0, size, size);
        const d = size * circle;
        x.shadowColor = 'rgba(20, 90, 45, 0.30)'; x.shadowBlur = size * 0.05; x.shadowOffsetY = size * 0.025;
        x.drawImage(img, (size - d) / 2, (size - d) / 2, d, d);
        return c.toDataURL('image/png');
      };
      const plain = (size) => {
        const c = document.createElement('canvas'); c.width = size; c.height = size;
        c.getContext('2d').drawImage(img, 0, 0, size, size);
        return c.toDataURL('image/png');
      };
      return {
        'apple-touch-icon.png': tile(180, 0.74),
        'icon-192.png': plain(192),
        'icon-512.png': plain(512),
        'maskable-512.png': tile(512, 0.58),
      };
    })()
  `);
  fs.mkdirSync(OUT, { recursive: true });
  for (const [name, url] of Object.entries(out)) {
    fs.writeFileSync(path.join(OUT, name), Buffer.from(url.split(',')[1], 'base64'));
  }
  console.log('web icons written to', OUT);
  app.quit();
});
