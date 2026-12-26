const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
for (const f of ['data', 'track', 'physics', 'lap', 'line', 'conditions', 'aero', 'songs', 'music']) require(`../js/${f}.js`);
require('./bot.js');
const R = globalThis.RushIT;
const DT = 1 / 120;
const RAIN = { time: 'day', weather: 'rain' }, CLEAR = { time: 'day', weather: 'clear' };

test('all four time and weather combinations give a complete, different look', () => {
  for (const { theme, name } of R.TRACKS) {
    const seen = new Set();
    for (const [time] of R.TIMES) for (const [weather] of R.WEATHERS) {
      const look = R.lookFor(theme, { time, weather });
      for (const k of ['skyTop', 'horizon', 'sun', 'ground', 'road']) assert.match(look[k], /^#[0-9a-f]{6}$/, `${name} ${time} ${weather} ${k}`);
      for (const k of ['light', 'ambient', 'sunHeight', 'sunAngle']) assert.ok(Number.isFinite(look[k]), `${name} ${k}`);
      assert.equal(look.lamps, time === 'night'); assert.equal(look.rain, weather === 'rain');
      seen.add(look.skyTop + look.light);
    }
    assert.equal(seen.size, 4);
  }
});

test('rain: longer braking and wider slides in every car; clear weather changes nothing', () => {
  const open = { ...R.buildTrack(R.TRACKS[0]), limit: 1e9, halfWidth: 1e9 };
  const measure = (spec) => {
    const car = R.createCar(spec, open), go = (n, input) => { for (let i = 0; i < n; i++) R.stepCar(car, { throttle: 0, brake: 0, steer: 0, ...input }, open, DT); };
    while (car.speed < 450) go(1, { throttle: 1 });
    const x = car.x, y = car.y; while (car.speed > 5) go(1, { brake: 1 });
    const stop = Math.hypot(car.x - x, car.y - y);
    while (car.speed < 400) go(1, { throttle: 1 });
    let slip = 0; for (let i = 0; i < 90; i++) { go(1, { throttle: 1, steer: 1 }); slip = Math.max(slip, Math.abs(car.slip)); }
    return { stop, slip };
  };
  for (const spec of R.CARS) {
    assert.equal(R.specFor(spec, CLEAR), spec);
    const dry = measure(spec), wet = measure(R.specFor(spec, RAIN));
    assert.ok(wet.stop > dry.stop * 1.35, `${spec.name} stops in ${wet.stop / 10} m wet, ${dry.stop / 10} m dry`);
    assert.ok(wet.slip > dry.slip * 1.15, `${spec.name} slides ${wet.slip} wet, ${dry.slip} dry`);
  }
});

for (const def of R.TRACKS) test(`${def.name} in the rain: the line advice still works and laps are slower`, (t) => {
  const track = R.buildTrack(def), line = R.buildLine(track);
  const lap = (spec) => {
    const profile = R.speedProfile(line, spec), car = R.createCar(spec, track), timer = R.createLapTimer(track.length, car.near.s);
    let off = 0;
    for (let i = 0; i < 300 / DT && !timer.laps.length; i++) {
      R.stepCar(car, R.lineBot(car, line, profile), track, DT); if (car.offRoad) off += DT;
      R.updateLap(timer, car.near.s, i * DT * 1000, (i + 1) * DT * 1000);
    }
    return { ms: timer.laps[0], off };
  };
  for (const spec of R.CARS) {
    const dry = lap(spec), wet = lap(R.specFor(spec, RAIN));
    t.diagnostic(`${spec.name}: dry ${R.formatTime(dry.ms)}, wet ${R.formatTime(wet.ms)}, off ${wet.off.toFixed(1)}s`);
    assert.ok(wet.ms > dry.ms * 1.01); assert.ok(wet.off < 2, `${spec.name} runs off for ${wet.off}s`);
  }
});

test('wet and dry records are kept apart, and dry records keep their old key', () => {
  assert.equal(R.recordKey(R.TRACKS[0], CLEAR), R.trackKey(R.TRACKS[0]));
  assert.equal(R.recordKey(R.TRACKS[0], { time: 'night', weather: 'clear' }), R.trackKey(R.TRACKS[0]));
  assert.notEqual(R.recordKey(R.TRACKS[0], RAIN), R.recordKey(R.TRACKS[0], CLEAR));
});

const box = (x0, x1, y0, y1, z) => { // triangles of a box from -z to z
  const v = [x0, x1].flatMap((x) => [y0, y1].flatMap((y) => [-z, z].map((q) => [x, y, q]))), out = [];
  for (const [a, b, c, d] of [[0, 1, 3, 2], [4, 5, 7, 6], [0, 1, 5, 4], [2, 3, 7, 6], [0, 2, 6, 4], [1, 3, 7, 5]]) out.push(v[a], v[b], v[c], v[a], v[c], v[d]);
  return out.flat();
};
const GRID = { nx: 70, ny: 20, nz: 16, h: 0.18, front: 5 };
const flow = (tris, steps = 90) => { const a = R.createAirflow(R.voxelise(new Float32Array(tris), GRID), GRID); for (let i = 0; i < steps; i++) a.step(); return a; };

test('airflow: empty tunnel stays undisturbed', () => {
  const a = flow([], 20), f = a.forces(), v = a.velocity(0, 1, 0.5, {});
  assert.ok(Math.abs(v.x + 1) < 1e-3 && Math.abs(v.y) < 1e-3); assert.ok(Math.abs(f.drag) < 1e-6);
});

test('airflow: a block has high pressure in front, fast air over it, a slow wake, and a slope drags less', () => {
  const a = flow(box(-2, 2, 0.2, 1.3, 0.9)), v = {};
  assert.ok(a.blocked(0, 0.8, 0)); assert.ok(!a.blocked(0, 1.9, 0));
  assert.ok(a.pressure(2.2, 0.8, 0) > 0.5, `front ${a.pressure(2.2, 0.8, 0)}`);
  assert.ok(a.pressure(1.6, 1.5, 0) < -0.1, `roof edge ${a.pressure(1.6, 1.5, 0)}`);
  assert.ok(-a.velocity(1, 2.4, 0, v).x > 1.05); assert.ok(-a.velocity(-2.6, 0.7, 0, v).x < 0.5);
  assert.ok(a.leak() < 0.08, `air is not conserved: ${a.leak()}`);
  const wedge = []; for (let i = 0; i < 12; i++) wedge.push(...box(-2 + i * 0.36, -2 + (i + 1) * 0.36 , 0.2, i < 6 ? 0.35 + i * 0.17 : 1.3 - (i - 6) * 0.17, 0.9));
  assert.ok(flow(wedge).forces().drag < a.forces().drag * 0.75);
  const left = a.velocity(0, 0.7, -1.3, {}), right = a.velocity(0, 0.7, 1.3, {});
  assert.ok(Math.abs(left.z + right.z) < 1e-6 && Math.abs(left.x - right.x) < 1e-6);
});

test('the song list matches the songs folder', () => {
  const files = fs.readdirSync(path.join(__dirname, '../songs')).filter((f) => /\.(mp3|ogg|wav|m4a|flac)$/i.test(f)).sort();
  assert.deepEqual([...R.SONGS].sort(), files, 'run: npm run songs');
});

test('music player: order, wrap-around, volume, memory, and broken files', () => {
  const on = {}, fake = { paused: true, addEventListener(n, f) { on[n] = f; }, play() { this.paused = false; return Promise.resolve(); }, pause() { this.paused = true; } };
  let saved = null;
  const m = R.createMusic(['A_one.mp3', 'B two.mp3', "C'3.mp3"], { playing: false }, (s) => { saved = s; }, fake);
  assert.deepEqual(m.songs.map((s) => s.title), ['A one', 'B two', "C'3"]);
  m.resume(); assert.equal(fake.paused, true);
  m.previous(); assert.equal(m.current, 2); assert.equal(fake.paused, true);
  m.toggle(); assert.equal(fake.paused, false); on.ended(); assert.equal(m.current, 0);
  m.choose(1); assert.equal(fake.src, 'songs/B%20two.mp3'); assert.equal(saved.song, 'B two.mp3');
  m.setMuted(true); assert.equal(fake.muted, true); m.setVolume(100); assert.equal(fake.muted, false); assert.equal(fake.volume, 1);
  on.error(); assert.equal(m.current, 2); on.error(); on.error(); assert.equal(m.playing, false); assert.match(m.problem, /Can't play/);
  assert.equal(R.createMusic(['A_one.mp3', 'B two.mp3'], saved = { song: 'B two.mp3' }, () => {}, { ...fake }).current, 1);
  R.createMusic([], {}, () => {}, { ...fake }).play();
});
