const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
for (const f of ['data', 'track', 'physics', 'lap', 'line', 'conditions', 'songs', 'music']) require(`../js/${f}.js`);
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

test('wet and dry records are kept apart, and time of day does not matter', () => {
  assert.notEqual(R.recordKey(R.TRACKS[0], CLEAR), R.trackKey(R.TRACKS[0]), 'laps with a flying start would be mixed in');
  assert.equal(R.recordKey(R.TRACKS[0], { time: 'night', weather: 'clear' }), R.recordKey(R.TRACKS[0], CLEAR));
  assert.notEqual(R.recordKey(R.TRACKS[0], RAIN), R.recordKey(R.TRACKS[0], CLEAR));
});

test('every length and difficulty has a track, and ids are unique', () => {
  const cells = new Set(R.TRACKS.map((t) => `${t.difficulty} ${R.lengthClass(R.buildTrack(t))}`));
  for (const d of R.DIFFICULTIES) for (const l of R.LENGTHS) assert.ok(cells.has(`${d} ${l}`), `no ${d} ${l} track`);
  for (const list of [R.TRACKS, R.CARS]) assert.equal(new Set(list.map((x) => x.id)).size, list.length);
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
  for (let i = 0; i < 600; i++) m.drive(0, 1 / 60); const slow = fake.volume;
  for (let i = 0; i < 600; i++) m.drive(1, 1 / 60); assert.ok(slow < 0.4 && fake.volume > 0.98, `${slow} to ${fake.volume}`);
  for (let i = 0; i < 600; i++) m.drive(0, 1 / 60); m.setFollow(false); assert.equal(fake.volume, 1); assert.equal(saved.follow, false);
  on.error(); assert.equal(m.current, 2); on.error(); on.error(); assert.equal(m.playing, false); assert.match(m.problem, /Can't play/);
  assert.equal(R.createMusic(['A_one.mp3', 'B two.mp3'], saved = { song: 'B two.mp3' }, () => {}, { ...fake }).current, 1);
  R.createMusic([], {}, () => {}, { ...fake }).play();
});
