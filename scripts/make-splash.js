'use strict';
// Run with Electron: draws scripts/splash.html and saves it as build/splash.bmp (24-bit) for the first-start splash.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const W = 480;
const H = 300;

function toBmp(rgba) {
  const rowSize = Math.ceil((W * 3) / 4) * 4;
  const size = 54 + rowSize * H;
  const buf = Buffer.alloc(size);
  buf.write('BM', 0);
  buf.writeUInt32LE(size, 2);
  buf.writeUInt32LE(54, 10);
  buf.writeUInt32LE(40, 14);
  buf.writeInt32LE(W, 18);
  buf.writeInt32LE(H, 22);
  buf.writeUInt16LE(1, 26);
  buf.writeUInt16LE(24, 28);
  buf.writeUInt32LE(rowSize * H, 34);
  for (let y = 0; y < H; y++) {
    const row = 54 + (H - 1 - y) * rowSize;
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      buf[row + x * 3] = rgba[i + 2];
      buf[row + x * 3 + 1] = rgba[i + 1];
      buf[row + x * 3 + 2] = rgba[i];
    }
  }
  return buf;
}

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, width: 600, height: 400 });
  await win.loadFile(path.join(__dirname, 'splash.html'));
  const data = await win.webContents.executeJavaScript('window.drawSplash()');
  const out = path.join(__dirname, '..', 'build', 'splash.bmp');
  fs.writeFileSync(out, toBmp(data));
  console.log('splash written:', out);
  app.quit();
});
