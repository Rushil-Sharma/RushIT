// The record for every track, shared by all players and kept for good. Render's free disk is wiped at every restart,
// so online they live in a file in a GitHub repository; with npm start, in records.json next to the game.
import fs from 'node:fs'; import path from 'node:path'; import { createRequire } from 'node:module'; import { fileURLToPath } from 'node:url';
import { cleanName } from './rooms.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
for (const f of ['data', 'track', 'physics', 'line', 'conditions', 'lap']) require(`../js/${f}.js`);
const R = globalThis.RushIT;

const FRESH = 5 * 60000, HOUR = 3600000, MAX_SAVES = 60, MAX_WAITING = 20; // ms, ms, saves an hour, laps in the queue
const TOO_FAST = 0.8; // of the calculated ideal lap; a careful driver lands near 1

const ideal = new Map();
function idealLap(def, car, weather) {
  const id = [def.id, car.id, weather].join();
  if (!ideal.has(id)) ideal.set(id, R.speedProfile(R.buildLine(R.buildTrack(def)), R.specFor(car, { weather })).grid.at(-1));
  return ideal.get(id);
}
// The lap if it makes sense, or null. Catches nonsense and impossible times, not a careful cheat.
export function checkLap(m) {
  const def = R.TRACKS.find((t) => t.id === m?.track), car = R.CARS.find((c) => c.id === m?.car);
  if (!def || !car || !['clear', 'rain'].includes(m.weather) || !Number.isFinite(m.ms) || m.ms > 30 * 60000 || m.ms < idealLap(def, car, m.weather) * TOO_FAST) return null;
  return { key: R.recordKey(def, m), entry: { name: cleanName(m.name), car: car.id, ms: Math.round(m.ms * 1000) / 1000 } };
}
const parse = (text) => { const v = JSON.parse(text); if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('the records file is not readable'); return v; }; // never write over a file we cannot read

// store: read() gives { data, version }; write(data, version, note) throws { conflict: true } if the file changed meanwhile.
export function createRecords(store, { now = Date.now, date = () => new Date().toISOString() } = {}) {
  let data = null, readAt = -Infinity, queue = Promise.resolve(), waiting = 0, saves = [];
  async function read() { const got = await store.read(); data = got.data; readAt = now(); return got; }
  const beats = (entry, old) => !old || !Number.isFinite(old.ms) || entry.ms < old.ms;

  async function save({ key, entry }) {
    if (data && now() - readAt < FRESH && !beats(entry, data[key])) return false;
    for (let tries = 0; ; tries++) {
      const { data: latest, version } = await read(); // always from the file, so changes made to it by hand are kept
      if (!beats(entry, latest[key])) return false;
      const next = { ...latest, [key]: { ...entry, date: date() } };
      try { await store.write(next, version, `${key}: ${R.formatTime(entry.ms)} by ${entry.name}`); data = next; readAt = now(); saves.push(now()); return true; } catch (e) { if (!e.conflict || tries >= 3) throw e; }
    }
  }
  return {
    async all() {
      if (now() - readAt > FRESH) try { await read(); } catch (e) { if (!data) throw e; }
      return data;
    },
    // Settles once the record is safely stored: true if this lap is the new record.
    claim(lap) {
      saves = saves.filter((t) => now() - t < HOUR);
      if (waiting >= MAX_WAITING || saves.length >= MAX_SAVES) return Promise.reject(Object.assign(new Error('busy'), { busy: true }));
      waiting++;
      const result = queue.then(() => save(lap)).finally(() => { waiting--; });
      queue = result.catch(() => {}); return result; // one at a time
    },
  };
}

export function fileStore(file) {
  return {
    async read() { try { return { data: parse(fs.readFileSync(file, 'utf8')) }; } catch (e) { if (e.code === 'ENOENT') return { data: {} }; throw e; } },
    async write(data) { fs.writeFileSync(`${file}.new`, JSON.stringify(data, null, 2)); fs.renameSync(`${file}.new`, file); }, // never half a file
  };
}

export function githubStore({ repo, token, file = 'records.json', get = fetch }) {
  const url = `https://api.github.com/repos/${repo}/contents/${file}`;
  const call = (options) => get(url, { ...options, signal: AbortSignal.timeout(15000), headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'race-records', 'X-GitHub-Api-Version': '2022-11-28' } });
  return {
    async read() {
      const r = await call({ cache: 'no-store' });
      if (r.status === 404) return { data: {} }; // no record yet
      if (!r.ok) throw new Error(`GitHub answered ${r.status} when reading the records`);
      const f = await r.json(); return { data: parse(Buffer.from(f.content, 'base64').toString('utf8')), version: f.sha };
    },
    async write(data, version, message) {
      const r = await call({ method: 'PUT', body: JSON.stringify({ message, content: Buffer.from(JSON.stringify(data, null, 2)).toString('base64'), ...(version && { sha: version }) }) });
      if (!r.ok) throw Object.assign(new Error(`GitHub answered ${r.status} when saving a record`), { conflict: r.status === 409 || r.status === 422 });
    },
  };
}

export function storeFor(env) {
  if (!env.ONLINE && !env.RENDER) return fileStore(path.join(ROOT, 'records.json'));
  return env.RECORDS_REPO && env.RECORDS_TOKEN ? githubStore({ repo: env.RECORDS_REPO, token: env.RECORDS_TOKEN }) : null;
}

// Answers GET /records and POST /record; returns false for anything else.
export function answer(records, allow, req, res) {
  const where = req.url.split('?')[0]; if (where !== '/records' && where !== '/record') return false;
  let site, host; try { ({ origin: site, host } = new URL(req.headers.origin)); } catch { /* same page, or not a browser */ }
  const known = host === req.headers.host || allow.includes(site);
  const reply = (code, body) => { if (!res.headersSent) res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', Vary: 'Origin', ...(known && { 'Access-Control-Allow-Origin': site }) }).end(JSON.stringify(body)); };
  const failed = (e) => { if (!e.busy) console.error(e.message); reply(e.busy ? 429 : 503, { error: 'Records cannot be reached right now.' }); };
  if (!records) { reply(503, { error: 'Records are not set up.' }); return true; }
  if (where === '/records' && req.method === 'GET') { records.all().then((all) => reply(200, all), failed); return true; }
  if (where !== '/record' || req.method !== 'POST') { reply(405, {}); return true; }
  if (!known) { reply(403, {}); return true; }
  let text = '';
  req.setEncoding('utf8'); req.on('data', (d) => { text += d; if (text.length > 1000) { reply(413, {}); req.destroy(); } });
  req.on('end', () => {
    let lap = null; try { lap = checkLap(JSON.parse(text)); } catch { /* nonsense */ }
    if (!lap) return reply(422, { error: 'That lap cannot be right.' });
    records.claim(lap).then(async (won) => reply(200, { won, record: (await records.all())[lap.key] })).catch(failed);
  });
  return true;
}
