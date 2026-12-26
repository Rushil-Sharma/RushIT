// Standing starts, touch steering, roadside buildings and the server for phones.
const test = require('node:test');
const assert = require('node:assert/strict');
const { X509Certificate } = require('node:crypto');
const http = require('node:http');
for (const f of ['ghost', 'stats', 'touch', 'roadside3d']) require(`../js/${f}.js`);
require('./laps.js');
const R = globalThis.RushIT;
const DT = 1 / 120;

test('standing start: the clock runs from green, so a run-up only costs time', () => {
  const track = R.buildTrack(R.TRACKS[0]), line = R.buildLine(track), spec = R.CARS[0], profile = R.speedProfile(line, spec);
  const lap = (backUp) => {
    const car = R.createCar(spec, track), timer = R.createLapTimer(track.length, car.near.s, true), rec = R.createRecorder(), types = [];
    let ms = 0;
    for (; ms < 300000 && !timer.laps.length; ms += DT * 1000) {
      R.stepCar(car, ms < backUp ? { throttle: 0, brake: 1, steer: 0 } : R.lineBot(car, line, profile), track, DT);
      const e = R.updateLap(timer, car.near.s, ms, ms + DT * 1000); if (e) types.push(e.type);
      if (!timer.laps.length) rec.add(ms + DT * 1000, car, R.lapProgress(timer, car.near.s));
    }
    assert.deepEqual(types, ['start', 'lap']);
    return { ms: timer.laps[0], ghost: rec.finish(timer.laps[0], spec.id, {}) };
  };
  const a = lap(0), b = lap(3000);
  assert.ok(b.ms > a.ms + 1000, `run-up ${b.ms}, straight away ${a.ms}`);
  assert.ok(Math.abs((profile.grid.at(-1)) / a.ms - 1) < 0.1, `ideal ${profile.grid.at(-1)}, driven ${a.ms}`);
  assert.ok(R.ghostTimeAt(a.ghost, -80) < 1200 && R.ghostTimeAt(a.ghost, -80) >= 0);
  assert.ok(Math.abs(R.ghostTimeAt(a.ghost, track.length / 2) - a.ms / 2) < a.ms * 0.2);
  for (let s = 0, last = -1; s < track.length; s += 200) { const t = R.ghostTimeAt(a.ghost, s); assert.ok(t >= last); last = t; }
});

test('touch controls: phones and tablets only', () => {
  const is = (userAgent, maxTouchPoints, ...queries) => R.isHandheld({ userAgent, maxTouchPoints }, (q) => queries.includes(q));
  const fine = '(any-pointer: fine)', coarse = '(pointer: coarse)', windows = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140';
  assert.equal(is(windows, 0, fine), false);
  assert.equal(is(windows, 10, fine), false, 'laptop with a touch screen');
  assert.equal(is(windows, 10, fine, coarse), false, 'the same after a touch');
  assert.equal(is('Mozilla/5.0 (Macintosh; Intel Mac OS X)', 0, fine), false);
  assert.equal(is('Mozilla/5.0 (Macintosh; Intel Mac OS X)', 5, coarse), true, 'iPad');
  assert.equal(is('Mozilla/5.0 (Linux; Android 9) Mobile', 5, coarse), true);
  assert.equal(is('Mozilla/5.0 (X11; Linux x86_64)', 5, coarse), true, 'Android tablet asking for desktop sites');
});

test('tilt: lowering the right side steers right whichever way the phone is held', () => {
  const near = (a, b) => assert.ok(Math.abs(a - b) < 0.5, `${a} is not ${b}`);
  near(R.tiltOf(0, 20, 0), 20); near(R.tiltOf(0, -20, 0), -20);  // portrait, flat
  near(R.tiltOf(20, 0, 90), 20); near(R.tiltOf(-20, 0, 90), -20); // top of the phone to the left
  near(R.tiltOf(-20, 0, 270), 20); near(R.tiltOf(0, -60, 90), 0); // top to the right; leaning back does not steer
  assert.equal(R.tiltSteer(1), 0); assert.equal(R.tiltSteer(40), 1); assert.equal(R.tiltSteer(-40), -1); assert.ok(R.tiltSteer(10) > 0.2);
});

test('roadside: every track gets buildings, never on the road or into each other', (t) => {
  let seed = 7; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (const def of R.TRACKS) {
    const track = R.buildTrack(def), spots = [];
    for (const few of [false, true]) {
      const plan = R.planRoadside(track, { rnd, height: () => 0, few }), all = [...plan.sites, ...plan.cars];
      assert.ok(plan.sites.length >= 4 && plan.cars.length >= 3, `${def.name}: ${plan.sites.length} buildings, ${plan.cars.length} cars`);
      spots.push(plan.sites.length, plan.sites[0].x);
      const corners = (o) => [[-1, 0], [1, 0], [1, 1], [-1, 1], [0, 0], [0, 1], [0, 0.5]].map(([a, b]) => [o.x + o.tx * a * o.w * 5 + o.nx * b * o.d * 10, o.y + o.ty * a * o.w * 5 + o.ny * b * o.d * 10]);
      all.forEach((o, i) => corners(o).forEach(([x, y]) => {
        assert.ok(R.nearest(track, x, y).dist > track.limit + 15, `${def.name}: ${o.kind || 'car'} too close to the road`);
        all.forEach((other, j) => { if (i === j) return; const u = (x - other.x) * other.tx + (y - other.y) * other.ty, v = (x - other.x) * other.nx + (y - other.y) * other.ny; assert.ok(Math.abs(u) > other.w * 5 || v < 0 || v > other.d * 10, `${def.name}: overlap`); });
      }));
    }
    t.diagnostic(`${def.name}: ${spots[0]} buildings, ${spots[2]} in light mode`);
  }
});

test('phone server: serves the game and song pieces, nothing else, with a valid certificate', async () => {
  const { handle, certificate } = await import('../tools/serve.mjs');
  const server = http.createServer(handle); await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const get = (path, headers) => new Promise((ok) => http.get({ port: server.address().port, host: '127.0.0.1', path, headers }, (res) => { let n = 0; res.on('data', (d) => { n += d.length; }).on('end', () => ok({ code: res.statusCode, n, type: res.headers['content-type'] })); }));
  assert.equal((await get('/')).code, 200); assert.match((await get('/js/main.js')).type, /javascript/);
  for (const path of ['/package.json', '/.git/config', '/js/../package.json', '/songs/..%2fpackage.json', '/%', '/tests/bot.js', '/js/']) assert.equal((await get(path)).code, 404, path);
  const piece = await get(`/songs/${encodeURIComponent(require('node:fs').readdirSync(`${__dirname}/../songs`).find((f) => f.endsWith('.mp3')))}`, { Range: 'bytes=100-199' });
  assert.deepEqual([piece.code, piece.n], [206, 100]);
  server.close();
  const cert = new X509Certificate(certificate(['192.168.1.20']).cert);
  assert.equal(cert.checkIP('192.168.1.20'), '192.168.1.20'); assert.ok(cert.verify(cert.publicKey));
});
