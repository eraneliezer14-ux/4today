'use strict';
const { contextBridge, ipcRenderer } = require('electron');

let initial = { data: null, systemDark: false };
try { initial = JSON.parse(ipcRenderer.sendSync('load-data')); } catch (_) { /* start fresh */ }

contextBridge.exposeInMainWorld('fourToday', {
  initialData: initial.data,
  systemDark: !!initial.systemDark,
  save: (text) => ipcRenderer.send('save-data', text),
  saveSync: (text) => ipcRenderer.sendSync('save-data-sync', text),
  setTheme: (theme) => ipcRenderer.send('set-theme', theme),
  onNav: (cb) => ipcRenderer.on('nav', (_e, dir) => cb(dir)),
});
