// Play counts: the right things once each, nothing personal, and never in the way of the game.
const test = require('node:test');
const assert = require('node:assert/strict');
require('../js/analytics.js');
const R = globalThis.RushIT, RACE = { track: { id: 'canyon', name: 'Canyon Run' }, car: { id: 'pilot', name: 'Pilot' }, multi: false, phone: false };

function setup({ disk = new Map(), day = 'Mon', loaded = true, skip = false, count } = {}) {
  const got = [], on = {}, jobs = [], s = { day, loaded, skip, got, on, disk, run() { while (jobs.length) jobs.shift()(); } };
  s.a = R.createAnalytics({ storage: { getItem: (k) => disk.get(k) ?? null, setItem: (k, v) => disk.set(k, v) }, script: { addEventListener: (k, f) => { on[k] = f; } }, today: () => s.day, later: (f) => jobs.push(f),
    counter: () => (s.loaded ? { filter: () => s.skip, count: count || ((e) => got.push(e.path)) } : undefined) });
  return s;
}
test('play counts: new and returning players, each thing once a visit', () => {
  let s = setup(); s.a.race(RACE); s.a.lap(); s.a.lap(); s.a.race(RACE); s.run();
  assert.deepEqual(s.got, ['first-race', 'race-today', 'track-canyon', 'car-pilot', 'on-computer', 'lap']);
  s = setup({ disk: s.disk }); s.a.race({ ...RACE, multi: true, phone: true }); s.run(); assert.deepEqual(s.got, ['multiplayer-race', 'track-canyon', 'car-pilot', 'on-phone']);
  s = setup({ disk: s.disk, day: 'Tue' }); s.a.race(RACE); s.run(); assert.equal(s.got[0], 'race-today');
});
test('play counts: wait for the script, respect opting out, and survive blockers', () => {
  let s = setup({ loaded: false }); s.a.race(RACE); assert.equal(s.got.length, 0); s.loaded = true; s.on.load(); s.run(); assert.equal(s.got.length, 5);
  s = setup({ skip: true }); s.a.race(RACE); s.run(); assert.equal(s.got.length, 0);
  s = setup({ loaded: false }); s.a.race(RACE); s.on.error(); s.a.lap(); s.loaded = true; s.on.load(); s.run(); assert.equal(s.got.length, 0);
  s = setup({ count() { throw new Error('no'); } }); s.a.race(RACE); s.run();
  const none = R.createAnalytics({ storage: { getItem() { throw new Error('blocked'); } }, script: null }); none.race(RACE); none.lap();
});
