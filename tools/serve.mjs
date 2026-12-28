// Lets phones, tablets and other computers on the same Wi-Fi play, alone or against each other:
// npm start, then open the address it prints. With ONLINE=1 (or on Render) it serves the internet instead:
// one plain port, with the host's own https in front.
// Serves only the game's own files. The https address has a home-made certificate, which tilt steering needs.
import http from 'node:http'; import https from 'node:https'; import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os';
import { createRooms, attach } from './rooms.mjs'; import { answer, createRecords, storeFor } from './records.mjs'; import { fileURLToPath, pathToFileURL } from 'node:url'; import { generateKeyPairSync, randomBytes, sign } from 'node:crypto';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.flac': 'audio/flac' };
const ALLOWED = /^(index\.html|style\.css|vendor\/three\.js|js\/[\w-]+\.js|songs\/[^/\\]+\.(mp3|ogg|wav|m4a|flac))$/i;

export function handle(req, res) {
  let name; try { name = decodeURIComponent(req.url.split('?')[0]).slice(1) || 'index.html'; } catch { name = ''; }
  const file = path.join(ROOT, name), stat = ALLOWED.test(name) && fs.statSync(file, { throwIfNoEntry: false });
  if (!stat || !stat.isFile() || !['GET', 'HEAD'].includes(req.method)) { res.writeHead(404).end('Not found'); return; }
  const tag = `"${stat.size}-${Math.round(stat.mtimeMs)}"`; // lets browsers keep songs and code they already have
  if (req.headers['if-none-match']?.replace(/^W\//, '') === tag) { res.writeHead(304, { ETag: tag, 'Cache-Control': 'no-cache' }).end(); return; }
  const head = { ETag: tag, 'Content-Type': TYPES[path.extname(name).toLowerCase()], 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-cache' };
  let from = 0, to = stat.size - 1, code = 200; // phones ask for songs in pieces
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  if (range && (range[1] || range[2])) {
    if (range[1]) { from = +range[1]; if (range[2]) to = Math.min(to, +range[2]); } else from = Math.max(0, stat.size - range[2]);
    if (from > to) { res.writeHead(416, { 'Content-Range': `bytes */${stat.size}` }).end(); return; }
    code = 206; head['Content-Range'] = `bytes ${from}-${to}/${stat.size}`;
  }
  res.writeHead(code, { ...head, 'Content-Length': to - from + 1 });
  if (req.method === 'HEAD') res.end(); else fs.createReadStream(file, { start: from, end: to }).on('error', () => res.destroy()).pipe(res);
}

// A self-signed certificate for these addresses, valid for a year and kept only in memory.
export function certificate(addresses) {
  const der = (tag, ...parts) => { const body = Buffer.concat(parts), n = body.length; return Buffer.concat([Buffer.from(n < 128 ? [tag, n] : n < 256 ? [tag, 0x81, n] : [tag, 0x82, n >> 8, n & 255]), body]); };
  const hex = (s) => Buffer.from(s, 'hex'), seq = (...p) => der(0x30, ...p), oid = (s) => der(6, hex(s));
  const time = (d) => der(0x17, Buffer.from(d.toISOString().replace(/[-:T]/g, '').slice(2, 14) + 'Z'));
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const algorithm = seq(oid('2a8648ce3d040302')), name = seq(der(0x31, seq(oid('550403'), der(0x0c, Buffer.from('RushIT local game'))))), serial = randomBytes(12); serial[0] = (serial[0] & 0x7f) | 1;
  const names = seq(der(0x82, Buffer.from('localhost')), ...addresses.map((a) => der(0x87, Buffer.from(a.split('.').map(Number)))));
  const body = seq(der(0xa0, der(2, Buffer.from([2]))), der(2, serial), algorithm, name, seq(time(new Date(Date.now() - 864e5)), time(new Date(Date.now() + 364 * 864e5))), name,
    publicKey.export({ type: 'spki', format: 'der' }), der(0xa3, seq(seq(oid('551d11'), der(4, names)), seq(oid('551d25'), der(4, seq(oid('2b06010505070301')))))));
  const cert = seq(body, algorithm, der(3, Buffer.from([0]), sign('sha256', body, privateKey)));
  return { key: privateKey.export({ type: 'pkcs8', format: 'pem' }), cert: `-----BEGIN CERTIFICATE-----\n${cert.toString('base64').match(/.{1,64}/g).join('\n')}\n-----END CERTIFICATE-----\n` };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT) || 8080;
  if (process.env.ONLINE || process.env.RENDER) online(port); else local(port);
}

// The game's files, plus the shared records
function site(allow = []) {
  const store = storeFor(process.env), records = store && createRecords(store);
  if (!store) console.log('Shared records are off: set RECORDS_REPO and RECORDS_TOKEN.');
  return (req, res) => { if (!answer(records, allow, req, res)) handle(req, res); };
}

function online(port) {
  const allow = (process.env.ALLOW || '').split(/\s+/).filter(Boolean), server = http.createServer(site(allow)); attach(server, createRooms(), { maxConnections: 300, allow });
  server.on('error', (e) => { console.error(e.message); process.exit(1); }).listen(port, '0.0.0.0', () => console.log(`RushIT is online on port ${port}`));
}

function local(port) {
  // Real network cards first; virtual ones (WSL, VirtualBox and so on) cannot be reached from a phone
  const found = Object.entries(os.networkInterfaces()).flatMap(([card, list]) => list.filter((a) => a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.')).map((a) => [card, a.address]));
  const real = found.filter(([card]) => !/vEthernet|virtual|vmware|wsl|docker/i.test(card)), addresses = (real.length ? real : found).map((f) => f[1]);
  const failed = (e) => { console.error(e.code === 'EADDRINUSE' ? `Port ${e.port} is in use. Set PORT to another number.` : e.message); process.exit(1); };
  const rooms = createRooms({ addresses: addresses.map((a) => `http://${a}:${port}`) }); // one set, so both addresses can meet in a room
  const page = site();
  for (const [server, at] of [[http.createServer(page), port], [https.createServer(certificate(addresses), page), port + 1]]) { attach(server, rooms); server.on('error', failed).listen(at); }
  console.log(`RushIT is ready. On this computer, open http://localhost:${port}\n\nOn phones, tablets and other computers on the same Wi-Fi, open:\n`);
  for (const a of addresses) console.log(`  http://${a}:${port}\n  https://${a}:${port + 1}   (for tilt steering; the browser warns about the certificate, choose to continue)\n`);
  if (!addresses.length) console.log('  No network found. Connect to Wi-Fi and try again.\n');
  console.log('If Windows asks, allow Node.js on private networks. Press Ctrl+C to stop.');
}
