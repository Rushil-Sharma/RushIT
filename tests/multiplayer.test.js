// Rooms, the shared start, finishing order, dropouts, and drawing cars from late messages.
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
require('./laps.js');
require('../js/online.js');
require('../js/net.js');
const R = globalThis.RushIT;
const load = import('../tools/rooms.mjs');

async function table(names) { // a pretend server with a clock we turn by hand
  const { createRooms } = await load, clock = { t: 1000, jobs: [] };
  const later = (fn, ms) => { const j = { fn, at: clock.t + ms }; clock.jobs.push(j); return j; }, cancel = (j) => { clock.jobs = clock.jobs.filter((x) => x !== j); };
  const wait = (ms) => { clock.t += ms; for (const j of clock.jobs.filter((x) => x.at <= clock.t)) { cancel(j); j.fn(); } };
  const server = createRooms({ now: () => clock.t, later, cancel });
  const join = (name, code) => {
    const inbox = [], c = server.connect((m) => inbox.push(structuredClone(m)));
    const p = { inbox, say: (t, rest) => c.receive({ t, ...rest }), close: c.close, last: (t) => inbox.findLast((m) => m.t === t) };
    p.say(code ? 'join' : 'create', { code, me: { name, car: 'pilot', paint: { body: '#ff0000' } }, setup: { track: 'canyon', time: 'night', weather: 'rain', laps: 2 } });
    return p;
  };
  const host = join(names[0]), code = host.last('room').code, all = [host, ...names.slice(1).map((n) => join(n, code))];
  return { server, wait, join, code, all, clock, id: (p) => p.last('room').you,
    begin() { all.slice(1).forEach((p) => p.say('ready', { on: true })); host.say('start'); } };
}

test('rooms: codes, the host\'s choices, six at most, and a new host when the old one leaves', async () => {
  const t = await table(['Ann', 'Bo']), [ann, bo] = t.all;
  assert.match(t.code, /^[A-Z]{4}$/);
  assert.deepEqual(bo.last('room').setup, { track: 'canyon', time: 'night', weather: 'rain', laps: 2 });
  bo.say('setup', { setup: { track: 'meadow', laps: 5 } }); assert.equal(bo.last('room').setup.track, 'canyon', 'only the host may choose');
  assert.match(t.join('Cy', 'QQQQ1').last('error').text, /No room/);
  for (let i = 0; i < 4; i++) t.join('P' + i, t.code.toLowerCase());
  assert.equal(ann.last('room').players.length, 6); assert.match(t.join('Late', t.code).last('error').text, /full/);
  ann.close(); assert.equal(bo.last('room').host, t.id(bo));
  bo.say('setup', { setup: { track: 'meadow', laps: 99 } }); assert.deepEqual([bo.last('room').setup.track, bo.last('room').setup.laps], ['meadow', 5]);
});

test('rooms: nonsense from a player is cleaned or ignored', async () => {
  const t = await table(['Ann', 'Bo']), [ann, bo] = t.all;
  bo.say('me', { me: { name: '  x\u202e\n'.padEnd(90, 'y'), car: '../..', paint: { body: 'url(x)', rims: '#00ff00', extra: '#ffffff' } } });
  const p = ann.last('room').players[1]; assert.equal(p.name.length, 14); assert.equal(p.car, 'pilot'); assert.deepEqual(p.paint, { rims: '#00ff00' });
  for (const m of [null, 5, {}, { t: 'constructor' }, { t: '__proto__' }, { t: 'pos', p: 'x' }, { t: 'finish' }, { t: 'loaded' }, { t: 'me' }]) t.server.connect(() => {}).receive(m);
  ann.say('start'); assert.match(ann.last('error').text, /ready/);
});

test('public rooms are listed as they change, private ones never', async () => {
  const t = await table(['Ann', 'Bo']), [ann, bo] = t.all, inbox = [], c = t.server.connect((m) => inbox.push(structuredClone(m))), rooms = () => inbox.findLast((m) => m.t === 'list').rooms;
  c.receive({ t: 'look', on: true }); assert.deepEqual(rooms(), [], 'rooms are private unless asked');
  bo.say('open', { on: true }); t.wait(300); assert.equal(rooms().length, 0, 'only the host may open it');
  ann.say('open', { on: true }); t.wait(300); assert.equal(bo.last('room').open, true);
  assert.deepEqual(rooms(), [{ code: t.code, host: 'Ann', setup: { track: 'canyon', time: 'night', weather: 'rain', laps: 2 }, players: 2, max: 6, racing: false }]);
  t.begin(); t.wait(300); assert.equal(rooms()[0].racing, true);
  const seen = inbox.length; c.receive({ t: 'join', code: t.code, me: { name: 'Cy' } }); assert.equal(inbox.at(-1).t, 'room'); t.wait(300);
  assert.equal(inbox.slice(seen).filter((m) => m.t === 'list').length, 0, 'the list stops once in a room');
  const d = t.server.connect((m) => inbox.push(m)); d.receive({ t: 'look', on: true }); assert.equal(rooms()[0].players, 3);
  c.close(); ann.close(); bo.close(); t.wait(300); assert.equal(rooms().length, 0); d.close();
  t.join('Eve').say('open', { on: true }); assert.equal(t.clock.jobs.length, 0, 'nobody is looking');
});

test('which server a page uses', () => {
  const at = (page, server) => R.roomServer(new URL(page), server), far = 'https://rooms.example/';
  assert.equal(at('file:///C:/game/index.html', far), null); assert.equal(at('https://me.github.io/Game/', ''), null);
  assert.equal(at('https://me.github.io/Game/', far).url, 'wss://rooms.example/play'); assert.equal(at('https://me.github.io/Game/', far).remote, true);
  for (const p of ['http://localhost:8080/', 'http://192.168.1.4:8080/']) assert.equal(at(p, far).url, `ws://${new URL(p).host}/play`);
  assert.equal(at('https://rooms.example/', far).remote, false); assert.equal(at('https://other.example/', '').url, 'wss://other.example/play');
});

test('guessing codes is slowed down', async () => {
  const t = await table(['Ann']), inbox = [], c = t.server.connect((m) => inbox.push(m)), go = (code) => { c.receive({ t: 'join', code, me: {} }); return inbox.at(-1); };
  for (let i = 0; i < 8; i++) assert.match(go('QQQ' + i).text, /No room/);
  assert.match(go(t.code).text, /Too many/); t.wait(61000); assert.equal(go(t.code).t, 'room');
});

test('race: the host can start without players who are not ready; they sit out', async () => {
  const t = await table(['Ann', 'Bo', 'Cy']), [ann, bo, cy] = t.all; ann.say('start'); assert.match(ann.last('error').text, /one other/);
  bo.say('ready', { on: true }); ann.say('start');
  assert.deepEqual([...ann.last('load').grid].sort(), [t.id(ann), t.id(bo)].sort()); assert.equal(cy.last('load'), undefined);
  assert.deepEqual(ann.last('room').players.map((p) => p.racing), [true, true, false]);
  ann.say('loaded'); bo.say('loaded'); t.wait(4000); bo.say('pos', { p: [0, 1, 2, 3, 4, 5, 6, 7, 0, 9] }); assert.equal(cy.last('pos'), undefined);
  cy.say('finish', { ms: 9000 }); assert.equal(ann.last('standings').rows.length, 2);
});

test('race: one green light for all, order by time, late cars listed, room reopens', async () => {
  const t = await table(['Ann', 'Bo', 'Cy']), [ann, bo, cy] = t.all; t.begin();
  assert.deepEqual([...ann.last('load').grid].sort(), t.all.map(t.id).sort());
  ann.say('loaded'); bo.say('loaded'); assert.equal(ann.last('go'), undefined, 'must wait for everyone');
  cy.say('loaded'); const { at } = ann.last('go'); assert.ok(at > t.clock.t + 3000); assert.equal(bo.last('go').at, at);
  t.wait(at - t.clock.t);
  bo.say('pos', { p: [0, 1, 2, 3, 4, 5, 6, 7, 0, 900] }); assert.equal(ann.last('pos').id, t.id(bo)); assert.equal(bo.last('pos'), undefined);
  bo.say('pos', { p: [0, 1, 2] }); cy.say('pos', { p: [0, 1, 2, 3, 4, 5, 6, 7, 0, 500] });
  bo.say('finish', { ms: 10 }); assert.ok(bo.last('standings').rows.every((r) => r.ms === null), 'nobody finishes in 10 ms');
  t.wait(60200); bo.say('finish', { ms: 60150, best: 30000 }); t.wait(20); ann.say('finish', { ms: 60100, best: 29000 }); // Ann's news was slower to arrive
  assert.deepEqual(cy.last('standings').rows.map((r) => [r.name, r.ms]), [['Ann', 60100], ['Bo', 60150], ['Cy', null]]);
  t.wait(89000); assert.equal(cy.last('standings').over, false); t.wait(2000); assert.equal(cy.last('standings').over, true);
  assert.equal(ann.last('room').state, 'lobby'); assert.equal(ann.last('room').results.length, 3); assert.equal(ann.last('room').players[1].ready, false);
  t.begin(); assert.equal(ann.inbox.filter((m) => m.t === 'load').length, 2, 'can race again');
});

test('race: dropouts do not hold anyone up, before or during', async () => {
  const t = await table(['Ann', 'Bo', 'Cy', 'Di']), [ann, bo, cy, di] = t.all; t.begin();
  ann.say('loaded'); bo.say('loaded'); cy.say('loaded'); const dId = t.id(di), bId = t.id(bo); di.close();
  assert.ok(ann.last('go').out.includes(dId)); t.wait(10000 + 4000);
  bo.close(); assert.equal(ann.last('out').id, bId); cy.say('retire');
  ann.say('finish', { ms: 9990 }); assert.equal(ann.last('standings').over, true); assert.deepEqual(ann.last('standings').rows.map((r) => r.out), [false, true, true, true]);
  const slow = await table(['Ann', 'Bo']); slow.begin(); slow.all[0].say('loaded'); slow.wait(21000);
  assert.deepEqual(slow.all[0].last('go').out, [slow.id(slow.all[1])], 'a device that never loads is left behind');
  slow.all.forEach((p) => p.close()); assert.equal(slow.server.rooms.size, 0); assert.equal(slow.clock.jobs.length, 0);
});

test('other cars: smooth and close to the truth with 20 late, uneven messages a second', () => {
  const track = R.buildTrack(R.TRACKS[1]), spec = R.CARS[0], line = R.buildLine(track), profile = R.speedProfile(line, spec), car = R.createCar(spec, track), DT = 1 / 120;
  let seed = 3; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const rival = R.createRival(car), post = []; let worst = 0, jump = 0, was = null, before = car.angle, sum = 0, n = 0;
  for (let i = 0; i < 40 / DT; i++) {
    const ms = i * DT * 1000; before = car.angle; R.stepCar(car, R.lineBot(car, line, profile), track, DT);
    if (i % 6 === 0 && rnd() > 0.03) post.push([ms + 40 + rnd() * 40, R.packCar(ms, car, (car.angle - before) / DT, false, 0)]); // 40 to 80 ms late, some lost
    while (post.length && post[0][0] <= ms) rival.add(post.shift()[1]);
    if (i % 2) continue;
    const s = rival.at(ms), off = Math.hypot(s.x - car.x, s.y - car.y); if (ms < 1000) { was = s; continue; }
    worst = Math.max(worst, off); sum += off; n++; jump = Math.max(jump, Math.abs(Math.hypot(s.x - was.x, s.y - was.y) - car.speed * DT * 2)); was = s;
  }
  assert.ok(sum / n < 4, `average ${sum / n / 10} m off`); assert.ok(worst < 25, `${worst / 10} m off at worst`); assert.ok(jump < 6, `jumps ${jump / 10} m in a frame`);
  const a = rival.at(41000), b = rival.at(60000); assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < 200, 'a silent car stops'); assert.equal(b.speed, 0);
});

test('starting places are apart, on the road and behind the line; places read properly', () => {
  for (const def of R.TRACKS) {
    const track = R.buildTrack(def), cars = Array.from({ length: 6 }, (_, i) => R.createCar(R.CARS[0], track, ...R.gridSlot(i, track)));
    cars.forEach((c, i) => { assert.ok(!c.offRoad && c.near.dist < track.halfWidth - 12, def.name); assert.ok(c.near.s > track.length * 0.75); cars.slice(i + 1).forEach((d) => assert.ok(Math.hypot(c.x - d.x, c.y - d.y) > 45, def.name)); });
  }
  assert.deepEqual([1, 2, 3, 4, 11, 21].map(R.ordinal), ['1st', '2nd', '3rd', '4th', '11th', '21st']);
});

test('the real connection: clocks agree, messages arrive, other sites and junk are refused', { skip: !globalThis.WebSocket && 'needs Node 22' }, async (t) => {
  const { createRooms, attach } = await load, server = http.createServer(), rooms = createRooms({ now: () => performance.now() + 5e6 }); attach(server, rooms, { allow: ['https://game.example'] });
  server.sockets = new Set(); server.on('connection', (s) => server.sockets.add(s));
  t.after(() => { for (const s of server.sockets) s.destroy(); server.close(); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r)); const port = server.address().port;
  const Socket = class extends WebSocket { constructor(url) { super(url, { headers: { Origin: `http://127.0.0.1:${port}` } }); } };
  const player = () => { const got = {}, waits = {}; const on = Object.fromEntries(['room', 'list', 'load', 'go', 'pos', 'out', 'standings', 'error', 'lost'].map((k) => [k, (m) => { got[k] = m; waits[k]?.(m); }]));
    return { net: R.createNet({ url: `ws://127.0.0.1:${port}/play`, on, Socket }), got, next: (k) => new Promise((r) => { waits[k] = r; }) }; };
  const a = player(), b = player(); let wait = a.next('room'); a.net.open({ t: 'look', on: true }); a.net.open({ t: 'create', me: { name: 'Zoë 車' }, setup: {} }); const { code } = await wait;
  wait = b.next('room'); b.net.open({ t: 'join', code, me: { name: 'B'.repeat(300) } }); assert.equal((await wait).players[0].name, 'Zoë 車');
  await new Promise((r) => setTimeout(r, 300));
  assert.ok(Math.abs(a.net.toLocal(performance.now() + 5e6) - performance.now()) < 20);
  wait = a.next('room'); b.net.close(); assert.equal((await wait).players.length, 1);
  const gone1 = await new Promise((r) => { http.get({ port, host: '127.0.0.1', path: '/play', headers: { Origin: `http://127.0.0.1:${port}`, Connection: 'Upgrade', Upgrade: 'websocket', 'Sec-WebSocket-Key': 'x', 'Sec-WebSocket-Version': '13' } }).on('upgrade', (x, s) => r(s)); });
  const text = Buffer.from(JSON.stringify({ t: 'join', code, me: { name: 'Vanishes' } })); wait = a.next('room');
  gone1.write(Buffer.concat([Buffer.from([0x81, 0x80 | text.length, 0, 0, 0, 0]), text])); assert.equal((await wait).players.length, 2);
  wait = a.next('room'); const left = performance.now(); gone1.end(); assert.equal((await wait).players.length, 1); assert.ok(performance.now() - left < 1000, 'a closed browser must leave the room at once');
  const refused = (headers, path = '/play') => new Promise((r) => { http.get({ port, host: '127.0.0.1', path, headers: { Connection: 'Upgrade', Upgrade: 'websocket', 'Sec-WebSocket-Key': 'x', 'Sec-WebSocket-Version': '13', ...headers } }).on('response', (x) => { x.resume(); r(x.statusCode); }).on('upgrade', (x, s) => { s.destroy(); r(101); }); });
  assert.equal(await refused({ Origin: 'http://elsewhere.example' }), 403); assert.equal(await refused({}), 403); assert.equal(await refused({ Origin: 'null' }), 403); assert.equal(await refused({ Origin: 'http://game.example' }), 403); assert.equal(await refused({ Origin: 'https://game.example' }), 101); assert.equal(await refused({ Origin: `http://127.0.0.1:${port}` }, '/x'), 400);
  const big = new Socket(`ws://127.0.0.1:${port}/play`); await new Promise((r) => { big.onopen = r; }); const gone = new Promise((r) => { big.onclose = r; }); big.send('x'.repeat(5000)); await gone;
  wait = a.next('lost'); server.closeAllConnections(); for (const c of server.sockets) c.destroy(); assert.equal(await wait, 'lost'); // the computer hosting it went away
  await new Promise((r) => setTimeout(r, 50)); assert.equal(rooms.rooms.size, 0);
});
