// Shared track records: kept for good, only ever beaten, and never lost to a bad connection.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), http = require('node:http');
require('./laps.js');
for (const f of ['online', 'records']) require(`../js/${f}.js`);
const R = globalThis.RushIT, load = import('../tools/records.mjs');
const KEY = R.recordKey(R.TRACKS[0], { weather: 'clear' }), track = R.TRACKS[0].id;

async function github(t) { // a pretend GitHub that keeps one file
  const { githubStore } = await load, repo = { text: null, sha: 0, log: [], down: false, before: null };
  const get = async (url, o) => {
    assert.equal(url, 'https://api.github.com/repos/a/b/contents/records.json'); assert.equal(o.headers.Authorization, 'Bearer secret');
    if (repo.down) throw new Error('no connection');
    if (o.method !== 'PUT') return repo.text === null ? new Response('{}', { status: 404 }) : Response.json({ sha: String(repo.sha), content: Buffer.from(repo.text).toString('base64').replace(/(.{60})/g, '$1\n') });
    const hook = repo.before; repo.before = null; hook?.();
    const b = JSON.parse(o.body); if (repo.text !== null && b.sha !== String(repo.sha)) return new Response('{}', { status: b.sha ? 409 : 422 });
    repo.text = Buffer.from(b.content, 'base64').toString(); repo.sha++; repo.log.push(b.message); return Response.json({});
  };
  return { repo, store: githubStore({ repo: 'a/b', token: 'secret', get }) };
}
const lap = (ms, name = 'Zoë 車') => ({ key: KEY, entry: { name, car: 'pilot', ms } });

test('records: only faster laps replace one, and a restarted server still has them', async () => {
  const { createRecords } = await load, { repo, store } = await github(); let r = createRecords(store);
  assert.deepEqual(await r.all(), {});
  assert.deepEqual(await Promise.all([r.claim(lap(60000)), r.claim(lap(59000, 'Bo')), r.claim(lap(59500, 'Cy')), r.claim(lap(59000, 'Di'))]), [true, true, false, false]);
  r = createRecords(store); const kept = (await r.all())[KEY]; assert.equal(kept.name, 'Bo'); assert.equal(kept.ms, 59000); assert.ok(kept.date);
  assert.equal(repo.log.length, 2, 'slower laps save nothing');
});

test('records: edits made by hand and saves by others survive; a broken file is never overwritten', async () => {
  const { createRecords } = await load, { repo, store } = await github(), r = createRecords(store); await r.claim(lap(60000));
  repo.before = () => { repo.text = JSON.stringify({ other: { name: 'X', car: 'pilot', ms: 1 } }); repo.sha++; }; // someone saved in between, and removed ours
  assert.equal(await r.claim(lap(59000)), true); assert.deepEqual(Object.keys(JSON.parse(repo.text)), ['other', KEY]);
  repo.text = '{"half'; await assert.rejects(r.claim(lap(50000))); assert.equal(repo.text, '{"half');
  repo.down = true; await assert.rejects(r.claim(lap(50000))); assert.equal((await r.all())[KEY].ms, 59000, 'still shows the last known ones');
});

test('records: impossible laps and floods are refused; every bot lap is accepted', async () => {
  const { checkLap, createRecords } = await load, ok = { track, weather: 'clear', car: 'pilot', name: ' A\u202eb ', ms: 90000.1234 };
  assert.deepEqual(checkLap(ok), { key: KEY, entry: { name: 'Ab', car: 'pilot', ms: 90000.123 } });
  for (const bad of [{ ms: 9000 }, { ms: '90000' }, { ms: 1e9 }, { ms: NaN }, { track: 'x' }, { car: '__proto__' }, { weather: 'snow' }]) assert.equal(checkLap({ ...ok, ...bad }), null, JSON.stringify(bad));
  assert.equal(checkLap(null), null);
  let clock = 0; const { store } = await github(), r = createRecords(store, { now: () => clock });
  for (let i = 0; i < 60; i++) await r.claim(lap(90000 - i)); await assert.rejects(r.claim(lap(80000)), { busy: true });
  clock = 3700000; assert.equal(await r.claim(lap(80000)), true);
});

test('records: kept in a file for npm start', async (t) => {
  const { createRecords, fileStore, storeFor } = await load, dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rec-')), file = path.join(dir, 'records.json'); t.after(() => fs.rmSync(dir, { recursive: true }));
  await createRecords(fileStore(file)).claim(lap(60000)); assert.equal((await createRecords(fileStore(file)).all())[KEY].name, 'Zoë 車');
  assert.equal(storeFor({ ONLINE: '1' }), null, 'online without a home for them, nothing pretends to be saved');
});

test('records: the server has all the code it needs on its own', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rec-')), file = path.join(dir, 'records.json'); t.after(() => fs.rmSync(dir, { recursive: true }));
  const code = `import(process.argv[1]).then(async (m) => { const won = await m.createRecords(m.fileStore(process.argv[2])).claim(m.checkLap({ track: '${track}', weather: 'rain', car: 'pilot', name: 'Ann', ms: 200000 })); console.log(won); })`;
  const run = require('node:child_process').spawnSync(process.execPath, ['-e', code, require('node:url').pathToFileURL(path.join(__dirname, '../tools/records.mjs')).href, file], { encoding: 'utf8' });
  assert.equal(run.stdout.trim(), 'true', run.stderr); assert.match(fs.readFileSync(file, 'utf8'), /Ann/);
});

test('records: game to server and back, over the network', async (t) => {
  const { createRecords, answer } = await load, { repo, store } = await github(), records = createRecords(store), server = http.createServer((q, s) => { if (!answer(records, ['https://game.example'], q, s)) s.writeHead(404).end(); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r)); t.after(() => { server.closeAllConnections(); server.close(); });
  const base = `http://127.0.0.1:${server.address().port}`, disk = new Map(), storage = { getItem: (k) => disk.get(k) ?? null, setItem: (k, v) => disk.set(k, v) };
  const from = (Origin) => (u, o = {}) => fetch(u, { ...o, headers: { Origin } }), jobs = [], board = R.createLeaderboard({ getItem: () => null, setItem() {} });
  const device = (get = from('https://game.example')) => R.createRecords({ storage, board, server: { url: base.replace('http', 'ws') + '/play' }, onChange() {}, get, later: (f) => jobs.push(f) });
  board.add(KEY, { name: 'Ann', car: 'Pilot', ms: 88000 }); board.add(R.recordKey(R.TRACKS[1], { weather: 'rain' }), { name: 'Cheat', car: 'Pilot', ms: 900 });
  repo.down = true; let d = device(); assert.deepEqual(await d.sync(), []); assert.equal(d.best(KEY), null); assert.equal(jobs.length, 1, 'tries again');
  repo.down = false; assert.deepEqual(await d.sync(), [KEY], 'the lap was not lost'); assert.equal(d.best(KEY).name, 'Ann'); assert.equal(Object.keys(JSON.parse(repo.text)).length, 1);
  assert.deepEqual(await d.sync(), [], 'sent once');
  d = device(async () => { throw new Error('offline'); }); assert.equal(d.best(KEY).ms, 88000, 'last known record shows at once'); await d.sync(); assert.equal(d.best(KEY).ms, 88000);
  const post = (origin, body) => from(origin)(`${base}/record`, { method: 'POST', body }).then((r) => r.status);
  assert.equal(await post('https://elsewhere.example', '{}'), 403); assert.equal(await post('https://game.example', 'x'), 422); assert.equal(await post('https://game.example', '['.repeat(900)), 422);
  const r = await from('https://game.example')(`${base}/records`); assert.equal(r.headers.get('access-control-allow-origin'), 'https://game.example');
  const none = R.createRecords({ storage, board, server: null, onChange() {}, get() { throw new Error('must not be called'); } }); assert.deepEqual(await none.sync(), []); assert.equal(none.best(KEY), null);
});
