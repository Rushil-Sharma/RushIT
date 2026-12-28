// Multiplayer rooms. createRooms holds the rules and knows nothing about the network, so it can be hosted
// anywhere later; attach() connects it to a Node web server through WebSockets.
import { createHash, randomInt } from 'node:crypto';

export const MAX_PLAYERS = 6;
const LETTERS = 'BCDFGHJKLMNPQRSTVWXZ', MAX_ROOMS = 100;
const LOAD_LIMIT = 20000, LEAD = 4000, LAST_CALL = 90000; // ms: wait for slow devices; from "all ready" to green; after the first car finishes
const MAX_WRONG = 8, WRONG_WAIT = 60000; // wrong codes in a row before a pause, so private rooms cannot be found by guessing

const text = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/g, '').trim().slice(0, max) : '');
export const cleanName = (v) => text(v, 14) || 'Player';
const word = (v, fallback) => (typeof v === 'string' && /^[a-z0-9]{1,20}$/.test(v) ? v : fallback);
function cleanMe(me) {
  const paint = {};
  for (const k of ['body', 'roof', 'stripe', 'rims', 'spoiler', 'calipers']) if (/^#[0-9a-f]{6}$/i.test(me?.paint?.[k])) paint[k] = me.paint[k];
  return { name: cleanName(me?.name), car: word(me?.car, 'pilot'), paint };
}
const cleanSetup = (s) => ({ track: word(s?.track, 'meadow'), time: s?.time === 'night' ? 'night' : 'day', weather: s?.weather === 'rain' ? 'rain' : 'clear', laps: Math.min(5, Math.max(1, Math.round(+s?.laps) || 3)) });

// now(): ms on any steady clock. Players are told to go by this clock and work out the difference themselves.
export function createRooms({ now = () => performance.now(), later = setTimeout, cancel = clearTimeout, addresses = [] } = {}) {
  const rooms = new Map(), lookers = new Set(); let nextId = 1, news = null; // lookers: players reading the list of public rooms

  const list = () => ({ t: 'list', rooms: [...rooms.values()].filter((r) => r.open).map((r) => ({ code: r.code, host: r.players[0].me.name, setup: r.setup, players: r.players.length, max: MAX_PLAYERS, racing: r.state !== 'lobby' })) });
  function announce() { // at most a few times a second, however busy the rooms are
    if (news || !lookers.size) return;
    news = later(() => { news = null; const msg = list(); for (const p of lookers) p.send(msg); }, 250);
  }

  const all = (room, msg) => { for (const p of room.players) p.send(msg); };
  const tell = (room) => { announce(); for (const p of room.players) p.send({ t: 'room', code: room.code, open: room.open, you: p.id, host: room.players[0].id, state: room.state, setup: room.setup, addresses, results: room.results,
    players: room.players.map(({ id, me, ready, racing }) => ({ id, ...me, ready, racing })) }); };

  function standings(room) { // finishers by time, then those still out by distance, then those who left
    return [...room.racers.values()].sort((a, b) => (a.ms ?? Infinity) - (b.ms ?? Infinity) || a.out - b.out || b.at - a.at)
      .map(({ id, me, ms, best, out }) => ({ id, name: me.name, car: me.car, ms: ms ?? null, best: best ?? null, out }));
  }
  function checkLoaded(room) {
    if (room.state !== 'loading' || [...room.racers.values()].some((r) => !r.out && !r.loaded)) return;
    go(room);
  }
  function go(room) {
    cancel(room.timer); room.state = 'racing'; room.green = now() + LEAD;
    for (const r of room.racers.values()) if (!r.loaded) r.out = true; // too slow: they stay in the room for the next race
    all(room, { t: 'go', at: room.green, out: [...room.racers.values()].filter((r) => r.out).map((r) => r.id) });
    checkOver(room);
  }
  function checkOver(room) {
    if (room.state !== 'racing') return;
    const list = [...room.racers.values()];
    all(room, { t: 'standings', rows: standings(room), over: false });
    if (list.every((r) => r.out || r.ms !== undefined)) return end(room);
    if (!room.lastCall && list.some((r) => r.ms !== undefined)) { room.lastCall = true; room.timer = later(() => end(room), LAST_CALL); }
  }
  function end(room) {
    cancel(room.timer);
    room.results = standings(room); room.state = 'lobby'; room.lastCall = false;
    for (const p of room.players) p.ready = p.racing = false;
    all(room, { t: 'standings', rows: room.results, over: true });
    tell(room);
  }
  function dropRacer(room, id) {
    const r = room.racers.get(id); if (!r || r.out || room.state === 'lobby') return;
    if (r.ms === undefined) { r.out = true; all(room, { t: 'out', id }); }
    checkLoaded(room); checkOver(room);
  }

  // One per connection. send(message) delivers an object to that player.
  function connect(send) {
    const player = { id: nextId++, send, me: cleanMe(), ready: false, racing: false };
    let room = null, wrong = 0, waitUntil = 0;
    const refuse = (why) => send({ t: 'error', text: why });
    function enter(to, me) { lookers.delete(player); wrong = 0; player.me = cleanMe(me); player.ready = player.racing = false; room = to; to.players.push(player); tell(to); }
    function leave() {
      if (!room) return;
      const old = room; room = null;
      old.players.splice(old.players.indexOf(player), 1);
      if (!old.players.length) { cancel(old.timer); rooms.delete(old.code); announce(); return; }
      dropRacer(old, player.id); tell(old);
    }
    const handle = {
      look(m) { if (m.on && !room) { lookers.add(player); send(list()); } else lookers.delete(player); },
      ping: (m) => send({ t: 'pong', at: +m.at || 0, now: now() }),
      create(m) {
        if (room) return;
        if (rooms.size >= MAX_ROOMS) return refuse('There are too many rooms open. Join one instead.');
        let code; do code = Array.from({ length: 4 }, () => LETTERS[randomInt(LETTERS.length)]).join(''); while (rooms.has(code));
        const made = { code, open: m.open === true, players: [], racers: new Map(), state: 'lobby', setup: cleanSetup(m.setup), results: null };
        rooms.set(code, made); enter(made, m.me);
      },
      join(m) {
        if (room) return;
        if (now() < waitUntil) return refuse('Too many wrong codes. Wait a minute, then try again.');
        const to = rooms.get(text(m.code, 4).toUpperCase());
        if (!to && ++wrong >= MAX_WRONG) { wrong = 0; waitUntil = now() + WRONG_WAIT; }
        if (!to) return refuse('No room has that code. Check it with whoever made the room.');
        if (to.players.length >= MAX_PLAYERS) return refuse(`That room is full. It holds ${MAX_PLAYERS} players.`);
        enter(to, m.me);
      },
      leave,
      me(m) { if (room) { player.me = cleanMe(m.me); tell(room); } },
      ready(m) { if (room?.state === 'lobby') { player.ready = !!m.on; tell(room); } },
      setup(m) { if (room?.state === 'lobby' && room.players[0] === player) { room.setup = cleanSetup(m.setup); tell(room); } },
      open(m) { if (room?.state === 'lobby' && room.players[0] === player) { room.open = m.on === true; tell(room); } },
      start() {
        if (room?.state !== 'lobby' || room.players[0] !== player) return;
        if (room.players.length < 2) return refuse('Wait for at least one more player.');
        const going = room.players.filter((p) => p === player || p.ready); // the rest sit this one out, so nobody can hold up a room
        if (going.length < 2) return refuse('Wait for at least one other player to be ready.');
        room.state = 'loading'; room.results = null; room.lastCall = false; room.racers = new Map();
        const grid = going.map((p) => p.id);
        for (let i = grid.length - 1; i > 0; i--) { const j = randomInt(i + 1); [grid[i], grid[j]] = [grid[j], grid[i]]; } // nobody owns the front row
        for (const p of going) { p.racing = true; room.racers.set(p.id, { id: p.id, me: p.me, at: 0, out: false }); }
        const started = room; room.timer = later(() => { if (started.state === 'loading') go(started); }, LOAD_LIMIT);
        tell(room); for (const p of going) p.send({ t: 'load', setup: room.setup, grid });
      },
      loaded() { const r = room?.racers.get(player.id); if (r && room.state === 'loading') { r.loaded = true; checkLoaded(room); } },
      pos(m) {
        const r = room?.racers.get(player.id);
        if (!r || r.out || room.state !== 'racing' || !Array.isArray(m.p) || m.p.length !== 10 || !m.p.every(Number.isFinite)) return;
        r.at = m.p[9];
        for (const p of room.players) if (p !== player && p.racing) p.send({ t: 'pos', id: player.id, p: m.p });
      },
      finish(m) {
        const r = room?.racers.get(player.id), clock = room ? now() - room.green : 0;
        if (!r || r.out || r.ms !== undefined || room.state !== 'racing' || clock < 5000 || !Number.isFinite(m.ms)) return;
        r.ms = Math.abs(m.ms - clock) < 3000 ? Math.round(m.ms) : Math.round(clock); // their own clock is exact; ours settles a bad one
        if (Number.isFinite(m.best) && m.best > 0) r.best = Math.round(m.best);
        checkOver(room);
      },
      retire() { if (room) { player.racing = false; dropRacer(room, player.id); } },
    };
    return {
      receive(m) { if (m && typeof m === 'object' && Object.hasOwn(handle, m.t)) handle[m.t](m); },
      close() { lookers.delete(player); leave(); },
    };
  }
  return { connect, rooms };
}

// ---------- WebSockets ----------
// Just what the game needs: small text messages, pings and closing.
const MAX_MESSAGE = 4096, MAX_WAITING = 1 << 18, RATE = 90; // bytes, bytes, messages a second
function frame(op, body) {
  const n = body.length, head = n < 126 ? Buffer.from([0x80 | op, n]) : Buffer.from([0x80 | op, 126, n >> 8, n & 255]);
  return Buffer.concat([head, body]);
}

export function attach(server, rooms, { maxConnections = 60, beat = 5000, allow = [] } = {}) {
  const open = new Set();
  const timer = setInterval(() => { for (const c of open) { if (c.quiet++ >= 3) c.socket.destroy(); else c.socket.write(frame(9, Buffer.alloc(0))); } }, beat);
  timer.unref(); server.on('close', () => clearInterval(timer));
  server.on('upgrade', (req, socket) => {
    const key = req.headers['sec-websocket-key'], refuse = (why) => socket.end(`HTTP/1.1 ${why}\r\nConnection: close\r\n\r\n`);
    socket.on('error', () => socket.destroy());
    let origin, site; try { ({ host: origin, origin: site } = new URL(req.headers.origin)); } catch { /* missing */ }
    if (req.url !== '/play' || !key || req.headers['sec-websocket-version'] !== '13') return refuse('400 Bad Request');
    if (!origin || (origin !== req.headers.host && !allow.includes(site))) return refuse('403 Forbidden'); // only the game's own pages, not any site the player has open
    if (open.size >= maxConnections) return refuse('503 Service Unavailable');
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64')}\r\n\r\n`);
    socket.setNoDelay(true); socket.setTimeout(0);
    const me = { socket, quiet: 0 }; open.add(me);
    const player = rooms.connect((msg) => {
      if (socket.destroyed) return;
      if (socket.writableLength > MAX_WAITING) return socket.destroy(); // not keeping up
      const body = Buffer.from(JSON.stringify(msg)); if (body.length < 65536) socket.write(frame(1, body));
    });
    let data = Buffer.alloc(0), tokens = RATE, last = performance.now();
    socket.on('end', () => socket.destroy()); // web server sockets otherwise stay half open after the other side has gone
    socket.on('close', () => { if (open.delete(me)) player.close(); });
    socket.on('data', (part) => {
      me.quiet = 0; data = Buffer.concat([data, part]);
      while (data.length >= 2 && !socket.destroyed) {
        const op = data[0] & 15; let n = data[1] & 127, at = 2;
        if (!(data[0] & 128) || !(data[1] & 128) || n === 127) return socket.destroy(); // split, unmasked or huge: not our page
        if (n === 126) { if (data.length < 4) return; n = data.readUInt16BE(2); at = 4; }
        if (n > MAX_MESSAGE) return socket.destroy();
        if (data.length < at + 4 + n) return;
        const mask = data.subarray(at, at + 4), body = Buffer.from(data.subarray(at + 4, at + 4 + n));
        for (let i = 0; i < n; i++) body[i] ^= mask[i & 3];
        data = data.subarray(at + 4 + n);
        if (op === 8) { socket.end(frame(8, Buffer.alloc(0))); return; }
        if (op === 9) { socket.write(frame(10, body.subarray(0, 125))); continue; }
        if (op !== 1) continue;
        const t = performance.now(); tokens = Math.min(RATE, tokens + (t - last) * RATE / 1000); last = t;
        if (--tokens < 0) { tokens = 0; continue; }
        let msg; try { msg = JSON.parse(body); } catch { continue; }
        player.receive(msg);
      }
    });
  });
}
