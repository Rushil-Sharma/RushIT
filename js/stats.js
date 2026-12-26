// Collects what happened during a drive, for the results screen.
(function (R) {
  const HARD_HIT = 50;     // units/s into the barrier that count as a hit
  const HIT_PAUSE = 0.6;   // seconds before another hit is counted

  function createSession(track, profile) {
    const cs = track.corners;
    // Each corner owns its braking zone and exit, up to halfway to its neighbours.
    const zones = cs.map((c, i) => {
      const before = i ? cs[i - 1].to : 0, after = i < cs.length - 1 ? cs[i + 1].from : track.length;
      const from = Math.max(c.from - 350, (before + c.from) / 2), to = Math.min(c.to + 200, (c.to + after) / 2);
      const timeAt = (s) => profile.time[Math.min(profile.time.length - 1, track.points.findLastIndex((p) => p.s <= s))];
      return { corner: c, from, to, ideal: timeAt(to) - timeAt(from), passes: 0, time: 0, offs: 0, hits: 0, slowest: Infinity };
    });
    return { track, zones, laps: [], top: 0, distance: 0, time: 0, offTime: 0, offs: 0, driftTime: 0, hits: 0,
             pass: null, wasOff: false, hitWait: 0 };
  }

  // Forget the corner in progress, e.g. when the car is put back on the grid.
  function breakSession(ses) { ses.pass = null; ses.wasOff = false; }

  function stepSession(ses, car, dt) {
    const s = car.near.s, left = car.offRoad && !ses.wasOff;
    ses.time += dt;
    ses.distance += Math.hypot(car.vx, car.vy) * dt;
    ses.top = Math.max(ses.top, car.speed);
    if (car.offRoad) ses.offTime += dt;
    if (car.drifting) ses.driftTime += dt;
    if (left) ses.offs++;
    ses.wasOff = car.offRoad;
    ses.hitWait -= dt;
    const hit = car.impact > HARD_HIT && ses.hitWait <= 0;
    if (hit) { ses.hits++; ses.hitWait = HIT_PAUSE; }

    let p = ses.pass;
    if (p && (s < p.zone.from - 100 || s > p.zone.to)) {
      if (s > p.zone.to && s < p.zone.to + 100) { // drove out of the far end
        const z = p.zone;
        z.passes++; z.time += p.time * 1000; z.offs += p.offs; z.hits += p.hits; z.slowest = Math.min(z.slowest, p.slowest);
      }
      p = ses.pass = null;
    }
    if (!p) {
      const zone = ses.zones.find((z) => s >= z.from && s < z.from + 60);
      if (zone && car.speed > 0) p = ses.pass = { zone, time: 0, offs: 0, hits: 0, slowest: Infinity };
    }
    if (p) {
      p.time += dt; p.slowest = Math.min(p.slowest, car.speed);
      if (left) p.offs++;
      if (hit) p.hits++;
    }
  }

  function summarise(ses) {
    const laps = ses.laps, n = laps.length;
    const average = n ? laps.reduce((a, b) => a + b, 0) / n : null;
    const tricky = ses.zones.filter((z) => z.passes).map((z) => {
      const lost = Math.max(0, z.time / z.passes - z.ideal) / 1000;
      return { number: z.corner.number, label: z.corner.label, x: z.corner.x, y: z.corner.y, passes: z.passes,
               lost, offs: z.offs, hits: z.hits, slowest: z.slowest,
               score: lost + (z.offs * 0.8 + z.hits * 1.2) / z.passes };
    }).filter((z) => z.score > 0.15).sort((a, b) => b.score - a.score).slice(0, 3);
    return { laps, average, best: n ? Math.min(...laps) : null, spread: n > 1 ? Math.max(...laps) - Math.min(...laps) : null,
             tricky, top: ses.top, distance: ses.distance, time: ses.time, offTime: ses.offTime, offs: ses.offs,
             driftTime: ses.driftTime, hits: ses.hits };
  }

  Object.assign(R, { createSession, breakSession, stepSession, summarise });
})(globalThis.RushIT = globalThis.RushIT || {});
