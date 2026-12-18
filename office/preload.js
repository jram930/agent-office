'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('office', {
  latest: () => ipcRenderer.invoke('office:latest'),
  onSnapshot: (fn) => ipcRenderer.on('office:snapshot', (_e, snap) => fn(snap)),
  open: (key) => ipcRenderer.invoke('office:open', key),
});
