// Turns a list of rounded corners into an evenly sampled closed centre line.
(function (R) {
  const STEP = 14;
  const RUNOFF = 60; // drivable ground between road edge and barrier

  function buildTrack(def) {
    const n = def.corners.length;
    const fillets = def.corners.map(([x, y, r], i) => {
      const [px, py] = def.corners[(i + n - 1) % n];
      const [qx, qy] = def.corners[(i + 1) % n];
      const inA = Math.atan2(y - py, x - px);
      const outA = Math.atan2(qy - y, qx - x);
      const turn = R.wrapAngle(outA - inA);
      const cut = r * Math.tan(Math.abs(turn) / 2); // corner to tangent point
      const side = Math.sign(turn);
      const ax = x - Math.cos(inA) * cut, ay = y - Math.sin(inA) * cut;
      return {
        r, turn, cut, inA, side, ax, ay,
        bx: x + Math.cos(outA) * cut, by: y + Math.sin(outA) * cut,
        cx: ax - Math.sin(inA) * r * side, cy: ay + Math.cos(inA) * r * side,
      };
    });

    const points = [];
    const line = (x0, y0, x1, y1) => {
      const len = Math.hypot(x1 - x0, y1 - y0);
      const k = Math.max(1, Math.round(len / STEP));
      for (let i = 0; i < k; i++) {
        points.push({ x: x0 + (x1 - x0) * i / k, y: y0 + (y1 - y0) * i / k, radius: Infinity });
      }
    };
    const arc = (f) => {
      const k = Math.max(2, Math.round(Math.abs(f.turn) * f.r / STEP));
      const a0 = f.inA - f.side * Math.PI / 2;
      for (let i = 0; i < k; i++) {
        const a = a0 + f.turn * i / k;
        points.push({ x: f.cx + Math.cos(a) * f.r, y: f.cy + Math.sin(a) * f.r, radius: f.r });
      }
    };

    const first = fillets[0], second = fillets[1];
    const mx = (first.bx + second.ax) / 2, my = (first.by + second.ay) / 2;
    line(mx, my, second.ax, second.ay);
    for (let i = 1; i <= n; i++) {
      const f = fillets[i % n];
      arc(f);
      if (i < n) {
        const g = fillets[(i + 1) % n];
        line(f.bx, f.by, g.ax, g.ay);
      }
    }
    line(first.bx, first.by, mx, my);

    let s = 0;
    points.forEach((p, i) => {
      const q = points[(i + 1) % points.length];
      p.s = s;
      p.len = Math.hypot(q.x - p.x, q.y - p.y);
      p.angle = Math.atan2(q.y - p.y, q.x - p.x);
      s += p.len;
    });

    // Corners in driving order, with where they start and end along the lap.
    const corners = [];
    points.forEach((p, i) => {
      if (p.radius === Infinity || points[i - 1].radius === p.radius) return;
      let end = i; while (points[end].radius === p.radius) end++;
      const turn = R.wrapAngle(points[end - 1].angle - p.angle), mid = points[(i + end) >> 1];
      const kind = p.radius < 160 ? 'tight' : p.radius < 320 ? 'medium' : 'fast';
      corners.push({ number: corners.length + 1, from: p.s, to: points[end].s, turn, x: mid.x, y: mid.y,
                     label: `${kind} ${turn > 0 ? 'right' : 'left'}` });
    });

    const xs = points.map((p) => p.x), ys = points.map((p) => p.y);
    return {
      def, points, fillets, corners, length: s,
      halfWidth: def.width / 2,
      limit: def.width / 2 + RUNOFF,
      bounds: { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) },
    };
  }

  // Closest place on the centre line: its position, distance away, and progress s.
  // hint is the sample index found last time; near it only a short stretch is searched.
  function nearest(track, x, y, hint) {
    const pts = track.points, n = pts.length;
    let best = Infinity, at = 0, along = 0;
    const scan = (from, to) => {
      for (let k = from; k < to; k++) {
        const i = (k + n) % n, p = pts[i], q = pts[(i + 1) % n];
        const dx = q.x - p.x, dy = q.y - p.y;
        let t = ((x - p.x) * dx + (y - p.y) * dy) / (p.len * p.len);
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const ex = x - p.x - dx * t, ey = y - p.y - dy * t, d2 = ex * ex + ey * ey;
        if (d2 < best) { best = d2; at = i; along = t; }
      }
    };
    if (hint !== undefined) scan(hint - 12, hint + 13);
    // Off the road another part of the circuit may be closer, so look everywhere.
    if (best > track.halfWidth ** 2) { best = Infinity; scan(0, n); }
    const p = pts[at], q = pts[(at + 1) % n];
    return { x: p.x + (q.x - p.x) * along, y: p.y + (q.y - p.y) * along, s: p.s + p.len * along,
             angle: p.angle, dist: Math.sqrt(best), i: at };
  }

  // Sample at any progress value, wrapping around the lap.
  function pointAt(track, s) {
    s = ((s % track.length) + track.length) % track.length;
    let lo = 0, hi = track.points.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (track.points[mid].s <= s) lo = mid; else hi = mid - 1;
    }
    const p = track.points[lo], d = s - p.s;
    return { x: p.x + Math.cos(p.angle) * d, y: p.y + Math.sin(p.angle) * d, angle: p.angle, radius: p.radius };
  }

  R.wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  Object.assign(R, { buildTrack, nearest, pointAt });
})(globalThis.RushIT = globalThis.RushIT || {});
