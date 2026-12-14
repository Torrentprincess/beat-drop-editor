// Beat Drop: the small, safe bridge between the editor page and the app
const { contextBridge, ipcRenderer, webUtils } = require('electron');
contextBridge.exposeInMainWorld('bd', {
  exportStart: o => ipcRenderer.invoke('export-start', o),
  exportFrame: (id, buf) => ipcRenderer.invoke('export-frame', id, buf),
  exportFinish: id => ipcRenderer.invoke('export-finish', id),
  exportCancel: id => ipcRenderer.invoke('export-cancel', id),
  saveBuffer: (name, buf) => ipcRenderer.invoke('save-buffer', name, buf),
  pathFor: file => { try { return webUtils.getPathForFile(file) || ''; } catch (e) { return ''; } },
  videoPrep: p => ipcRenderer.invoke('video-prep', p),
  videoPrepBytes: (name, buf) => ipcRenderer.invoke('video-prep-bytes', name, buf),
  onConvert: cb => ipcRenderer.on('convert-progress', (_e, v) => cb(v)),
  logError: m => ipcRenderer.send('log-error', String(m).slice(0, 2000)),
  stRun: () => ipcRenderer.invoke('st-run'),
  onSt: cb => ipcRenderer.on('st-event', (_e, v) => cb(v)),
  stProgress: v => ipcRenderer.send('st-progress', v),
  stDone: r => ipcRenderer.send('st-done', r),
  stProbe: buf => ipcRenderer.invoke('st-probe', buf),
  stMakeMov: () => ipcRenderer.invoke('st-make-mov'),
  setGet: () => ipcRenderer.invoke('set-get'),
  setPickDir: () => ipcRenderer.invoke('set-pick-dir'),
  setPut: p => ipcRenderer.invoke('set-put', p),
  saveAuto: (name, buf) => ipcRenderer.invoke('save-auto', name, buf),
  showFile: f => ipcRenderer.invoke('show-file', f),
  stFont: () => ipcRenderer.invoke('st-font'),
  stIssue: (title, body) => ipcRenderer.invoke('st-issue', title, body),
  upd: {
    state: () => ipcRenderer.invoke('upd-state'),
    setKey: key => ipcRenderer.invoke('upd-key', key),
    check: () => ipcRenderer.invoke('upd-check'),
    download: () => ipcRenderer.invoke('upd-download'),
    install: () => ipcRenderer.invoke('upd-install'),
    openPage: () => ipcRenderer.invoke('upd-open'),
    log: () => ipcRenderer.invoke('upd-log'),
    copy: t => ipcRenderer.invoke('copy-text', t),
    on: cb => ipcRenderer.on('upd-event', (_e, v) => cb(v))
  }
});
