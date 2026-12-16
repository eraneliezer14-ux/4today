'use strict';
// Run with Electron: renders scripts/banner.html to a 2400x800 PNG. Usage: electron scripts/make-banner.js <out.png>
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

app.whenReady().then(async () => {
  const out = process.argv[process.argv.length - 1];
  const win = new BrowserWindow({
    show: false, width: 2400, height: 800, useContentSize: true, frame: false, enableLargerThanScreen: true,
    webPreferences: { offscreen: true },
  });
  win.setContentSize(2400, 800);
  await win.loadFile(path.join(__dirname, 'banner.html'));
  await win.webContents.executeJavaScript('document.fonts.ready.then(() => document.fonts.load("800 150px Rubik")).then(() => new Promise(r => setTimeout(r, 400)))');
  const img = await win.webContents.capturePage({ x: 0, y: 0, width: 2400, height: 800 });
  fs.writeFileSync(out, img.toPNG());
  console.log('banner written:', out, img.getSize());
  app.quit();
});
