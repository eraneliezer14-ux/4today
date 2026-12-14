'use strict';
const { app, BrowserWindow, ipcMain, nativeTheme, screen, Menu, shell } = require('electron');
const path = require('path');
const fs = require('fs');

// Tests point this at a temporary folder so real data is never touched.
if (process.env.FOURTODAY_DATA_DIR) {
  app.setPath('userData', process.env.FOURTODAY_DATA_DIR);
}

const THEMES = {
  light: { bg: '#eef1f8', symbol: '#3b4256' },
  dark: { bg: '#10131f', symbol: '#d7dcef' },
};
const TITLEBAR_HEIGHT = 44;

let win = null;

function dataDir() {
  const dir = app.getPath('userData');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}
const dataFile = () => path.join(dataDir(), 'data.json');
const windowFile = () => path.join(dataDir(), 'window.json');

function readJSON(file) {
  for (const candidate of [file, file + '.tmp', file + '.bak']) {
    try {
      const text = fs.readFileSync(candidate, 'utf8').replace(/^﻿/, '');
      return JSON.parse(text);
    } catch (_) { /* try the next copy */ }
  }
  // A file that exists but cannot be read is kept aside, never silently overwritten.
  if (fs.existsSync(file)) {
    try {
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      fs.copyFileSync(file, file.replace(/\.json$/, '') + '.unreadable-' + stamp + '.json');
    } catch (_) { /* ignore */ }
  }
  return null;
}

function writeJSON(file, value) {
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  JSON.parse(text); // never write something that cannot be read back
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, text, 'utf8');
  try {
    if (fs.existsSync(file)) fs.copyFileSync(file, file + '.bak');
    fs.renameSync(tmp, file);
  } catch (_) {
    fs.writeFileSync(file, text, 'utf8');
    try { fs.unlinkSync(tmp); } catch (__) { /* ignore */ }
  }
}

function themeOf(data) {
  const saved = data && data.settings && data.settings.theme;
  if (saved === 'light' || saved === 'dark') return saved;
  return nativeTheme.shouldUseDarkColors ? 'dark' : 'light';
}

function restoreBounds() {
  const saved = readJSON(windowFile());
  const defaults = { width: 1120, height: 780 };
  if (!saved || !saved.bounds) return { bounds: defaults, maximized: false };
  const b = saved.bounds;
  const visible = screen.getAllDisplays().some((d) => {
    const a = d.workArea;
    return b.x < a.x + a.width - 60 && b.x + b.width > a.x + 60 &&
           b.y < a.y + a.height - 40 && b.y + 20 > a.y;
  });
  const bounds = { width: Math.max(420, b.width | 0), height: Math.max(560, b.height | 0) };
  if (visible) { bounds.x = b.x | 0; bounds.y = b.y | 0; }
  return { bounds, maximized: !!saved.maximized };
}

function saveBounds() {
  if (!win || win.isDestroyed()) return;
  try {
    writeJSON(windowFile(), {
      bounds: win.getNormalBounds(),
      maximized: win.isMaximized(),
    });
  } catch (_) { /* not critical */ }
}

function createWindow() {
  const data = readJSON(dataFile());
  const theme = themeOf(data);
  const { bounds, maximized } = restoreBounds();

  win = new BrowserWindow({
    ...bounds,
    minWidth: 420,
    minHeight: 560,
    show: false,
    title: '4today',
    backgroundColor: THEMES[theme].bg,
    icon: path.join(__dirname, 'build', 'icon.png'),
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: THEMES[theme].bg, symbolColor: THEMES[theme].symbol, height: TITLEBAR_HEIGHT },
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      autoplayPolicy: 'no-user-gesture-required',
    },
  });

  if (maximized) win.maximize();
  win.once('ready-to-show', () => win.show());

  // Mouse back / forward buttons (Windows app commands).
  win.on('app-command', (_e, cmd) => {
    if (cmd === 'browser-backward') win.webContents.send('nav', 'back');
    if (cmd === 'browser-forward') win.webContents.send('nav', 'forward');
  });

  let boundsTimer = null;
  const queueBounds = () => { clearTimeout(boundsTimer); boundsTimer = setTimeout(saveBounds, 400); };
  win.on('resize', queueBounds);
  win.on('move', queueBounds);
  win.on('maximize', queueBounds);
  win.on('unmaximize', queueBounds);
  win.on('close', saveBounds);
  win.on('closed', () => { win = null; });

  // The app never leaves its own page.
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });

  win.loadFile(path.join(__dirname, 'app', 'index.html'));
}

ipcMain.on('load-data', (e) => {
  const data = readJSON(dataFile());
  e.returnValue = JSON.stringify({ data, systemDark: nativeTheme.shouldUseDarkColors });
});

ipcMain.on('save-data', (_e, text) => {
  try { writeJSON(dataFile(), text); } catch (err) { console.error('save failed', err); }
});

ipcMain.on('save-data-sync', (e, text) => {
  try { writeJSON(dataFile(), text); e.returnValue = true; } catch (err) { e.returnValue = false; }
});

ipcMain.on('set-theme', (_e, theme) => {
  if (!win || !THEMES[theme]) return;
  try {
    win.setTitleBarOverlay({ color: THEMES[theme].bg, symbolColor: THEMES[theme].symbol, height: TITLEBAR_HEIGHT });
    win.setBackgroundColor(THEMES[theme].bg);
  } catch (_) { /* older systems */ }
});

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  });
  Menu.setApplicationMenu(null);
  app.whenReady().then(createWindow);
  app.on('window-all-closed', () => app.quit());
}
