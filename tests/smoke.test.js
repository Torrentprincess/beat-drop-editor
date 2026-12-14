// Beat Drop end-to-end smoke test.
// Drives the real app: builds an edit with sound, photos, text, a sticker, a transition, cover + end card,
// exports it, checks the MP4 with ffmpeg, then restarts the app and checks the edit reopens intact.
// Run with: npm test
const { _electron } = require('playwright-core');
const fs = require('fs'), os = require('os'), path = require('path'), { execFileSync } = require('child_process');
const electronPath = require('electron');
const ffmpeg = require('ffmpeg-static');
const APP = path.join(__dirname, '..');
const FX = f => path.join(__dirname, 'fixtures', f);
const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'beatdrop-test-'));
const errors = [];
let step = 'start';
const ok = (cond, msg) => { if (!cond) throw new Error(msg); console.log('  ✓ ' + msg); };

async function launch() {
  const args = [APP, '--user-data-dir=' + userData];
  if (process.platform === 'linux') args.unshift('--no-sandbox');
  const app = await _electron.launch({ executablePath: electronPath, args });
  const w = await app.firstWindow(); global.__w = w;
  w.on('pageerror', e => errors.push('pageerror: ' + e.message));
  w.on('console', m => { if (m.type() === 'error' && !/net::ERR|Failed to load resource/.test(m.text())) errors.push('console: ' + m.text()); if (/transition failed/.test(m.text())) errors.push(m.text()); });
  await w.waitForTimeout(1500);
  return { app, w };
}
const until = async (w, fn, ms = 60000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await w.evaluate(fn)) return true; await w.waitForTimeout(150); } return false; };

(async () => {
  console.log('Beat Drop smoke test');
  let { app, w } = await launch();
  step = 'new edit';
  await w.click('#newp');
  await w.setInputFiles('#fs', FX('recording.mp4')); await w.waitForTimeout(1500); // a screen-recording style video used as the sound
  ok((await w.inputValue('#bpm')) !== '120.0', 'sound loaded and tempo detected (' + await w.inputValue('#bpm') + ' BPM)');
  await w.setInputFiles('#fm', [FX('photo1.png'), FX('photo2.png'), FX('photo3.png'), FX('photo1.png')]); await w.waitForTimeout(1500);
  ok(await w.evaluate(() => document.querySelectorAll('.clip').length) === 4, '4 photos added');
  await w.uncheck('#kb'); // keep the slow photo zoom out of the group-zoom measurement
  await w.click('#every button[data-v="4"]'); await w.click('#sync');
  step = 'text + sticker';
  await w.click('#addt'); await w.fill('#ttext', 'smoke test caption'); await w.dispatchEvent('#ttext', 'input');
  await w.selectOption('#tfont', 'lilita'); await w.selectOption('#tanim', 'elastic');
  await w.setInputFiles('#fl', FX('sticker.json')); await w.waitForTimeout(400);
  ok(await w.evaluate(() => document.querySelectorAll('.txt').length) === 2, 'text and sticker added');
  step = 'group zoom';
  await w.click('.clip >> nth=1', { position: { x: 20, y: 20 } });
  await w.click('.clip >> nth=2', { position: { x: 20, y: 20 }, modifiers: ['Control'] });
  ok(await w.evaluate(() => document.querySelectorAll('.clip.msel').length) === 2, 'two clips selected with Ctrl+click');
  await w.evaluate(() => { const z = document.querySelector('#cz'); z.dispatchEvent(new Event('pointerdown')); z.value = '1.2'; z.dispatchEvent(new Event('input')); });
  await w.selectOption('#cmoa', '0.18'); await w.selectOption('#cmo', 'gzin'); await w.waitForTimeout(300);
  await w.evaluate(() => { const b = document.querySelector('#play'); if (b.textContent !== '▶') b.click(); });
  const span = await w.evaluate(() => { const els = [...document.querySelectorAll('.clip')].sort((a, b) => parseFloat(a.style.left) - parseFloat(b.style.left)); const pps = 70; return [1, 2].map(i => [parseFloat(els[i].style.left) / pps, (parseFloat(els[i].style.left) + parseFloat(els[i].style.width) + 2) / pps]); });
  step = 'transition + cards';
  ok(await w.evaluate(() => document.querySelectorAll('#ctr option').length) > 400, 'transition library loaded');
  ok(await w.evaluate(() => !!document.createElement('canvas').getContext('webgl')), 'WebGL available for transitions');
  ok(await w.evaluate(() => typeof window.lottie === 'object' && typeof window.d3 === 'object'), 'Lottie and easing libraries loaded');
  await w.click('.clip >> nth=0', { position: { x: 20, y: 20 } });
  await w.selectOption('#ctr', 'WhipPan'); await w.waitForTimeout(300); await w.evaluate(() => document.querySelector('#play').click()); // stop the preview
  await w.click('#cover'); await w.selectOption('#cfx', 'spin');
  await w.click('.clip >> nth=3', { position: { x: 20, y: 20 } }); await w.click('#endc'); await w.selectOption('#cfx', 'fadeblack');
  await w.fill('#pname', 'Smoke test edit'); await w.dispatchEvent('#pname', 'input');
  step = 'export';
  await w.click('#exp');
  ok(await until(w, () => document.querySelector('#mdone').classList.contains('on'), 180000), 'export finished');
  const b64 = await w.evaluate(async () => { const r = await fetch(document.querySelector('#outv').src); const a = new Uint8Array(await (await r.blob()).arrayBuffer()); let s = ''; for (let i = 0; i < a.length; i += 8192) s += String.fromCharCode(...a.subarray(i, i + 8192)); return btoa(s); });
  const out = path.join(userData, 'smoke.mp4'); fs.writeFileSync(out, Buffer.from(b64, 'base64'));
  let info = ''; try { execFileSync(ffmpeg, ['-hide_banner', '-i', out, '-f', 'null', '-'], { stdio: 'pipe' }); } catch (e) { info = String(e.stderr || ''); }
  if (!info) info = execFileSync(ffmpeg, ['-hide_banner', '-i', out, '-f', 'null', '-'], { stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8' }) || '';
  const probe = (() => { try { return execFileSync(ffmpeg, ['-hide_banner', '-i', out], { stdio: 'pipe', encoding: 'utf8' }); } catch (e) { return String(e.stderr); } })();
  ok(/Video: h264/.test(probe) && /1080x1920/.test(probe), 'video is H.264 1080x1920');
  ok(/Audio: aac/.test(probe), 'audio is AAC');
  ok(/30 fps/.test(probe), 'constant 30 fps');
  const dec = (() => { try { execFileSync(ffmpeg, ['-v', 'error', '-i', out, '-f', 'null', '-'], { stdio: 'pipe' }); return ''; } catch (e) { return String(e.stderr); } })();
  ok(dec.trim() === '', 'file decodes with no errors');
  const raw = fs.readFileSync(out);
  ok(raw.indexOf('moov') < raw.indexOf('mdat'), 'fast-start (index before data)');
  ok(raw.indexOf('Lavc') < 0 && raw.indexOf('Lavf') < 0, 'no encoder tags left in the file');
  // the circle in the photos must be visibly bigger late in the zoom group than early in it
  const circleHeight = t => { const raw = execFileSync(ffmpeg, ['-v', 'error', '-ss', String(t), '-i', out, '-frames:v', '1', '-vf', 'scale=108:192,format=gray', '-f', 'rawvideo', '-'], { maxBuffer: 1 << 24 }); let n = 0; for (let y = 0; y < 192; y++) if (raw[y * 108 + 54] < 70) n++; return n; };
  const early = circleHeight(span[0][0] + 0.45), late = circleHeight(span[1][1] - 0.4);
  ok(late > early * 1.1, 'group zoom grows across both clips (circle ' + early + 'px → ' + late + 'px)');
  step = 'reopen';
  await w.evaluate(() => document.querySelector('#close').click());
  await w.click('#homeb'); await w.waitForTimeout(1500);
  await app.close();
  ({ app, w } = await launch());
  ok(await w.evaluate(() => [...document.querySelectorAll('#plist .pcard b')].some(b => b.textContent === 'Smoke test edit')), 'edit is on the home screen after a restart');
  await w.locator('#plist .pcard', { hasText: 'Smoke test edit' }).locator('button[data-a=open]').click();
  await until(w, () => document.querySelector('#homev').hidden && document.querySelectorAll('.clip').length > 0, 20000);
  await w.waitForTimeout(800);
  ok(await w.evaluate(() => document.querySelectorAll('.clip').length) === 4, 'all 4 photos came back');
  ok(/recording\.mp4/.test(await w.innerText('#sname')), 'sound came back');
  const stored = await w.evaluate(() => new Promise(res => { const r = indexedDB.open('beatcut'); r.onsuccess = () => { const d = r.result, out = {}; const t = d.transaction(['media', 'derived']); t.objectStore('media').getAll().onsuccess = e => { out.types = e.target.result.map(m => m.blob.type); }; t.objectStore('derived').getAll().onsuccess = e => { out.derived = e.target.result.length; out.thumbs = e.target.result.filter(x => x.thumb).length; out.analysis = e.target.result.filter(x => x.an).length; }; t.oncomplete = () => res(out); }; }));
  ok(stored.types.includes('audio/wav') && !stored.types.some(t => /^video\//.test(t)), 'video sound stored as plain audio for fast opening');
  ok(stored.thumbs >= 3 && stored.analysis >= 1, 'photo thumbnails and beat analysis cached for fast opening');
  await w.click('.clip >> nth=2', { position: { x: 20, y: 20 } });
  ok((await w.inputValue('#cmo')) === 'gzin' && Math.abs(parseFloat(await w.inputValue('#cz')) - 1.2) < 0.01, 'group zoom and motion came back');
  ok(await w.evaluate(() => document.querySelectorAll('.txt').length) === 2, 'text and sticker came back');
  ok(await w.evaluate(() => document.querySelectorAll('.clip.hastr').length) === 1, 'transition came back');
  ok(await w.evaluate(() => document.querySelectorAll('.clip.cover').length === 1 && document.querySelectorAll('.clip.endc').length === 1), 'cover and end card came back');
  step = 'mix box';
  await w.click('#homeb'); await w.waitForTimeout(800); await w.click('#newp');
  await w.setInputFiles('#fs', FX('beat.wav')); await w.waitForTimeout(1200);
  await w.setInputFiles('#fp', [FX('photo1.png'), FX('photo2.png'), FX('photo3.png')]); await w.waitForTimeout(1200);
  ok(await w.evaluate(() => document.querySelectorAll('#pool .pi').length) === 3, '3 photos in the Mix box');
  await w.click('#pool .pi >> nth=0');
  await w.evaluate(() => { const z = document.querySelector('#pz'); z.value = '1.5'; z.dispatchEvent(new Event('input')); });
  await w.click('#every button[data-v="1"]'); await w.selectOption('#pmode', 'fill'); await w.click('#pmix'); await w.waitForTimeout(400);
  const names = await w.evaluate(() => [...document.querySelectorAll('.clip')].sort((a, b) => parseFloat(a.style.left) - parseFloat(b.style.left)).map(e => e.querySelector('span').textContent));
  const counts = {}; names.forEach(n => counts[n] = (counts[n] || 0) + 1); const cv = Object.values(counts);
  ok(names.length >= 6, 'mixer filled the song with ' + names.length + ' clips');
  ok(Object.keys(counts).length === 3 && Math.max(...cv) - Math.min(...cv) <= 1, 'even mix (' + JSON.stringify(counts) + ')');
  ok(names.every((n, i) => i === 0 || n !== names[i - 1]), 'no photo twice in a row');
  const i1 = names.indexOf('photo1.png');
  await w.click('.clip >> nth=' + i1, { position: { x: 20, y: 20 } });
  ok(Math.abs(parseFloat(await w.inputValue('#cz')) - 1.5) < 0.01, 'Mix box crop carried into the mixed clips');
  await w.fill('#pname', 'Mix test'); await w.dispatchEvent('#pname', 'input'); await w.waitForTimeout(1500);
  await w.click('#homeb'); await w.waitForTimeout(1000);
  await w.locator('#plist .pcard', { hasText: 'Mix test' }).locator('button[data-a=open]').click();
  await until(w, () => document.querySelector('#homev').hidden && document.querySelectorAll('#pool .pi').length > 0, 20000);
  ok(await w.evaluate(() => document.querySelectorAll('#pool .pi').length) === 3, 'Mix box came back with the edit');
  ok(await w.evaluate(() => document.querySelectorAll('.clip').length) === names.length, 'mixed clips came back');
  step = 'fit selected';
  const durs = () => w.evaluate(() => [...document.querySelectorAll('.clip')].sort((a, b) => parseFloat(a.style.left) - parseFloat(b.style.left)).map(e => (parseFloat(e.style.width) + 2) / 70));
  const nClips = names.length;
  await w.click('.clip >> nth=0', { position: { x: 20, y: 20 } }); await w.click('#cover');
  const lastEl = await w.evaluate(() => { const els = [...document.querySelectorAll('.clip')].sort((a, b) => parseFloat(a.style.left) - parseFloat(b.style.left)); return [...document.querySelectorAll('.clip')].indexOf(els[els.length - 1]); });
  await w.click('.clip >> nth=' + lastEl, { position: { x: 20, y: 20 } }); await w.click('#endc');
  const before = await durs();
  const order = await w.evaluate(() => [...document.querySelectorAll('.clip')].map((e, i) => [parseFloat(e.style.left), i]).sort((a, b) => a[0] - b[0]).map(x => x[1]));
  await w.click('.clip >> nth=' + order[2], { position: { x: 20, y: 20 } });
  await w.click('.clip >> nth=' + order[4], { position: { x: 20, y: 20 }, modifiers: ['Shift'] });
  await w.click('.clip >> nth=' + order[0], { position: { x: 20, y: 20 }, modifiers: ['Control'] }); // also select the cover: it must be left alone
  const lefts = () => w.evaluate(() => [...document.querySelectorAll('.clip')].map(e => parseFloat(e.style.left)).sort((a, b) => a - b));
  // knock two selected clips off the beat by hand (Alt = free drag), keeping the group's total span the same
  const nudge = async (pos, dx) => { const els = await w.evaluate(() => [...document.querySelectorAll('.clip')].map((e, i) => [parseFloat(e.style.left), i]).sort((a, b) => a[0] - b[0]).map(x => x[1]));
    const h = await w.locator('.clip >> nth=' + els[pos]).locator('i').boundingBox(); await w.keyboard.down('Alt'); await w.mouse.move(h.x + h.width / 2, h.y + 20); await w.mouse.down();
    for (let i = 1; i <= 5; i++) await w.mouse.move(h.x + h.width / 2 + dx * i / 5, h.y + 20); await w.mouse.up(); await w.keyboard.up('Alt'); };
  await nudge(3, -10); await nudge(4, 10);
  const offBefore = await durs();
  ok(Math.abs(offBefore[3] - before[3]) > 0.08, 'test setup: a selected clip is now off the beat');
  const order2 = await w.evaluate(() => [...document.querySelectorAll('.clip')].map((e, i) => [parseFloat(e.style.left), i]).sort((a, b) => a[0] - b[0]).map(x => x[1]));
  await w.click('.clip >> nth=' + order2[2], { position: { x: 5, y: 20 } });
  await w.click('.clip >> nth=' + order2[4], { position: { x: 5, y: 20 }, modifiers: ['Shift'] });
  await w.click('.clip >> nth=' + order2[0], { position: { x: 5, y: 20 }, modifiers: ['Control'] });
  const leftsBefore = await lefts();
  console.log('    (selected', await w.evaluate(() => document.querySelectorAll('.clip.msel').length), ')');
  await w.click('#every button[data-v="1"]', { timeout: 5000 }).catch(e => console.log('    every click failed', e.message.split('\n').slice(0, 4).join(' '))); await w.click('#sync'); await w.waitForTimeout(300); // the MAIN button, with clips selected
  const after = await durs(), leftsAfter = await lefts(), period = 60 / parseFloat(await w.inputValue('#bpm'));
  const onGrid = d => Math.abs(d / (period / 2) - Math.round(d / (period / 2))) < 0.08 && d >= period * 0.45;
  ok([2, 3].every(i => onGrid(after[i])) && Math.abs(after[3] - offBefore[3]) > 0.05, 'selected clips re-cut on the beat (' + [2, 3, 4].map(i => (after[i] / period).toFixed(2)).join(', ') + ' beats)');
  ok(Math.abs((after[2] + after[3] + after[4]) - (offBefore[2] + offBefore[3] + offBefore[4])) < 0.02, 'selection kept its exact span');
  ok([0, 1, 5, 6, 7, nClips - 1].every(i => Math.abs(leftsAfter[i] - leftsBefore[i]) < 1), 'nothing outside the selection moved');
  ok([0, 1, 5, 6, 7, nClips - 1].every(i => Math.abs(after[i] - offBefore[i]) < 0.02), 'cover, end card and unselected clips kept their lengths' + ([0, 1, 5, 6, 7, nClips - 1].every(i => Math.abs(after[i] - before[i]) < 0.02) ? '' : ' ' + JSON.stringify({ offBefore, after })));
  step = 'iphone mov';
  await w.click('#homeb'); await w.waitForTimeout(800); await w.click('#newp');
  await w.setInputFiles('#fm', FX('iphone-hdr.mov'));
  ok(await until(w, () => document.querySelectorAll('.clip.vid').length === 1 && !!document.querySelector('.clip.vid').style.backgroundImage, 90000), 'iPhone HDR .mov imported');
  await w.waitForTimeout(800);
  const color = await w.evaluate(() => { const c = document.querySelector('#cv'), d = c.getContext('2d').getImageData(0, 300, c.width, 1300).data; let sat = 0, lum = 0, n = 0; for (let i = 0; i < d.length; i += 4 * 97) { const r = d[i], g = d[i + 1], b = d[i + 2], mx = Math.max(r, g, b), mn = Math.min(r, g, b); sat += mx ? (mx - mn) / mx : 0; lum += mx; n++; } return { sat: sat / n, lum: lum / n }; });
  ok(color.sat > 0.35 && color.lum > 60, 'HDR video shows normal colours, not washed out (saturation ' + color.sat.toFixed(2) + ')');
  await w.waitForTimeout(1500);
  const vt = await w.evaluate(() => new Promise(res => { const r = indexedDB.open('beatcut'); r.onsuccess = () => { const q = r.result.transaction('media').objectStore('media').getAll(); q.onsuccess = () => res(q.result.filter(m => /iphone-hdr/.test(m.name)).map(m => m.blob.type)); }; }));
  ok(vt.length === 1 && vt[0] === 'video/mp4', 'stored as an edit-friendly MP4');
  await app.close();
  ok(errors.length === 0, 'no errors in the app' + (errors.length ? ': ' + errors.join(' | ') : ''));
  console.log('PASS');
  if (!process.env.KEEP) fs.rmSync(userData, { recursive: true, force: true }); else console.log('kept ' + userData);
  process.exit(0);
})().catch(async e => { try { if (global.__w) await global.__w.screenshot({ path: path.join(os.tmpdir(), 'beatdrop-test-fail.png') }); } catch (x) {} console.error('FAIL at step "' + step + '": ' + e.message); if (errors.length) console.error(errors.join('\n')); process.exit(1); });
