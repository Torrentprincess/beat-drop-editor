// Beat Drop: Electron main process
const { app, BrowserWindow, ipcMain, dialog, shell, Menu } = require('electron');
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
