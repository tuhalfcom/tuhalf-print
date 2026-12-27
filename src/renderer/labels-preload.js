'use strict';
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('lapi', {
  job: () => ipcRenderer.invoke('labels-job'),
  printers: () => ipcRenderer.invoke('labels-printers'),
  print: (o) => ipcRenderer.invoke('labels-print', o),
  htmlPdf: (o) => ipcRenderer.invoke('labels-html-pdf', o),
  sheet: () => ipcRenderer.invoke('labels-sheet'),
  sheetRemove: (id) => ipcRenderer.invoke('labels-sheet-remove', id),
  sheetReprint: (o) => ipcRenderer.invoke('labels-sheet-reprint', o),
  onSheet: (fn) => ipcRenderer.on('a4-sheet', (_e, d) => fn(d)),
  autoDone: (r) => ipcRenderer.invoke('labels-auto-done', r),
});
