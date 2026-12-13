// Beat Drop: the small, safe bridge between the editor page and the app
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('bd', {
  exportStart: o => ipcRenderer.invoke('export-start', o),
  exportFrame: (id, buf) => ipcRenderer.invoke('export-frame', id, buf),
  exportFinish: id => ipcRenderer.invoke('export-finish', id),
  exportCancel: id => ipcRenderer.invoke('export-cancel', id),
  saveBuffer: (name, buf) => ipcRenderer.invoke('save-buffer', name, buf)
});
