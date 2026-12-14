// Beat Drop: Electron main process
const { app, BrowserWindow, ipcMain, dialog, shell, Menu, safeStorage, net } = require('electron');
const { autoUpdater } = require('electron-updater');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { spawn } = require('child_process');

// ffmpeg ships inside the app (ffmpeg-static); when packaged it lives outside the asar archive.
let ffmpegPath = require('ffmpeg-static');
if (ffmpegPath) ffmpegPath = ffmpegPath.replace('app.asar', 'app.asar.unpacked');

function createWindow() {
  const win = new BrowserWindow({
    width: 1440, height: 920, minWidth: 900, minHeight: 620,
    backgroundColor: '#1c1220', title: 'Beat Drop', autoHideMenuBar: true,
    icon: path.join(__dirname, 'build', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  win.loadFile(path.join(__dirname, 'app', 'index.html'));
  // open external links in the normal browser, never inside the app
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', e => e.preventDefault());
}

// if the graphics card is blocked, still allow software WebGL so transitions keep working
app.commandLine.appendSwitch('enable-unsafe-swiftshader');
Menu.setApplicationMenu(null);
app.whenReady().then(createWindow);
app.on('window-all-closed', () => app.quit());

// ---------- export: raw frames from the editor -> ffmpeg -> H.264/AAC MP4 ----------
const jobs = new Map();
let nextJob = 1;

ipcMain.handle('export-start', async (_e, o) => {
  if (!ffmpegPath || !fs.existsSync(ffmpegPath)) throw new Error('ffmpeg is missing from this install');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'beatdrop-'));
  const out = path.join(dir, 'out.mp4');
  const args = ['-y', '-hide_banner', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${o.width}x${o.height}`, '-r', String(o.fps), '-i', 'pipe:0'];
  if (o.wav) { const wp = path.join(dir, 'audio.wav'); fs.writeFileSync(wp, Buffer.from(o.wav)); args.push('-i', wp); }
  args.push('-map', '0:v'); if (o.wav) args.push('-map', '1:a');
  // Instagram's recommended format: H.264 High, yuv420p, constant 30 fps, AAC 48 kHz stereo, moov atom first.
  args.push('-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p', '-profile:v', 'high', '-level:v', '4.1',
    '-r', String(o.fps), '-g', String(o.fps * 2), '-color_range', 'tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709');
  if (o.wav) args.push('-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2');
  // no extra metadata: no encoder tags, no creation time, nothing but the picture and sound
  args.push('-bsf:v', 'filter_units=remove_types=6', '-metadata:s:v:0', 'encoder=', '-metadata:s:a:0', 'encoder=');
  args.push('-t', String(o.duration), '-movflags', '+faststart', '-map_metadata', '-1', '-fflags', '+bitexact', '-flags:v', '+bitexact', '-flags:a', '+bitexact', out);
  const p = spawn(ffmpegPath, args, { windowsHide: true });
  let err = '';
  p.stderr.on('data', d => { err += d; if (err.length > 20000) err = err.slice(-20000); });
  p.stdin.on('error', () => {});
  const done = new Promise(res => p.on('close', code => res({ code, err })));
  const id = nextJob++;
  jobs.set(id, { p, out, dir, done });
  return id;
});

ipcMain.handle('export-frame', async (_e, id, buf) => {
  const j = jobs.get(id); if (!j) return false;
  const ok = j.p.stdin.write(Buffer.from(buf.buffer, buf.byteOffset, buf.byteLength));
  if (!ok) await new Promise(r => j.p.stdin.once('drain', r));
  return true;
});

ipcMain.handle('export-finish', async (_e, id) => {
  const j = jobs.get(id); if (!j) throw new Error('Unknown export');
  j.p.stdin.end();
  const r = await j.done; jobs.delete(id);
  if (r.code !== 0) { fs.rmSync(j.dir, { recursive: true, force: true }); throw new Error('ffmpeg failed: ' + r.err.slice(-400)); }
  const data = fs.readFileSync(j.out);
  // blank the 32-byte "compressor name" field in the video description so the file doesn't even name the encoder
  for (let i = data.indexOf('Lavc'); i > 0; i = data.indexOf('Lavc', i + 1)) {
    const len = data[i - 1];
    if (len > 0 && len < 32 && i + len <= data.length) data.fill(0, i - 1, i + len);
  }
  fs.rmSync(j.dir, { recursive: true, force: true });
  return data;
});

ipcMain.handle('export-cancel', (_e, id) => {
  const j = jobs.get(id); if (!j) return;
  jobs.delete(id); try { j.p.kill(); } catch (e) {}
  setTimeout(() => fs.rmSync(j.dir, { recursive: true, force: true }), 800);
});

// ---------- video import: turn phone .mov / HEVC / HDR / huge videos into a clean, edit-friendly MP4 ----------
function ffInfo(file) {
  return new Promise(res => { const p = spawn(ffmpegPath, ['-hide_banner', '-i', file], { windowsHide: true }); let e = ''; p.stderr.on('data', d => e += d); p.on('close', () => res(e)); p.on('error', () => res('')); });
}
function needsConvert(info, file) {
  const v = (info.match(/Stream #[^\n]*Video: ([^\n]*)/) || [])[1] || '';
  if (!v) return { convert: false };
  const codec = (v.match(/^(\w+)/) || [])[1] || '';
  const hdr = /smpte2084|arib-std-b67|bt2020/.test(v);
  const pix = (v.match(/(yuvj?4\d\dp\w*|p010\w*|rgb\w+|gbr\w+)/) || [])[1] || '';
  const wh = v.match(/, (\d{2,5})x(\d{2,5})/), big = wh ? Math.max(+wh[1], +wh[2]) > 1920 : false;
  const fps = +((v.match(/([\d.]+) fps/) || [])[1] || 30);
  const rotated = /rotation of|rotate\s*:/i.test(info);
  const ext = path.extname(file).toLowerCase();
  const dur = (() => { const m = info.match(/Duration: (\d+):(\d+):([\d.]+)/); return m ? +m[1] * 3600 + +m[2] * 60 + +m[3] : 0; })();
  const reasons = [];
  if (codec !== 'h264') reasons.push(codec || 'unknown codec');
  if (hdr) reasons.push('HDR');
  if (pix && !/^yuvj?420p$/.test(pix)) reasons.push(pix);
  if (big) reasons.push('bigger than 1080p');
  if (fps > 61) reasons.push(Math.round(fps) + ' fps');
  if (rotated) reasons.push('rotated');
  if (['.mov', '.mkv', '.avi', '.m4v', '.hevc', '.3gp'].includes(ext)) reasons.push(ext);
  return { convert: reasons.length > 0, hdr, dur, reasons };
}
async function convertVideo(e, file) {
  const info = await ffInfo(file), n = needsConvert(info, file);
  if (!n.convert) return { converted: false };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'beatdrop-vid-')), out = path.join(dir, 'clip.mp4');
  // HDR (iPhone Dolby Vision / HLG / PQ) gets tone-mapped to normal colours instead of coming out washed out
  const tone = n.hdr ? 'zscale=t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,tonemap=tonemap=hable:desat=0,zscale=t=bt709:m=bt709:r=tv,' : '';
  const vf = tone + "scale=w='min(1920,iw)':h='min(1920,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2,format=yuv420p";
  const args = ['-y', '-hide_banner', '-i', file, '-map', '0:v:0', '-map', '0:a:0?', '-vf', vf, '-fpsmax', '60',
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '17', '-g', '15', '-pix_fmt', 'yuv420p',
    '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709', '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', '-map_metadata', '-1', out];
  const ok = await new Promise(res => {
    const p = spawn(ffmpegPath, args, { windowsHide: true }); let err = '';
    p.stderr.on('data', d => { err += d; if (err.length > 20000) err = err.slice(-20000);
      const m = String(d).match(/time=(\d+):(\d+):([\d.]+)/); if (m && n.dur) { const t = +m[1] * 3600 + +m[2] * 60 + +m[3]; e.sender.send('convert-progress', { file: path.basename(file), percent: Math.min(99, Math.round(t / n.dur * 100)) }); } });
    p.on('close', code => res(code === 0 ? true : err.slice(-300))); p.on('error', er => res(String(er)));
  });
  if (ok !== true) { fs.rmSync(dir, { recursive: true, force: true }); throw new Error('Could not convert this video: ' + ok); }
  const data = fs.readFileSync(out); fs.rmSync(dir, { recursive: true, force: true });
  return { converted: true, data, reasons: n.reasons };
}
ipcMain.handle('video-prep', (e, file) => convertVideo(e, file));
ipcMain.handle('video-prep-bytes', async (e, name, buf) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'beatdrop-in-')), f = path.join(dir, path.basename(name || 'clip.mov'));
  fs.writeFileSync(f, Buffer.from(buf.buffer, buf.byteOffset, buf.byteLength));
  try { return await convertVideo(e, f); } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// ---------- saving files with the normal Windows save dialog ----------
ipcMain.handle('save-buffer', async (e, name, buf) => {
  const ext = (path.extname(name).slice(1) || 'bin').toLowerCase();
  const folder = app.getPath(ext === 'jpg' || ext === 'png' ? 'pictures' : 'videos');
  const r = await dialog.showSaveDialog(BrowserWindow.fromWebContents(e.sender), {
    defaultPath: path.join(folder, name), filters: [{ name: ext.toUpperCase(), extensions: [ext] }]
  });
  if (r.canceled || !r.filePath) return null;
  fs.writeFileSync(r.filePath, Buffer.from(buf.buffer, buf.byteOffset, buf.byteLength));
  shell.showItemInFolder(r.filePath);
  return r.filePath;
});

// ---------- updates from the GitHub repo's releases ----------
// The repo is private, so the app needs a read-only GitHub key. It's stored encrypted with Windows' own protection.
const OWNER = 'Torrentprincess', NAME = 'beat-drop-editor';
const tokenFile = () => path.join(app.getPath('userData'), 'github-key.bin');
function getToken() {
  try { const b = fs.readFileSync(tokenFile()); return safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(b) : b.toString('utf8'); }
  catch (e) { return null; }
}
autoUpdater.autoDownload = false;
autoUpdater.autoInstallOnAppQuit = true;
// keep a small log of every update attempt, so a failure can be read and fixed
const logFile = () => path.join(app.getPath('userData'), 'updater.log');
function ulog(level, ...a) {
  try {
    const line = new Date().toISOString() + ' ' + level + ' ' + a.map(x => x instanceof Error ? (x.stack || x.message) : typeof x === 'string' ? x : JSON.stringify(x)).join(' ') + '\n';
    fs.appendFileSync(logFile(), line);
    const st = fs.statSync(logFile()); if (st.size > 200000) { const t = fs.readFileSync(logFile(), 'utf8'); fs.writeFileSync(logFile(), t.slice(-100000)); }
  } catch (e) {}
}
autoUpdater.logger = { info: (...a) => ulog('INFO', ...a), warn: (...a) => ulog('WARN', ...a), error: (...a) => ulog('ERROR', ...a), debug: () => {} };
let releaseUrl = 'https://github.com/Torrentprincess/beat-drop-editor/releases/latest';
const toAll = (ch, v) => BrowserWindow.getAllWindows().forEach(w => w.webContents.send(ch, v));
autoUpdater.on('download-progress', p => toAll('upd-event', { type: 'progress', percent: p.percent }));
autoUpdater.on('update-downloaded', i => toAll('upd-event', { type: 'downloaded', version: i.version }));
autoUpdater.on('error', e => { ulog('ERROR', e); toAll('upd-event', { type: 'error', message: friendly(e) }); });
function friendly(e) {
  const code = e && (e.statusCode || (String(e.message || '').match(/^HttpError: (\d{3})/) || [])[1]);
  const m = String(e && (e.message || e));
  if (code == 401) return "GitHub didn't accept the key. Paste a new one.";
  if (code == 404 || /No published versions/i.test(m)) return 'No update has been published yet.';
  if (/ENOTFOUND|ETIMEDOUT|ECONNREFUSED|ERR_INTERNET|net::/i.test(m)) return "Can't reach GitHub. Check your internet.";
  return m.split('\n')[0].slice(0, 200);
}
// Ask GitHub directly so the app can say exactly what's going on.
async function gh(route, token) {
  const headers = { Accept: 'application/vnd.github+json', 'User-Agent': 'BeatDrop', 'X-GitHub-Api-Version': '2022-11-28' };
  if (token) headers.Authorization = 'Bearer ' + token;
  const r = await net.fetch('https://api.github.com/repos/' + OWNER + '/' + NAME + route, { headers });
  let body = null; try { body = await r.json(); } catch (e) {}
  return { status: r.status, body };
}
const newer = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); } return false; };
let feedReady = false;
ipcMain.handle('upd-state', () => ({ version: app.getVersion(), packaged: app.isPackaged, hasKey: !!getToken() }));
ipcMain.handle('upd-key', (_e, key) => {
  key = String(key || '').trim();
  if (!key) { try { fs.unlinkSync(tokenFile()); } catch (e) {} return true; }
  fs.writeFileSync(tokenFile(), safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(key) : Buffer.from(key, 'utf8'));
  return true;
});
ipcMain.handle('upd-check', async () => {
  const current = app.getVersion();
  try {
    let token = getToken();
    let repo = await gh('', token);
    if (repo.status === 401 && token) {
      // the saved key is dead (deleted or expired); if the repo is public we don't need it at all
      const open = await gh('', null);
      if (open.status === 200) { ulog('INFO', 'saved key rejected; repo is public, removing the key'); try { fs.unlinkSync(tokenFile()); } catch (e) {} token = null; repo = open; }
      else return { error: "GitHub didn't accept the saved key. Paste a new one, or clear it.", badKey: true };
    }
    if (repo.status === 404) return token ? { error: "That key can't see the beat-drop-editor repo. Give it access to that repo with Contents: Read-only.", badKey: true } : { needKey: true };
    if (repo.status !== 200) return { error: 'GitHub answered ' + repo.status + '. Try again in a bit.' };
    const isPrivate = !!(repo.body && repo.body.private);
    const rel = await gh('/releases/latest', isPrivate ? token : token);
    if (rel.status === 404) return { none: true, current };
    if (rel.status !== 200) return { error: 'GitHub answered ' + rel.status + ' when looking for releases.' };
    const latest = String(rel.body.tag_name || '').replace(/^v/, '');
    if (rel.body.html_url) releaseUrl = rel.body.html_url;
    ulog('INFO', 'check: current ' + current + ', latest ' + latest);
    const hasInstaller = (rel.body.assets || []).some(a => a.name === 'latest.yml');
    if (!newer(latest, current)) return { available: false, version: latest, current };
    if (!hasInstaller) return { error: 'Version ' + latest + ' is published but its installer is still being built. Try again in a few minutes.' };
    if (!app.isPackaged) return { error: 'Version ' + latest + ' is out. Updates install from the installed app, not when running from source.' };
    autoUpdater.setFeedURL({ provider: 'github', owner: OWNER, repo: NAME, private: isPrivate, token: isPrivate ? token : undefined });
    await autoUpdater.checkForUpdates(); feedReady = true;
    return { available: true, version: latest, current };
  } catch (e) { ulog('ERROR', 'check failed', e); return { error: friendly(e) }; }
});
ipcMain.handle('upd-download', async () => { try { ulog('INFO', 'download start'); await autoUpdater.downloadUpdate(); return true; } catch (e) { ulog('ERROR', 'download failed', e); return { error: friendly(e) }; } });
ipcMain.handle('upd-install', () => {
  ulog('INFO', 'install: quitting to run the installer');
  // silent install into the same folder, then reopen Beat Drop
  setImmediate(() => { try { autoUpdater.quitAndInstall(true, true); } catch (e) { ulog('ERROR', 'install failed', e); toAll('upd-event', { type: 'error', message: friendly(e) }); } });
  return true;
});
ipcMain.handle('upd-open', () => shell.openExternal(releaseUrl));
ipcMain.handle('upd-log', () => { try { return fs.readFileSync(logFile(), 'utf8').slice(-4000); } catch (e) { return 'No update log yet.'; } });
ipcMain.handle('copy-text', (_e, t) => { require('electron').clipboard.writeText(String(t)); return true; });
