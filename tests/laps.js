// Drives every car round every track of one difficulty, dry and wet. One test file per difficulty, so they run side by side.
const test = require('node:test');
const assert = require('node:assert/strict');
for (const f of ['data', 'track', 'physics', 'lap', 'leaderboard', 'line', 'conditions']) require(`../js/${f}.js`);
require('./bot.js');
const R = globalThis.RushIT;
const DT = 1 / 120, RAIN = { time: 'day', weather: 'rain' };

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

module.exports = { botLaps, checkTracks(difficulty) {
for (const def of R.TRACKS.filter((t) => t.difficulty === difficulty)) {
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

  test(`${def.name} in the rain: the line advice still works and laps are slower`, (t) => {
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
}
} };
