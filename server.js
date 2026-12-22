// Stagedesk16 server: serves the desk, links the iPad remote, saves your mix and recordings.
// No packages needed. Run with: node server.js
'use strict';
const http = require('http');
const https = require('https');
const { execFile, execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const os = require('os');

const PORT = Number(process.env.PORT) || 8080;
const SPORT = Number(process.env.SECURE_PORT) || PORT + 363; // 8443: secure address, needed for the iPad's microphone
const ROOT = __dirname;
const PUB = path.join(ROOT, 'public');
const DATA = path.join(ROOT, 'data');
const RECS = path.join(ROOT, 'recordings');
fs.mkdirSync(DATA, { recursive: true });
fs.mkdirSync(RECS, { recursive: true });

// ---------- passcode ----------
const codeFile = path.join(DATA, 'passcode.txt');
let CODE = process.env.STAGEDESK_CODE;
if (!CODE) {
  if (fs.existsSync(codeFile)) CODE = fs.readFileSync(codeFile, 'utf8').trim();
  if (!CODE) { CODE = String(crypto.randomInt(100000, 1000000)); fs.writeFileSync(codeFile, CODE); }
}
const hostOf = h => String(h || '').replace(/:\d+$/, '').toLowerCase();
// Trusted without a passcode: this Mac, and only when addressed as localhost, so a website cannot pose as the desk.
// The Mac's own network name. Unlike its number address, the router never changes it.
const NAME = (() => { try { return execFileSync('/usr/sbin/scutil', ['--get', 'LocalHostName']).toString().trim().toLowerCase() + '.local'; } catch { return os.hostname().replace(/\.local$/, '').replace(/[^\w-]/g, '').toLowerCase() + '.local'; } })();
const isLocal = req => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress) && ['localhost', '127.0.0.1', '[::1]'].includes(hostOf(req.headers.host));
// Pages from other sites must not reach the desk, its sound or its microphone.
const foreign = req => { const o = req.headers.origin; if (!o) return false; try { return new URL(o).host !== req.headers.host; } catch { return true; } };
const same = (a, b) => { a = Buffer.from(String(a || '')); b = Buffer.from(CODE); return a.length === b.length && crypto.timingSafeEqual(a, b); };
const fails = new Map(); // simple brute-force guard per address
function authed(req, url) {
  if (foreign(req)) return false;
  if (isLocal(req)) return true;
  const ip = req.socket.remoteAddress, f = fails.get(ip) || { n: 0, t: 0 };
  if (f.n >= 10 && Date.now() - f.t < 10 * 60 * 1000) return false;
  const ok = same(req.headers['x-key'] || url.searchParams.get('key'), CODE);
  if (!ok) fails.set(ip, { n: f.n + 1, t: Date.now() }); else fails.delete(ip);
  return ok;
}

// ---------- saved state ----------
const stateFile = path.join(DATA, 'state.json'), scenesFile = path.join(DATA, 'scenes.json');
const PADS = path.join(DATA, 'pads');
const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
let lastState = readJson(stateFile, null), scenes = readJson(scenesFile, null), saveT = null;
// Written beside the old file first, so a crash in the middle cannot damage it.
const put = (f, v) => { try { fs.writeFileSync(f + '.tmp', typeof v === 'string' ? v : JSON.stringify(v)); fs.renameSync(f + '.tmp', f); } catch (e) { console.log('  Could not save ' + path.basename(f) + ': ' + e.code); } };
function saveState() { clearTimeout(saveT); saveT = setTimeout(() => put(stateFile, lastState), 800); }

// ---------- backups: settings every few minutes when something changed, and a copy of the program whenever it is updated ----------
const BACK = path.join(ROOT, 'backups'), BSET = path.join(BACK, 'settings'), BPADS = path.join(BACK, 'pads'), BAPP = path.join(BACK, 'app');
const stamp = (d = new Date()) => { const p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`; };
const isBk = f => /^\d{4}-\d\d-\d\d \d\d-\d\d-\d\d( \d+)?\.json$/.test(f);
const bkFiles = () => { try { return fs.readdirSync(BSET).filter(isBk).sort().reverse(); } catch { return []; } };
const bkKey = (st, sc) => crypto.createHash('sha1').update(JSON.stringify([st, sc])).digest('hex');
let bkLast = '';
function backup(why) {
  if (!lastState) return false;
  const key = bkKey(lastState, scenes); if (!why && key === bkLast) return false;
  try {
    fs.mkdirSync(BSET, { recursive: true }); fs.mkdirSync(BPADS, { recursive: true });
    for (const p of lastState.pads || []) { const f = String(p && p.src || '').slice(2); if (/^\d+-[0-9a-f]+\.[a-z0-9]+$/.test(f) && fs.existsSync(path.join(PADS, f)) && !fs.existsSync(path.join(BPADS, f))) fs.copyFileSync(path.join(PADS, f), path.join(BPADS, f)); }
    let id = stamp(); for (let n = 2; fs.existsSync(path.join(BSET, id + '.json')); n++) id = stamp() + ' ' + n;
    put(path.join(BSET, id + '.json'), { app: 'stagedesk16', at: Date.now(), why: why || '', state: lastState, scenes: scenes || [] }); bkLast = key;
    // Keep the newest 40, then one a day for 60 days.
    const days = new Set(); bkFiles().forEach((f, i) => { const d = f.slice(0, 10); if (i < 40) return; if (days.has(d) || days.size >= 60) fs.rmSync(path.join(BSET, f), { force: true }); else days.add(d); });
    return true;
  } catch (e) { console.log('  Could not make a backup: ' + e.message); return false; }
}
function readBackup(id) {
  if (!isBk(id + '.json')) return null; const v = readJson(path.join(BSET, id + '.json'), null); if (!v || !v.state) return null;
  for (const p of v.state.pads || []) { const f = String(p && p.src || '').slice(2); if (/^\d+-[0-9a-f]+\.[a-z0-9]+$/.test(f) && !fs.existsSync(path.join(PADS, f)) && fs.existsSync(path.join(BPADS, f))) { fs.mkdirSync(PADS, { recursive: true }); fs.copyFileSync(path.join(BPADS, f), path.join(PADS, f)); } }
  return v;
}
{ // A damaged settings file is replaced from the newest backup.
  const bad = (f, v) => v === null && fs.existsSync(f);
  if (bad(stateFile, lastState) || bad(scenesFile, scenes)) { const f = bkFiles()[0], v = f && readBackup(f.slice(0, -5)); if (v) { if (bad(stateFile, lastState)) lastState = v.state; if (bad(scenesFile, scenes)) scenes = v.scenes; console.log('  Saved settings were damaged, so the newest backup was used.'); } }
  const f = bkFiles()[0], v = f && readJson(path.join(BSET, f), null); if (v) bkLast = bkKey(v.state, v.scenes);
  backup();
  try { // Keep the last 6 versions of the program itself.
    const src = ['server.js', 'README.md', 'public'], h = crypto.createHash('sha1');
    h.update(fs.readFileSync(path.join(ROOT, 'server.js'))); h.update(fs.readFileSync(path.join(PUB, 'index.html'))); const id = h.digest('hex').slice(0, 8);
    fs.mkdirSync(BAPP, { recursive: true }); const old = fs.readdirSync(BAPP).filter(x => /^\d{4}-\d\d-\d\d .* [0-9a-f]{8}$/.test(x)).sort();
    if (!old.some(x => x.endsWith(id))) { const to = path.join(BAPP, stamp() + ' ' + id); fs.mkdirSync(to); for (const f of src) if (fs.existsSync(path.join(ROOT, f))) fs.cpSync(path.join(ROOT, f), path.join(to, f), { recursive: true, dereference: true }); old.push(path.basename(to)); while (old.length > 6) fs.rmSync(path.join(BAPP, old.shift()), { recursive: true, force: true }); }
  } catch (e) { console.log('  Could not copy the program: ' + e.message); }
}
setInterval(() => backup(), Number(process.env.STAGEDESK_BACKUP_MS) || 5 * 60 * 1000);

// ---------- backup music: a plain folder of songs ----------
const SONGS = path.join(ROOT, 'backup music'), SONG = /^[^./\\\x00-\x1f][^/\\\x00-\x1f]{0,180}\.(mp3|wav|m4a|aac|ogg|flac|aiff?|caf)$/i;
const songs = () => { try { return fs.readdirSync(SONGS, { withFileTypes: true }).filter(f => f.isFile() && SONG.test(f.name)).map(f => f.name).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).slice(0, 500); } catch { return []; } };

// ---------- http ----------
const TYPES = { '.html': 'text/html; charset=utf-8', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.js': 'text/javascript', '.css': 'text/css', '.mp4': 'video/mp4' };
function readBody(req, max) {
  return new Promise((res, rej) => {
    const parts = []; let n = 0;
    req.on('data', c => { n += c.length; if (n > max) { rej(new Error('too big')); req.destroy(); } else parts.push(c); });
    req.on('end', () => res(Buffer.concat(parts))); req.on('error', rej);
  });
}
const send = (res, code, body, type) => { res.writeHead(code, { 'content-type': type || 'application/json', 'cache-control': 'no-store' }); res.end(body); };

const handler = async (req, res) => {
  const url = new URL(req.url, 'http://x');
  try {
    if (url.pathname.startsWith('/api/')) {
      if (!authed(req, url)) return send(res, 401, '{"error":"passcode"}');
      if (url.pathname === '/api/check') return send(res, 200, JSON.stringify({ ok: true, v: 5, mac: os.hostname() }));
      if (url.pathname === '/api/state' && req.method === 'GET') return send(res, 200, JSON.stringify(lastState || {}));
      if (url.pathname === '/api/scenes' && req.method === 'GET') return send(res, 200, JSON.stringify(scenes || null));
      if (url.pathname === '/api/scenes' && req.method === 'PUT') {
        const v = JSON.parse((await readBody(req, 2e7)).toString());
        if (!Array.isArray(v)) return send(res, 400, '{}');
        scenes = v.slice(0, 100); put(scenesFile, scenes);
        return send(res, 200, '{}');
      }
      if (url.pathname === '/api/take' && req.method === 'POST') {
        const name = (url.searchParams.get('name') || 'Stagedesk16 mix.webm').replace(/[^\w .-]/g, '').slice(0, 120) || 'take.webm';
        if (!/\.(webm|m4a)$/i.test(name)) return send(res, 400, '{}');
        const body = await readBody(req, 4e9);
        fs.writeFileSync(path.join(RECS, path.basename(name)), body);
        console.log('  Saved recording: recordings/' + name);
        return send(res, 200, '{}');
      }
      if (url.pathname === '/api/mac' && req.method === 'GET') return send(res, 200, JSON.stringify(await macApps()));
      if (url.pathname === '/api/mac' && req.method === 'POST') {
        const v = JSON.parse((await readBody(req, 1e4)).toString());
        return send(res, 200, JSON.stringify(v.on ? await macStart(String(v.target || 'all')) : macStop(true)));
      }
      if (url.pathname === '/api/backups' && req.method === 'GET') return send(res, 200, JSON.stringify(bkFiles().map(f => { const v = readJson(path.join(BSET, f), null); return v && { id: f.slice(0, -5), at: v.at, why: v.why, scenes: (v.scenes || []).length }; }).filter(Boolean)));
      if (url.pathname === '/api/backups' && req.method === 'POST') { const v = JSON.parse((await readBody(req, 1e3)).toString()); return send(res, backup(String(v.why || 'made by hand').slice(0, 40)) ? 200 : 500, '{}'); }
      if (url.pathname === '/api/backup') { const v = readBackup(String(url.searchParams.get('id'))); return v ? send(res, 200, JSON.stringify(v)) : send(res, 404, '{}'); }
      if (url.pathname === '/api/songs') return send(res, 200, JSON.stringify(songs()));
      if (url.pathname === '/api/song') {
        const n = String(url.searchParams.get('n')); if (!SONG.test(n)) return send(res, 400, '{}');
        if (req.method === 'GET') return songs().includes(n) ? send(res, 200, fs.readFileSync(path.join(SONGS, n)), 'application/octet-stream') : send(res, 404, '{}');
        if (req.method !== 'POST') return send(res, 405, '{}');
        const body = await readBody(req, 1.5e8); if (!body.length) return send(res, 400, '{}');
        fs.mkdirSync(SONGS, { recursive: true }); const e = path.extname(n), b = n.slice(0, -e.length); let f = n;
        for (let k = 2; fs.existsSync(path.join(SONGS, f)); k++) { if (fs.statSync(path.join(SONGS, f)).size === body.length) return send(res, 200, '{}'); f = b + ' ' + k + e; }
        fs.writeFileSync(path.join(SONGS, f), body); return send(res, 200, '{}');
      }
      if (url.pathname === '/api/pad' && req.method === 'POST') {
        const i = +url.searchParams.get('i'), ext = String(url.searchParams.get('ext'));
        if (!Number.isInteger(i) || i < 0 || i > 11 || !/^(mp3|wav|m4a|aac|ogg|flac|webm|aiff?|caf|mp4)$/.test(ext)) return send(res, 400, '{}');
        const body = await readBody(req, 6e7), f = i + '-' + crypto.randomBytes(5).toString('hex') + '.' + ext;
        if (!body.length) return send(res, 400, '{}');
        fs.mkdirSync(PADS, { recursive: true }); fs.writeFileSync(path.join(PADS, f), body);
        return send(res, 200, JSON.stringify({ f }));
      }
      if (url.pathname === '/api/pad') {
        const f = String(url.searchParams.get('f'));
        if (!/^\d+-[0-9a-f]+\.[a-z0-9]+$/.test(f) || !fs.existsSync(path.join(PADS, f))) return send(res, 404, '{}');
        return send(res, 200, fs.readFileSync(path.join(PADS, f)), 'application/octet-stream');
      }
      if (url.pathname === '/api/keys' && req.method === 'POST') {
        const v = JSON.parse((await readBody(req, 1e3)).toString());
        return send(res, 200, JSON.stringify(await mediaKey(String(v.do))));
      }
      if (url.pathname === '/api/info') return isLocal(req) ? send(res, 200, JSON.stringify({ name: NAME, ips: ips(), port: PORT, sport: tls ? SPORT : 0, code: CODE })) : send(res, 403, '{}');
      if (url.pathname === '/api/status') return isLocal(req) ? send(res, 200, JSON.stringify({ app: 'stagedesk', windows: sinks.size, play: live() && desk.play, rec: live() && desk.rec })) : send(res, 403, '{}');
      if (url.pathname === '/api/secure') return send(res, 200, JSON.stringify({ ok: !!tls, port: SPORT }));
      return send(res, 404, '{}');
    }
    if (url.pathname === '/stagedesk.crt') return tls ? send(res, 200, fs.readFileSync(path.join(TLS, 'ca.der')), 'application/x-x509-ca-cert') : send(res, 404, 'Not found', 'text/plain');
    let f = url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname);
    f = path.join(PUB, path.normalize(f).replace(/^(\.\.[/\\])+/, ''));
    if (!f.startsWith(PUB) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) return send(res, 404, 'Not found', 'text/plain');
    send(res, 200, fs.readFileSync(f), TYPES[path.extname(f)] || 'application/octet-stream');
  } catch (e) { send(res, 500, '{}'); }
};
const server = http.createServer(handler);

// What the desk window last reported, so the app can warn before quitting.
const desk = { play: false, rec: false, at: 0 }, live = () => Date.now() - desk.at < 3000;

// ---------- websocket link (no packages) ----------
const clients = new Set();
function frame(str) {
  const p = Buffer.isBuffer(str) ? str : Buffer.from(str); let h;
  if (p.length < 126) h = Buffer.from([0x81, p.length]);
  else if (p.length < 65536) { h = Buffer.alloc(4); h[0] = 0x81; h[1] = 126; h.writeUInt16BE(p.length, 2); }
  else { h = Buffer.alloc(10); h[0] = 0x81; h[1] = 127; h.writeBigUInt64BE(BigInt(p.length), 2); }
  return Buffer.concat([h, p]);
}
const binFrame = p => { const f = frame(p); f[0] = 0x82; return f; };
function parse(c) {
  const b = c.buf; if (b.length < 2) return null;
  const op = b[0] & 15, masked = b[1] & 128; let len = b[1] & 127, off = 2;
  if (len === 126) { if (b.length < 4) return null; len = b.readUInt16BE(2); off = 4; }
  else if (len === 127) { if (b.length < 10) return null; len = Number(b.readBigUInt64BE(2)); off = 10; }
  if (len > 4e6) { c.sock.destroy(); return null; }
  const mk = masked ? 4 : 0; if (b.length < off + mk + len) return null;
  let data = Buffer.from(b.subarray(off + mk, off + mk + len));
  if (masked) { const m = b.subarray(off, off + 4); for (let i = 0; i < data.length; i++) data[i] ^= m[i & 3]; }
  c.buf = b.subarray(off + mk + len);
  return { op, fin: !!(b[0] & 128), data };
}
const sendTo = (c, s) => { try { c.sock.write(frame(s)); } catch {} };
const broadcast = (s, except) => { for (const c of clients) if (c !== except) sendTo(c, s); };
const peers = () => broadcast(JSON.stringify({ t: 'peers', id: 'server', n: clients.size }));

const onUpgrade = (req, sock) => {
  const url = new URL(req.url, 'http://x');
  if (!['/ws', '/pcm'].includes(url.pathname) || !authed(req, url) || !req.headers['sec-websocket-key']) { sock.end('HTTP/1.1 401 Unauthorized\r\n\r\n'); return; }
  const accept = crypto.createHash('sha1').update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  sock.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + accept + '\r\n\r\n');
  sock.setNoDelay(true);
  if (url.pathname === '/pcm' && url.searchParams.get('role') === 'rec') return recLink(req, sock);
  if (url.pathname === '/pcm') return pcmLink(req, sock, url.searchParams.get('role'));
  const c = { sock, buf: Buffer.alloc(0), part: [], local: isLocal(req) };
  clients.add(c); peers();
  if (lastState) sendTo(c, JSON.stringify({ t: 'st', id: 'server', s: lastState }));
  console.log('  ' + (c.local ? 'Desk window' : 'Remote ' + req.socket.remoteAddress) + ' connected (' + clients.size + ' open)');
  sock.on('data', d => {
    c.buf = Buffer.concat([c.buf, d]); let m;
    while ((m = parse(c))) {
      if (m.op === 8) { bye(); sock.end(Buffer.from([0x88, 0])); setTimeout(() => sock.destroy(), 500); return; }
      if (m.op === 9) { sock.write(Buffer.concat([Buffer.from([0x8a, m.data.length]), m.data])); continue; }
      if (m.op === 1 || m.op === 0) {
        c.part.push(m.data); if (!m.fin) continue;
        const text = Buffer.concat(c.part).toString(); c.part = [];
        let msg; try { msg = JSON.parse(text); } catch { continue; }
        if (!msg || typeof msg !== 'object') continue;
        if (msg.t === 'lv' && c.local) { desk.play = !!msg.play; desk.rec = !!msg.rec; desk.at = Date.now(); }
        if (msg.t === 'st' && msg.s && typeof msg.s === 'object') { lastState = msg.s; saveState(); }
        if (msg.t === 'sc' && Array.isArray(msg.scenes)) { scenes = msg.scenes.slice(0, 100); put(scenesFile, scenes); }
        broadcast(text, c);
      }
    }
  });
  const bye = () => { if (clients.delete(c)) { peers(); console.log('  A device disconnected (' + clients.size + ' open)'); } };
  sock.on('close', bye); sock.on('error', bye);
};
server.on('upgrade', onUpgrade);

// ---------- sound links: 'mac' (the helper app) and 'mic' (a remote's microphone) send, 'sink' (the desk window) receives ----------
const sinks = new Set(), sources = { mac: null, mic: null };
let macState = { state: 'off', target: '', name: '' }, sinkGone = null;
let macAsked = false; // true when a person pressed Stop, so it is not mistaken for music that failed
const tellMac = () => { broadcast(JSON.stringify({ t: 'mac', id: 'server', by: macAsked, ...macState })); if (macState.state === 'off') macAsked = false; };
function pcmLink(req, sock, kind) {
  const c = { sock, buf: Buffer.alloc(0), part: [] };
  if (kind === 'sink') { if (!isLocal(req)) return sock.end(); c.port = sock.remotePort; for (const o of sinks) sendTo(o, '{"t":"yield"}'); sinks.add(c); clearTimeout(sinkGone); }
  else if (kind === 'mac') { if (!isLocal(req)) return sock.end(); sources.mac?.sock.destroy(); sources.mac = c; }
  else if (kind === 'mic') { sources.mic?.sock.destroy(); sources.mic = c; }
  else return sock.end();
  sock.on('data', d => {
    c.buf = c.buf.length ? Buffer.concat([c.buf, d]) : d; let m;
    while ((m = parse(c))) {
      if (m.op === 8) { bye(); sock.end(Buffer.from([0x88, 0])); setTimeout(() => sock.destroy(), 500); return; }
      if (m.op === 9) { sock.write(Buffer.concat([Buffer.from([0x8a, m.data.length]), m.data])); continue; }
      if (kind === 'sink') continue;
      if (m.op === 1 && kind === 'mac') { try { macState.state = String(JSON.parse(m.data.toString()).state).slice(0, 40); tellMac(); } catch {} continue; }
      if (m.op !== 2 || m.data.length < 8 || m.data.length > 65536) continue;
      m.data[0] = kind === 'mac' ? 1 : 2;
      const f = binFrame(m.data);
      for (const k of sinks) if (k.sock.writableLength < 400000) k.sock.write(f);
    }
  });
  const bye = () => {
    if (sinks.delete(c) && !sinks.size) { clearTimeout(sinkGone); sinkGone = setTimeout(() => { if (!sinks.size) macStop(); }, 4000); } // desk closed: let the Mac's apps be heard again
    if (sources.mac === c) { sources.mac = null; macState = { state: 'off', target: '', name: '' }; tellMac(); }
    if (sources.mic === c) { sources.mic = null; broadcast(JSON.stringify({ t: 'micgone', id: 'server' })); }
  };
  sock.on('close', bye); sock.on('error', bye);
}

// ---------- multitrack recording: the desk window sends 24-bit blocks, one WAV file per track ----------
const freeBytes = () => { try { const v = fs.statfsSync(RECS); return Number(v.bavail) * Number(v.bsize); } catch { return Infinity; } };
function wavHead(ch, rate, n) {
  const h = Buffer.alloc(44); h.write('RIFF', 0); h.writeUInt32LE(36 + n, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(ch, 22);
  h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * ch * 3, 28); h.writeUInt16LE(ch * 3, 32); h.writeUInt16LE(24, 34); h.write('data', 36); h.writeUInt32LE(n, 40); return h;
}
const MAXWAV = Number(process.env.STAGEDESK_WAVMAX) || 4.2e9; // WAV files cannot pass 4 GB, so long takes continue in "part 2"
let recording = false;
function recLink(req, sock) {
  if (!isLocal(req)) return sock.end();
  const c = { sock, buf: Buffer.alloc(0), part: [] }; let t = null, q = Promise.resolve(), pend = 0, over = false, headAt = 0, dir = '';
  const tell = o => sendTo(c, JSON.stringify(o));
  const openPart = async k => { k.part++; k.n = 0; k.fh = await fs.promises.open(path.join(RECS, dir, k.name + (k.part > 1 ? ' part ' + k.part : '') + '.wav'), 'wx'); await k.fh.write(wavHead(k.ch, t.rate, 0), 0, 44, 0); };
  const head = k => k.fh.write(wavHead(k.ch, t.rate, k.n), 0, 44, 0);
  const finish = why => {
    if (over) return; over = true; if (!t) return;
    q = q.catch(() => {}).then(async () => { for (const k of t.tracks) if (k.fh) { try { await head(k); } catch {} try { await k.fh.close(); } catch {} } recording = false; console.log('  Saved recording: recordings/' + dir); tell(why ? { error: why } : { saved: dir }); });
  };
  const start = v => {
    if (recording) { over = true; return tell({ error: 'Another recording is still being saved. Try again.' }); }
    const rate = +v.rate, list = Array.isArray(v.tracks) ? v.tracks.slice(0, 33) : [];
    if (!(rate >= 8000 && rate <= 192000) || !list.length) { over = true; return tell({ error: 'Could not start the recording.' }); }
    const tracks = list.map((k, i) => ({ name: String(k && k.name || '').replace(/[\/\\:*?"<>|\x00-\x1f]/g, ' ').replace(/^[. ]+|[. ]+$/g, '').slice(0, 60) || 'Track ' + i, ch: k && k.ch === 2 ? 2 : 1, part: 0, n: 0, fh: null }));
    const used = new Set(); for (const k of tracks) { while (used.has(k.name.toLowerCase())) k.name += ' b'; used.add(k.name.toLowerCase()); }
    const per = tracks.reduce((a, k) => a + k.ch * 3, 0), free = freeBytes() - 1e9;
    if (free < per * rate * 60) { over = true; return tell({ error: 'The Mac is almost out of space, so recording did not start.' }); }
    const d = new Date(), p = n => String(n).padStart(2, '0');
    dir = `Stagedesk16 tracks ${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`;
    t = { rate, tracks, per }; recording = true;
    q = q.then(async () => { await fs.promises.mkdir(path.join(RECS, dir)); for (const k of tracks) await openPart(k); tell({ ready: true, hours: free / (per * rate) / 3600 }); }).catch(() => finish('Could not write to the recordings folder.'));
  };
  const block = b => {
    const n = b.length / t.per; if (!Number.isInteger(n) || !n) return;
    pend += b.length; if (pend > 3e8) return finish('The disk is too slow, so the recording stopped. Everything up to now is saved.');
    q = q.then(async () => {
      let off = 0;
      for (const k of t.tracks) { const l = n * k.ch * 3; if (k.n + l > MAXWAV) { await head(k); await k.fh.close(); k.fh = null; await openPart(k); } await k.fh.write(b, off, l, 44 + k.n); k.n += l; off += l; }
      pend -= b.length;
      // Keep the files playable even if the Mac loses power.
      if (Date.now() - headAt > 2000) { headAt = Date.now(); for (const k of t.tracks) await head(k); if (freeBytes() < 5e8) finish('The Mac is almost out of space, so the recording stopped. Everything up to now is saved.'); }
    }).catch(() => finish('Could not write to the recordings folder. Everything up to now is saved.'));
  };
  sock.on('data', d => {
    c.buf = c.buf.length ? Buffer.concat([c.buf, d]) : d; let m;
    while ((m = parse(c))) {
      if (m.op === 8) { finish(); sock.end(Buffer.from([0x88, 0])); setTimeout(() => sock.destroy(), 500); return; }
      if (m.op === 9) { sock.write(Buffer.concat([Buffer.from([0x8a, m.data.length]), m.data])); continue; }
      if (m.op !== 1 && m.op !== 2 && m.op !== 0) continue;
      if (m.op) c.op = m.op; c.part.push(m.data); if (!m.fin) continue;
      const data = c.part.length > 1 ? Buffer.concat(c.part) : c.part[0]; c.part = [];
      if (over) continue;
      if (c.op === 2) { if (t) block(data); continue; }
      let v; try { v = JSON.parse(data.toString()); } catch { continue; }
      if (v && v.end) finish(); else if (v && !t) start(v);
    }
  });
  sock.on('close', () => finish()); sock.on('error', () => finish());
}

// ---------- sound of other Mac apps ----------
const HELPER = path.join(ROOT, 'helper', 'Stagedesk Audio.app'), HBIN = path.join(HELPER, 'Contents', 'MacOS', 'StagedeskAudio');
const run = (cmd, args) => new Promise(res => execFile(cmd, args, { timeout: 8000 }, (e, out) => res(e && !out ? '' : String(out))));
// The browser showing the desk must never be captured: find its process from its connection to us.
async function deskPids() {
  const pids = new Set();
  for (const k of sinks) for (const l of (await run('/usr/sbin/lsof', ['-nP', '-iTCP:' + k.port, '-sTCP:ESTABLISHED', '-Fp'])).split('\n')) if (l[0] === 'p' && +l.slice(1) !== process.pid) pids.add(l.slice(1));
  return [...pids];
}
const exclude = p => p.flatMap(x => ['--exclude-pid', x]);
async function macApps() {
  if (process.platform !== 'darwin' || !fs.existsSync(HBIN)) return { ok: false, apps: [], ...macState };
  let apps = []; try { apps = JSON.parse(await run(HBIN, ['--list', ...exclude(await deskPids())])); } catch {}
  return { ok: true, apps: apps.sort((a, b) => b.playing - a.playing || a.name.localeCompare(b.name)), ...macState };
}
// Play/pause, next and previous for whatever the Mac is playing. A separate small app, so its permission covers these keys only.
const KEYS = path.join(ROOT, 'keys', 'Stagedesk Keys.app');
let keyBusy = false;
async function mediaKey(k) {
  if (!['play', 'next', 'prev'].includes(k)) return { ok: false, error: 'Unknown button.' };
  if (process.platform !== 'darwin' || !fs.existsSync(KEYS)) return { ok: false, error: 'The Stagedesk Keys app is missing.' };
  if (keyBusy) return { ok: false, error: 'One moment.' };
  keyBusy = true; const out = path.join(DATA, 'keys.txt');
  try {
    fs.writeFileSync(out, '');
    await run('/usr/bin/open', ['-W', '-n', '-g', '--stdout', out, KEYS, '--args', k]);
    const r = fs.readFileSync(out, 'utf8').trim();
    return r === 'sent' ? { ok: true } : r === 'access' ? { ok: false, need: true } : { ok: false, error: 'The Mac did not accept the button.' };
  } catch { return { ok: false, error: 'The Mac did not accept the button.' }; } finally { fs.rmSync(out, { force: true }); keyBusy = false; }
}
let starting = false;
async function macStart(target) {
  if (!fs.existsSync(HBIN)) return { ok: false, error: 'The Stagedesk Audio helper is missing.' };
  if (starting) return { ok: false, error: 'Already starting.' };
  starting = true;
  try {
    const own = await deskPids();
    if (!sinks.size || !own.length) return { ok: false, error: 'Open the Stagedesk16 window on the Mac first.' };
    const app = (await macApps()).apps.find(a => a.key === target);
    if (target !== 'all' && target !== 'tone' && !app) return { ok: false, error: 'That app has not played any sound yet. Start it, then try again.' };
    macStop(); await new Promise(r => setTimeout(r, 300));
    macState = { state: 'starting', target, name: target === 'all' ? 'All apps' : app ? app.name : 'Test tone' }; tellMac();
    // Opened as its own app so macOS asks permission for "Stagedesk Audio", not for Terminal.
    await run('/usr/bin/open', ['-n', '-g', HELPER, '--args', '--run', '--port', String(PORT), ...(target === 'tone' ? ['--tone'] : ['--target', target]), ...exclude(own)]);
    return { ok: true, ...macState };
  } finally { starting = false; }
}
function macStop(asked) { macAsked = !!asked; if (sources.mac) sources.mac.sock.destroy(); else if (macState.state !== 'off') { macState = { state: 'off', target: '', name: '' }; tellMac(); } return { ok: true }; }

// ---------- secure address (browsers only allow a microphone on https pages) ----------
// A private certificate authority made on this Mac. It is limited to private network addresses and .local / Tailscale names,
// so trusting it on an iPad cannot be used to impersonate real websites. Its key never leaves data/tls.
const TLS = path.join(DATA, 'tls'), tf = f => path.join(TLS, f);
const ips = () => Object.values(os.networkInterfaces()).flat().filter(n => n && n.family === 'IPv4' && !n.internal && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/.test(n.address)).map(n => n.address);
function makeTls() {
  try {
    const ssl = a => execFileSync('/usr/bin/openssl', a, { cwd: TLS, stdio: ['ignore', 'pipe', 'pipe'] });
    fs.mkdirSync(TLS, { recursive: true, mode: 0o700 });
    if (!fs.existsSync(tf('ca.key')) || !fs.existsSync(tf('ca.der'))) {
      fs.writeFileSync(tf('ca.cnf'), '[req]\ndistinguished_name=dn\nx509_extensions=v3\nprompt=no\n[dn]\nCN=Stagedesk (' + os.hostname().replace(/[^\w.-]/g, '').slice(0, 40) + ')\n[v3]\nbasicConstraints=critical,CA:TRUE,pathlen:0\nkeyUsage=critical,keyCertSign,cRLSign\nsubjectKeyIdentifier=hash\nnameConstraints=critical,@nc\n[nc]\npermitted;IP.0=10.0.0.0/255.0.0.0\npermitted;IP.1=192.168.0.0/255.255.0.0\npermitted;IP.2=172.16.0.0/255.240.0.0\npermitted;IP.3=100.64.0.0/255.192.0.0\npermitted;DNS.0=local\npermitted;DNS.1=ts.net\n');
      ssl(['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-sha256', '-days', '3650', '-config', 'ca.cnf', '-keyout', 'ca.key', '-out', 'ca.pem']);
      fs.chmodSync(tf('ca.key'), 0o600);
      ssl(['x509', '-in', 'ca.pem', '-outform', 'DER', '-out', 'ca.der']);
    }
    fs.writeFileSync(tf('leaf.cnf'), '[req]\ndistinguished_name=dn\nprompt=no\n[dn]\nCN=Stagedesk desk\n[v3]\nbasicConstraints=CA:FALSE\nkeyUsage=critical,digitalSignature,keyEncipherment\nextendedKeyUsage=serverAuth\nsubjectAltName=' + ['DNS:' + NAME, ...ips().map(i => 'IP:' + i)].join(',') + '\n');
    ssl(['req', '-new', '-newkey', 'rsa:2048', '-nodes', '-sha256', '-config', 'leaf.cnf', '-keyout', 'leaf.key', '-out', 'leaf.csr']);
    fs.chmodSync(tf('leaf.key'), 0o600);
    ssl(['x509', '-req', '-in', 'leaf.csr', '-CA', 'ca.pem', '-CAkey', 'ca.key', '-set_serial', '0x' + crypto.randomBytes(8).toString('hex'), '-sha256', '-days', '397', '-extfile', 'leaf.cnf', '-extensions', 'v3', '-out', 'leaf.pem']);
    return { key: fs.readFileSync(tf('leaf.key')), cert: fs.readFileSync(tf('leaf.pem')) + '\n' + fs.readFileSync(tf('ca.pem')) };
  } catch (e) { console.log('  The secure address is off (' + String(e.message).split('\n')[0] + '). Everything except the iPad microphone still works.'); return null; }
}
let tls = makeTls(), secure = null, seenIps = ips().join();
function openSecure() {
  if (!tls) return;
  secure = https.createServer(tls, handler);
  secure.on('upgrade', onUpgrade);
  secure.on('error', () => { tls = null; console.log('  Port ' + SPORT + ' is not available, so the iPad microphone is off.'); });
  secure.listen(SPORT, '0.0.0.0');
}
openSecure();
// Joined another network: the certificate must name the new address too.
setInterval(() => {
  const now = ips().join(); if (now === seenIps || !now) return; seenIps = now;
  const next = makeTls(); if (!next) return; tls = next;
  if (!secure) return openSecure();
  const old = secure; secure = null; old.close(() => {}); old.closeAllConnections?.(); setTimeout(openSecure, 500);
}, 20000);

// Started by Stagedesk16.app: stop when the app goes away, even if it crashed.
if (process.env.STAGEDESK_APP) { process.stdin.resume(); process.stdin.on('end', () => process.exit(0)); process.stdin.on('close', () => process.exit(0)); }

server.listen(PORT, '0.0.0.0', () => {
  const nets = Object.values(os.networkInterfaces()).flat().filter(n => n && n.family === 'IPv4' && !n.internal);
  const ts = nets.filter(n => /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(n.address));
  const lan = nets.filter(n => !ts.includes(n));
  const host = os.hostname().replace(/\.local$/, '').toLowerCase();
  console.log('\n  Stagedesk16 is running.\n');
  console.log('  On this Mac:       http://localhost:' + PORT);
  if (ts.length) {
    console.log('  On your iPad:      http://' + ts[0].address + ':' + PORT + '   (Tailscale, works anywhere)');
    console.log('                     http://' + host + ':' + PORT + '   (Tailscale name, if MagicDNS is on)');
  } else console.log('  Tailscale is not connected on this Mac. Open Tailscale and sign in to use the iPad away from home.');
  console.log('  Same Wi-Fi:        http://' + NAME + ':' + PORT + '   (this one never changes)');
  lan.forEach(n => console.log('  If that fails:     http://' + n.address + ':' + PORT));
  if (tls) { console.log('  For the iPad mic:  https://' + NAME + ':' + SPORT + '   (press Announce on the iPad for the one-time setup)'); }
  console.log('\n  iPad passcode:     ' + CODE + '\n');
  console.log('  Keep this window open while you mix. Press Control+C to stop.\n');
});
server.on('error', e => { console.error(e.code === 'EADDRINUSE' ? '\n  Port ' + PORT + ' is busy. Is Stagedesk16 already running?\n' : e); process.exit(1); });
