// Works out the fastest path round a track, and how fast each car can take it.
(function (R) {
  const EDGE = 30; // keep the car's centre this far inside the road edge

  // The path with the gentlest bends that still fits on the road. Solved coarsely
  // first and then refined, so long straights settle as well as single corners.
  function buildLine(track) {
    const pts = track.points, N = pts.length, max = track.halfWidth - EDGE;
    const side = pts.map((p, i) => {
      const a = p.angle + R.wrapAngle(pts[(i + N - 1) % N].angle - p.angle) / 2;
      return [-Math.sin(a), Math.cos(a)];
    });
    let offset = new Float64Array(N);
    for (const stride of [24, 12, 6, 3]) {
      const M = Math.floor(N / stride), at = (i) => Math.round(i * N / M) % N;
      const c = Array.from({ length: M }, (_, i) => pts[at(i)]), n = c.map((_, i) => side[at(i)]);
      const o = c.map((_, i) => offset[at(i)]);
      const x = c.map((p, i) => p.x + n[i][0] * o[i]), y = c.map((p, i) => p.y + n[i][1] * o[i]);
      for (let round = 0; round < 500; round++) for (let i = 0; i < M; i++) {
        const a = (i + M - 2) % M, b = (i + M - 1) % M, d = (i + 1) % M, e = (i + 2) % M;
        const wx = (4 * (x[b] + x[d]) - x[a] - x[e]) / 6 - c[i].x, wy = (4 * (y[b] + y[d]) - y[a] - y[e]) / 6 - c[i].y;
        o[i] = Math.max(-max, Math.min(max, wx * n[i][0] + wy * n[i][1]));
        x[i] = c[i].x + n[i][0] * o[i]; y[i] = c[i].y + n[i][1] * o[i];
      }
      offset = offset.map((_, i) => { // back to every sample
        const u = i * M / N, k = Math.floor(u) % M, f = u - Math.floor(u), g = f * f * (3 - 2 * f);
        return o[k] * (1 - g) + o[(k + 1) % M] * g;
      });
    }
    const line = pts.map((p, i) => ({ x: p.x + side[i][0] * offset[i], y: p.y + side[i][1] * offset[i], s: p.s }));
    line.forEach((p, i) => {
      const q = line[(i + 1) % N], a = line[(i + N - 6) % N], b = line[(i + 6) % N];
      p.len = Math.hypot(q.x - p.x, q.y - p.y);
      p.angle = Math.atan2(q.y - p.y, q.x - p.x);
      const bend = Math.abs(R.wrapAngle(Math.atan2(b.y - p.y, b.x - p.x) - Math.atan2(p.y - a.y, p.x - a.x)));
      p.radius = bend < 1e-4 ? Infinity : Math.hypot(b.x - a.x, b.y - a.y) / 2 / bend;
    });
    return line;
  }

  // For one car: limit = fastest it may go at each sample and still make what follows;
  // time = when a clean flying lap would reach each sample (ms); grid = the same, starting from rest on the grid.
  function speedProfile(line, spec) {
    const N = line.length, brake = spec.brake * 0.62;
    const care = Math.min(0.9, 0.56 + spec.grip * 0.037) - (spec.wet ? 0.07 : 0); // low-grip cars run wide, so they need more margin
    const limit = line.map((p) => Math.min(spec.topSpeed, R.cornerSpeed(spec, p.radius) * care));
    for (let k = N * 2; k-- > 0;) {
      const i = k % N;
      limit[i] = Math.min(limit[i], Math.sqrt(limit[(i + 1) % N] ** 2 + 2 * brake * line[i].len));
    }
    const time = [];
    let v = limit[0], t = 0;
    for (let k = 0; k < N * 2; k++) {
      const i = k % N;
      if (k === N) t = 0;
      if (k >= N) time[i] = t;
      const push = spec.accel * 0.8 * (1 - (v / spec.topSpeed) ** 2) - 0.06 * v; // drive minus drag
      const next = Math.sqrt(Math.max(1, v * v + 2 * push * line[i].len));
      const to = Math.min(next, limit[(i + 1) % N]);
      t += 2000 * line[i].len / (v + to);
      v = to;
    }
    const total = t, grid = [];
    v = Math.sqrt(2 * spec.accel * 0.8 * R.GRID); t = 2000 * R.GRID / v;
    for (let i = 0; i < N; i++) {
      grid[i] = t;
      const push = spec.accel * 0.8 * (1 - (v / spec.topSpeed) ** 2) - 0.06 * v;
      const to = Math.min(Math.sqrt(Math.max(1, v * v + 2 * push * line[i].len)), limit[(i + 1) % N]);
      t += 2000 * line[i].len / (v + to);
      v = to;
    }
    return { limit, time, grid, total };
  }

  // Steering that heads for a point further along the line.
  function steerAlong(car, line) {
    let i = car.near.i, left = 60 + Math.max(car.speed, 0) * 0.22;
    while (left > 0) { left -= line[i].len; i = (i + 1) % line.length; }
    const off = R.wrapAngle(Math.atan2(line[i].y - car.y, line[i].x - car.x) - car.angle);
    return Math.max(-1, Math.min(1, off * 3.5));
  }

  Object.assign(R, { buildLine, speedProfile, steerAlong });
})(globalThis.RushIT = globalThis.RushIT || {});
