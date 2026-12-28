// The player's side of multiplayer: the connection, a shared clock, and where the other cars are.
(function (R) {
  // on: { room, list, load, go, pos, out, standings, error, lost }, each called with the message
  function createNet({ url, on, Socket = globalThis.WebSocket, now = () => performance.now() }) {
    let socket = null, queue = [], offset = 0, samples = [], beat, waiting;
    const send = (msg) => { if (socket?.readyState === 1) socket.send(JSON.stringify(msg)); };
    const ping = () => send({ t: 'ping', at: now() });
    function pong({ at, now: theirs }) { // the quickest reply gives the best idea of their clock
      const trip = now() - at; samples.push({ trip, offset: theirs - at - trip / 2 }); samples = samples.slice(-12);
      offset = samples.reduce((a, b) => (b.trip < a.trip ? b : a)).offset;
    }
    function drop(tell) {
      const was = socket; socket = null; queue = []; clearInterval(beat); clearTimeout(waiting);
      if (was) { was.onopen = was.onclose = was.onerror = was.onmessage = null; was.close(); }
      if (was && tell) on.lost(tell);
    }
    return {
      // Opens the connection if needed, then sends.
      open(first) {
        if (socket) { if (socket.readyState === 0) queue.push(first); else send(first); return; }
        samples = []; queue = [first];
        try { socket = new Socket(url); } catch { on.lost('failed'); return; }
        let opened = false;
        waiting = setTimeout(() => drop('failed'), 8000);
        socket.onopen = () => { opened = true; clearTimeout(waiting); for (let i = 0; i < 6; i++) setTimeout(ping, i * 120); beat = setInterval(ping, 4000); queue.splice(0).forEach(send); };
        socket.onclose = socket.onerror = () => drop(opened ? 'lost' : 'failed');
        socket.onmessage = (e) => { let m; try { m = JSON.parse(e.data); } catch { return; } if (m.t === 'pong') pong(m); else on[m.t]?.(m); };
      },
      send, close: () => drop(null),
      toLocal: (theirs) => theirs - offset, // a moment on the server's clock, on ours
    };
  }

  // ---------- Other cars ----------
  // What is sent: race time in ms, x, y, angle, vx, vy, turn rate, steering, flags, distance raced.
  const packCar = (ms, car, turn, braking, distance) => [Math.round(ms), +car.x.toFixed(1), +car.y.toFixed(1), +car.angle.toFixed(4), +car.vx.toFixed(1), +car.vy.toFixed(1),
    +turn.toFixed(3), +car.steer.toFixed(2), (braking ? 1 : 0) | (car.offRoad ? 2 : 0), Math.round(distance)];

  // Messages are always a little old, so the car is carried on from its last known motion to this moment.
  // Any error is worked off over a few frames instead of jumping.
  function createRival(start) {
    let last = null, show = { ...start, vx: 0, vy: 0, steer: 0, speed: 0, braking: false, offRoad: false }, shownAt = null;
    const LONGEST = 350; // ms to keep guessing after messages stop
    function guess(ms) {
      const [t, x, y, angle, vx, vy, turn] = last, d = Math.max(0, Math.min(ms - t, LONGEST)) / 1000, a = turn * d;
      const s = Math.abs(a) > 1e-4 ? Math.sin(a) / a : 1, c = Math.abs(a) > 1e-4 ? (1 - Math.cos(a)) / a : 0; // along an arc, not a tangent
      return { x: x + (vx * s - vy * c) * d, y: y + (vx * c + vy * s) * d, angle: angle + a };
    }
    return {
      add(p) { if (!last || p[0] > last[0]) last = p; },
      distance: (ms) => (last ? last[9] + (ms - last[0] < LONGEST ? Math.hypot(last[4], last[5]) * Math.max(0, ms - last[0]) / 1000 : 0) : -Infinity),
      at(ms) {
        if (!last) return show;
        const g = guess(ms), dt = shownAt === null ? 1 : Math.max(0, ms - shownAt) / 1000; shownAt = ms;
        const moving = ms - last[0] < LONGEST, ex = g.x - show.x - (moving ? show.vx * dt : 0), ey = g.y - show.y - (moving ? show.vy * dt : 0);
        const k = Math.hypot(ex, ey) > 150 ? 0 : Math.exp(-12 * dt); // a big gap: just go there
        const turned = R.wrapAngle(show.angle - g.angle);
        show = { x: g.x - ex * k, y: g.y - ey * k, angle: g.angle + turned * k, vx: moving ? last[4] : 0, vy: moving ? last[5] : 0,
          steer: last[7], braking: !!(last[8] & 1), offRoad: !!(last[8] & 2), speed: moving ? last[4] * Math.cos(g.angle) + last[5] * Math.sin(g.angle) : 0 };
        return show;
      },
    };
  }

  // Where each starting place is: two staggered columns. Returns [distance before the line, sideways].
  const gridSlot = (i, track) => [R.GRID + i * 45, (i % 2 ? 1 : -1) * track.halfWidth * 0.36];
  const ordinal = (n) => n + (n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');

  Object.assign(R, { createNet, packCar, createRival, gridSlot, ordinal });
})(globalThis.RushIT = globalThis.RushIT || {});
