const test = require('node:test');
const assert = require('node:assert/strict');
for (const f of ['data', 'track', 'physics', 'lap', 'leaderboard', 'line', 'ghost', 'stats']) require(`../js/${f}.js`);
require('./bot.js');
const R = globalThis.RushIT;
const DT = 1 / 120;
const IDLE = { throttle: 0, brake: 0, steer: 0, handbrake: false };

function botLaps(track, spec, laps, { maxSeconds = 400, drive = (car) => R.botInput(car, track), onStep } = {}) {
  const car = R.createCar(spec, track);
  const timer = R.createLapTimer(track.length, car.near.s);
  const events = [];
  let off = 0, drift = 0;
  for (let i = 0; i < maxSeconds / DT && timer.laps.length < laps; i++) {
    R.stepCar(car, drive(car), track, DT);
    if (car.offRoad) off++;
    if (car.drifting) drift++;
    const e = R.updateLap(timer, car.near.s, i * DT * 1000, (i + 1) * DT * 1000);
    if (e) events.push(e.type);
    if (onStep) onStep(car, timer, e, (i + 1) * DT * 1000);
  }
  return { laps: timer.laps, events, offSeconds: off * DT, driftSeconds: drift * DT };
}

for (const def of R.TRACKS) {
  const track = R.buildTrack(def);

  test(`${def.name}: corners fit and the road never overlaps itself`, () => {
    const f = track.fillets;
    f.forEach((a, i) => {
      const b = f[(i + 1) % f.length], p = def.corners[i], q = def.corners[(i + 1) % f.length];
      assert.ok(a.cut + b.cut <= Math.hypot(q[0] - p[0], q[1] - p[1]), `corner ${i} too close to next`);
      assert.ok(a.r > track.halfWidth, `corner ${i} tighter than the road`);
    });
    for (const a of track.points) for (const b of track.points) {
      const ds = Math.abs(a.s - b.s), along = Math.min(ds, track.length - ds);
      if (along > def.width * 3) {
        const gap = Math.hypot(a.x - b.x, a.y - b.y);
        if (gap <= def.width + 30) assert.fail(`legs touch near ${Math.round(a.x)},${Math.round(a.y)}`);
      }
    }
  });

  const line = R.buildLine(track);

  test(`${def.name}: every car can lap it, and the fastest line is on the road and quicker`, (t) => {
    t.diagnostic(`${Math.round(track.length / 10)} m, ${track.corners.length} corners`);
    for (const p of line) assert.ok(R.nearest(track, p.x, p.y).dist < track.halfWidth - 15);
    for (const spec of R.CARS) {
      const profile = R.speedProfile(line, spec);
      const middle = botLaps(track, spec, 1), fast = botLaps(track, spec, 2, { drive: (car) => R.lineBot(car, line, profile) });
      t.diagnostic(`${spec.name}: middle ${R.formatTime(middle.laps[0])}, line ${R.formatTime(fast.laps[1])}, predicted ${R.formatTime(profile.total)}, off-road ${fast.offSeconds.toFixed(1)}s`);
      assert.deepEqual(middle.events, ['start', 'lap']);
      assert.deepEqual(fast.events, ['start', 'lap', 'lap']);
      assert.ok(fast.laps[1] < middle.laps[0], `${spec.name}: line is not quicker`);
      assert.equal(fast.driftSeconds, 0, `${spec.name}: plain cornering counts as drifting`);
      assert.ok(fast.offSeconds < 2, `${spec.name}: advice runs it off the road`);
      assert.ok(Math.abs(fast.laps[1] / profile.total - 1) < 0.1, `${spec.name}: prediction is off`);
    }
  });
}

test('quick nearest search agrees with a full search all the way round', () => {
  const track = R.buildTrack(R.TRACKS[2]);
  botLaps(track, R.CARS[0], 1, { onStep: (car) => {
    assert.ok(Math.abs(car.near.dist - R.nearest(track, car.x, car.y).dist) < 1e-6);
  } });
});

test('ghost: replays the recorded lap, keeps only the best, survives storage trouble', () => {
  const track = R.buildTrack(R.TRACKS[0]), rec = R.createRecorder(), seen = [];
  let ghost = null;
  botLaps(track, R.CARS[0], 1, { onStep: (car, timer, e, now) => {
    if (e && e.type === 'start') rec.restart();
    if (e && e.type === 'lap') { ghost = rec.finish(e.ms, 'pilot', {}); return; }
    if (timer.startedAt === null || ghost) return;
    rec.add(now - timer.startedAt, car); seen.push([now - timer.startedAt, car.x, car.y, car.near.s]);
  } });
  for (const [ms, x, y, s] of seen.slice(0, -12)) {
    const g = R.ghostAt(ghost, ms);
    assert.ok(Math.hypot(g.x - x, g.y - y) < 12, `ghost is ${Math.hypot(g.x - x, g.y - y)} away at ${ms}`);
    assert.ok(Math.abs(R.ghostTimeAt(ghost, s) - ms) < 60);
  }
  assert.equal(R.ghostAt(ghost, ghost.ms + 500), null);
  const size = JSON.stringify(ghost).length;
  assert.ok(size < 80000, `ghost takes ${size} bytes`);

  const files = {}, disk = { getItem: (k) => files[k] ?? null, setItem(k, v) { files[k] = v; } };
  const store = R.createGhostStore(disk);
  assert.equal(store.save('t', 'Ann', ghost), true);
  assert.equal(store.save('t', 'Ann', { ...ghost, ms: ghost.ms + 1 }), false);
  assert.equal(R.createGhostStore(disk).load('t', 'Ann').ms, ghost.ms);
  assert.equal(store.load('t', 'Bo'), null);
  files['rushit.ghost.v1.t.Bad'] = '{"ms":1';
  assert.equal(store.load('t', 'Bad'), null);
  const full = R.createGhostStore({ getItem: () => null, setItem() { throw new Error('full'); } });
  assert.equal(full.save('t', 'Ann', ghost), true);
  assert.equal(full.load('t', 'Ann').ms, ghost.ms);
});

test('session stats: averages, and the corner the driver botches is the trickiest', () => {
  const track = R.buildTrack(R.TRACKS[1]), line = R.buildLine(track), profile = R.speedProfile(line, R.CARS[0]);
  const ses = R.createSession(track, profile), bad = ses.zones[8];
  const run = botLaps(track, R.CARS[0], 2, {
    drive: (car) => { // crawls through one corner
      const input = R.lineBot(car, line, profile), s = car.near.s;
      return s > bad.from && s < bad.to && car.speed > 90 ? { ...input, throttle: 0, brake: 1 } : input;
    },
    onStep: (car, timer, e) => { R.stepSession(ses, car, DT); if (e && e.type === 'lap') ses.laps.push(e.ms); },
  });
  const sum = R.summarise(ses);
  assert.equal(sum.average, (run.laps[0] + run.laps[1]) / 2);
  assert.equal(sum.best, Math.min(...run.laps));
  assert.equal(sum.tricky[0].number, 9);
  assert.equal(sum.tricky[0].passes, 2);
  assert.ok(sum.tricky[0].lost > 1);
  assert.equal(R.summarise(R.createSession(track, profile)).average, null);
});

test('car stats change behaviour', () => {
  const straight = { ...R.buildTrack(R.TRACKS[0]), limit: 1e9, halfWidth: 1e9 };
  const measure = (spec) => {
    const car = R.createCar(spec, straight);
    let to300 = 0, stop = 0;
    while (car.speed < 300) { R.stepCar(car, { ...IDLE, throttle: 1 }, straight, DT); to300 += DT; }
    for (let i = 0; i < 1500; i++) R.stepCar(car, { ...IDLE, throttle: 1 }, straight, DT);
    const top = car.speed;
    while (car.speed > 0) { R.stepCar(car, { ...IDLE, brake: 1 }, straight, DT); stop += DT; }
    return { to300, top, brakeRate: top / stop };
  };
  const m = Object.fromEntries(R.CARS.map((c) => [c.id, measure(c)]));
  assert.ok(m.jackrabbit.to300 < m.pilot.to300);
  assert.ok(m.longhaul.top > m.pilot.top);
  assert.ok(m.brawler.to300 < m.slipstream.to300);
  assert.ok(m.needle.brakeRate > m.longhaul.brakeRate);
});

test('nitro raises speed, runs out, and refills by drifting', () => {
  const open = { ...R.buildTrack(R.TRACKS[0]), limit: 1e9, halfWidth: 1e9 };
  const car = R.createCar(R.CARS[0], open);
  const run = (seconds, input) => { for (let i = 0; i < seconds / DT; i++) R.stepCar(car, { ...IDLE, ...input }, open, DT); };
  run(15, { throttle: 1 });
  const plain = car.speed;
  car.nitro = 1;
  run(2, { throttle: 1, nitro: true });
  assert.ok(car.boosting && car.speed > plain * 1.08);
  run(1.5, { throttle: 1, nitro: true });
  assert.equal(car.nitro < 0.1, true);
  car.nitro = 0;
  run(1.5, { throttle: 1, steer: 1, handbrake: true });
  assert.ok(car.nitro > 0.15, `drift refilled only ${car.nitro}`);
});

test('a held drift settles at a steady angle in every car', () => {
  const open = { ...R.buildTrack(R.TRACKS[0]), limit: 1e9, halfWidth: 1e9 };
  for (const spec of R.CARS) for (const steer of [-1, 1]) {
    const car = R.createCar(spec, open);
    for (let i = 0; i < 4 / DT; i++) R.stepCar(car, { ...IDLE, throttle: 1 }, open, DT);
    let widest = 0, drifting = 0;
    for (let i = 0; i < 2 / DT; i++) {
      R.stepCar(car, { ...IDLE, throttle: 1, steer, handbrake: true }, open, DT);
      widest = Math.max(widest, Math.abs(Math.atan2(car.slip, car.speed)) * 180 / Math.PI);
      if (car.drifting) drifting += DT;
    }
    assert.ok(widest > 18 && widest < 45, `${spec.name} reached ${widest.toFixed(0)} degrees`);
    assert.ok(drifting > 1.2, `${spec.name} drifted only ${drifting.toFixed(1)}s`);
  }
});

test('off-road is slower and the fence contains the car', () => {
  const track = R.buildTrack(R.TRACKS[0]);
  const car = R.createCar(R.CARS[0], track);
  let max = 0;
  for (let i = 0; i < 120 * 30; i++) {
    R.stepCar(car, { ...IDLE, throttle: 1 }, track, DT);
    max = Math.max(max, car.near.dist);
  }
  assert.ok(max <= track.limit);
  assert.ok(car.offRoad && car.speed < 330);
});

test('the rally truck keeps more speed off the road than the open-wheel racer', () => {
  const track = R.buildTrack(R.TRACKS[0]), grass = { ...track, halfWidth: 0, limit: 1e9 };
  const flatOut = (id) => {
    const car = R.createCar(R.CARS.find((c) => c.id === id), grass);
    for (let i = 0; i < 8 / DT; i++) R.stepCar(car, { ...IDLE, throttle: 1 }, grass, DT);
    return car.speed;
  };
  assert.ok(flatOut('dune') > flatOut('slipstream') * 1.8);
});

test('lap timer: interpolates the line, rejects cuts and reversing over the line', () => {
  const L = 2400;
  let t = R.createLapTimer(L, 2390);
  assert.equal(R.updateLap(t, 10, 0, 10).type, 'start'); // crossed at 5 ms
  for (let s = 60; s < L; s += 50) assert.equal(R.updateLap(t, s, 0, 0), null);
  assert.deepEqual(R.updateLap(t, 40, 1000, 1010), { type: 'lap', ms: 1000 - 5 + 5 });

  t = R.createLapTimer(L, 2390);
  R.updateLap(t, 10, 0, 10);
  R.updateLap(t, 300, 10, 20);
  R.updateLap(t, 1900, 20, 30); // jumped across the infield
  for (let s = 1950; s < L; s += 50) R.updateLap(t, s, 30, 40);
  assert.equal(R.updateLap(t, 5, 40, 50).type, 'cut');

  R.updateLap(t, 2390, 50, 60); // backs over the line
  assert.equal(R.updateLap(t, 5, 60, 70).type, 'cut');
  assert.equal(t.laps.length, 0);
});

test('leaderboard: sorts, keeps personal bests, persists, caps at ten, survives bad data', () => {
  const mem = { v: null, getItem() { return this.v; }, setItem(_, v) { this.v = v; } };
  const b = R.createLeaderboard(mem);
  assert.equal(b.add('a', { name: 'Ann', car: 'Pilot', ms: 5000 }), 1);
  assert.equal(b.add('a', { name: 'Bo', car: 'Pilot', ms: 4000 }), 1);
  assert.equal(b.add('a', { name: 'Ann', car: 'Pilot', ms: 6000 }), null);
  assert.equal(b.add('a', { name: 'Ann', car: 'Pilot', ms: 3000 }), 1);
  assert.deepEqual(R.createLeaderboard(mem).list('a').map((r) => r.ms), [3000, 4000]);
  assert.deepEqual(b.list('other'), []);
  for (let i = 0; i < 15; i++) b.add('a', { name: 'P' + i, car: 'Pilot', ms: 7000 + i });
  assert.equal(b.list('a').length, 10);
  assert.equal(b.add('a', { name: 'Slow', car: 'Pilot', ms: 99999 }), null);
  mem.v = '{broken';
  assert.deepEqual(R.createLeaderboard(mem).list('a'), []);
});

test('formatTime', () => {
  assert.equal(R.formatTime(83456), '1:23.456');
  assert.equal(R.formatTime(59999.7), '1:00.000');
});
