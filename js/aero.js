// Wind-tunnel simulation of the air around a car: incompressible flow solved by finite
// volumes on a grid that is fine near the car and coarse far away.
//  - Walls cut through cells: each cell face knows what share of it is open, so sloping
//    bodywork stays smooth instead of turning into steps.
//  - Third-order upwind transport; eddies smaller than a cell are left to its built-in damping.
//  - Next to a wall the air keeps half its speed (partial slip), standing in for the thin layer
//    the grid cannot see. The amount was tuned on the 10 cm grid against published drag of a cube,
//    a sphere and three Ahmed bodies, which it then matches within about 20%.
//  - How far to trust it: seven other shapes, not used for tuning, came out 7% to 42% too low, and a
//    7.5 cm grid moved one Ahmed body by 50%. Shapes mostly rank in the right order, so the game
//    compares cars with each other and quotes no drag coefficient. Lift did not check out at all.
//  - Skin friction from the turbulent flat-plate law. The road moves with the wind, as in reality.
//  - Thin wings are smaller than a cell, so they act as forces from lifting-line theory.
// Units: metres, wind speed 1, air density 1. Car faces +x; only its right half is solved.
(globalThis.RushIT = globalThis.RushIT || {}).aeroCode = function (R) { // also run as text inside a worker
  const SLIP = 0.5;
  const FRICTION = 0.003; // skin friction coefficient at motorway speeds (Reynolds number about 10 million)

  // ---------- Shape ----------
  // tris: x, y, z of each triangle corner. Gives solid(x, y, z), true inside the bodywork.
  function solidShape(tris, cell = 0.03) {
    let x0 = 1e9, x1 = -1e9, y1 = 0, z1 = 0;
    for (let i = 0; i < tris.length; i += 3) { x0 = Math.min(x0, tris[i]); x1 = Math.max(x1, tris[i]); y1 = Math.max(y1, tris[i + 1]); z1 = Math.max(z1, tris[i + 2]); }
    if (!tris.length) { x0 = x1 = 0; }
    x0 -= cell; const nx = Math.ceil((x1 - x0) / cell) + 2, ny = Math.ceil(y1 / cell) + 2, nz = Math.ceil(z1 / cell) + 2;
    const at = (i, j, k) => (i * ny + j) * nz + k, skin = new Uint8Array(nx * ny * nz);
    for (let t = 0; t < tris.length; t += 9) {
      const ax = tris[t], ay = tris[t + 1], az = tris[t + 2], bx = tris[t + 3] - ax, by = tris[t + 4] - ay, bz = tris[t + 5] - az, cx = tris[t + 6] - ax, cy = tris[t + 7] - ay, cz = tris[t + 8] - az;
      if (Math.max(az, az + bz, az + cz) < 0) continue;
      const n = Math.max(1, Math.ceil(Math.max(Math.hypot(bx, by, bz), Math.hypot(cx, cy, cz), Math.hypot(cx - bx, cy - by, cz - bz)) / (cell * 0.6)));
      for (let a = 0; a <= n; a++) for (let b = 0; b <= n - a; b++) {
        const p = a / n, q = b / n, z = az + bz * p + cz * q, y = ay + by * p + cy * q;
        if (z >= 0 && y >= 0) skin[at(Math.floor((ax + bx * p + cx * q - x0) / cell), Math.floor(y / cell), Math.floor(z / cell))] = 1;
      }
    }
    // Fill the inside: anything with bodywork above, outboard, ahead and behind.
    const seen = new Uint8Array(skin.length), S = [ny * nz, nz, 1], N = [nx, ny, nz];
    for (const [axis, dir] of [[0, 1], [0, -1], [1, -1], [2, -1]]) {
      const [a, b] = [0, 1, 2].filter((v) => v !== axis), step = S[axis] * dir, len = N[axis];
      for (let i = 0; i < N[a]; i++) for (let j = 0; j < N[b]; j++) {
        let n = i * S[a] + j * S[b] + (dir < 0 ? (len - 1) * S[axis] : 0), hit = 0;
        for (let m = 0; m < len; m++, n += step) { seen[n] += hit; hit |= skin[n]; }
      }
    }
    let front = 0;
    const shadow = new Uint8Array(ny * nz);
    for (let n = 0; n < skin.length; n++) if (skin[n] || seen[n] === 4) { skin[n] = 1; shadow[n % (ny * nz)] = 1; }
    for (const s of shadow) front += s;
    return { x0, x1, y1, z1, area: 2 * front * cell * cell, solid(x, y, z) {
      const i = Math.floor((x - x0) / cell), j = Math.floor(y / cell), k = Math.floor(z / cell);
      return i >= 0 && j >= 0 && k >= 0 && i < nx && j < ny && k < nz && skin[at(i, j, k)] === 1;
    } };
  }

  // ---------- Grid ----------
  // Even cells of size h from a to b, then growing by a fixed ratio out to lo and hi.
  function axis(lo, a, b, hi, h, grow = 1.17) {
    const out = [a]; for (let n = Math.max(1, Math.round((b - a) / h)), i = 1; i <= n; i++) out.push(a + (b - a) * i / n);
    for (let d = h * grow, x = b; x < hi; d *= grow) out.push(x += d);
    if (lo < a) for (let d = h * grow, x = a; x > lo; d *= grow) out.unshift(x -= d);
    return out;
  }

  // s runs with the wind from the inlet, so s = (nose position) - x.
  function createAirflow(shape, { h = 0.14, wings = [] } = {}) {
    const nose = shape.x1, tail = nose - shape.x0;
    const X = axis(-6, -0.45, tail + 1.1, tail + 9, h), Y = axis(0, 0, shape.y1 + 0.3, 6, h), Z = axis(0, 0, shape.z1 + 0.3, 6, h);
    const nx = X.length - 1, ny = Y.length - 1, nz = Z.length - 1;
    // Two spare layers all round hold boundary values, so the inner loops need no tests.
    const sy = nz + 4, sx = (ny + 4) * sy, size = (nx + 5) * sx, id = (i, j, k) => (i + 2) * sx + (j + 2) * sy + k + 2;
    const F = () => new Float32Array(size);
    const mid = (A) => A.slice(0, -1).map((a, i) => (a + A[i + 1]) / 2), CX = mid(X), CY = mid(Y), CZ = mid(Z);
    const cellSize = (A) => A.slice(0, -1).map((a, i) => A[i + 1] - a), DX = cellSize(X), DY = cellSize(Y), DZ = cellSize(Z);
    const gaps = (A, C) => A.map((a, i) => (i === 0 ? (C[0] - a) * 2 : i === C.length ? (a - C[i - 1]) * 2 : C[i] - C[i - 1])), GX = gaps(X, CX), GY = gaps(Y, CY), GZ = gaps(Z, CZ);

    // Open share of every cell face, sampled 4 x 4
    const oU = F(), oV = F(), oW = F(), T4 = [0.125, 0.375, 0.625, 0.875];
    const near = (a, b, lo, hi) => b >= lo && a <= hi;
    const share = (point) => { let n = 0; for (const p of T4) for (const q of T4) if (!point(p, q)) n++; return n < 2 ? 0 : n / 16; };
    for (let i = 0; i <= nx; i++) for (let j = 0; j <= ny; j++) for (let k = 0; k <= nz; k++) {
      const n = id(i, j, k), x = nose - X[i], cx = i < nx ? X[i] : 0;
      const box = near(X[Math.max(i - 1, 0)], X[Math.min(i + 1, nx)], 0, tail) && Y[j] <= shape.y1 && Z[k] <= shape.z1;
      if (j < ny && k < nz) oU[n] = box ? share((p, q) => shape.solid(x, Y[j] + DY[j] * p, Z[k] + DZ[k] * q)) : 1;
      if (i < nx && k < nz) oV[n] = j === 0 || j === ny ? 0 : box ? share((p, q) => shape.solid(nose - cx - DX[i] * p, Y[j], Z[k] + DZ[k] * q)) : 1;
      if (i < nx && j < ny) oW[n] = k === 0 || k === nz ? 0 : box ? share((p, q) => shape.solid(nose - cx - DX[i] * p, Y[j] + DY[j] * q, Z[k])) : 1;
    }

    // Pressure equation: how strongly each cell is tied to its neighbours
    const aU = F(), aV = F(), aW = F(), inv = F(), open = new Uint8Array(size), colours = [[], []], walls = [];
    for (let i = 0; i <= nx; i++) for (let j = 0; j <= ny; j++) for (let k = 0; k <= nz; k++) {
      const n = id(i, j, k);
      if (j < ny && k < nz && i > 0) aU[n] = oU[n] * DY[j] * DZ[k] / GX[i];
      if (i < nx && k < nz) aV[n] = oV[n] * DX[i] * DZ[k] / GY[j];
      if (i < nx && j < ny) aW[n] = oW[n] * DX[i] * DY[j] / GZ[k];
    }
    for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) for (let k = 0; k < nz; k++) {
      const n = id(i, j, k), sum = aU[n] + aU[n + sx] + aV[n] + aV[n + sy] + aW[n] + aW[n + 1];
      if (sum < 1e-9) continue;
      inv[n] = 1 / sum; open[n] = 1; colours[(i + j + k) & 1].push(n);
      const ax = (oU[n + sx] - oU[n]) * DY[j] * DZ[k], ay = (oV[n + sy] - oV[n]) * DX[i] * DZ[k], az = (oW[n + 1] - oW[n]) * DX[i] * DY[j];
      if (i > 0 && (oU[n + sx] < 1 || oU[n] < 1 || (j > 0 && oV[n] < 1) || oV[n + sy] < 1 && j < ny - 1 || (k > 0 && oW[n] < 1) || oW[n + 1] < 1 && k < nz - 1)) {
        const up = j ? ay : 0, out = k ? az : 0; // the road and the centre plane are not part of the car
        walls.push({ n, ax, ay: up, s: Math.hypot(ax, up, out), v: DX[i] * DY[j] * DZ[k] });
      }
    }
    const red = Int32Array.from(colours[0]), black = Int32Array.from(colours[1]);
    // Area weights for the flow through each cell
    const areaX = new Float32Array(ny * nz); for (let j = 0; j < ny; j++) for (let k = 0; k < nz; k++) areaX[j * nz + k] = DY[j] * DZ[k];

    let u = F(), v = F(), w = F(), nu = F(), nv = F(), nw = F(), ou = F(), ov = F(), ow = F();
    const q = F(), div = F(); // q: pressure x time step
    u.fill(1);

    // Faces inside the body borrow from open neighbours, so the flow slides along walls
    const borrow = (o, ni, nj, nk) => {
      const done = new Uint8Array(size), layers = [];
      for (let i = 0; i < ni; i++) for (let j = 0; j < nj; j++) for (let k = 0; k < nk; k++) { const n = id(i, j, k); if (o[n] > 0) done[n] = 1; }
      for (let pass = 0; pass < 2; pass++) {
        const list = [];
        for (let i = 0; i < ni; i++) for (let j = 0; j < nj; j++) for (let k = 0; k < nk; k++) {
          const n = id(i, j, k); if (done[n]) continue;
          const from = [-sx, sx, -sy, sy, -1, 1].filter((d) => done[n + d]).map((d) => n + d);
          if (from.length) list.push([n, from]);
        }
        const flat = new Int32Array(list.length * 7); list.forEach(([n, from], m) => { flat[m * 7] = n; for (let e = 0; e < 6; e++) flat[m * 7 + 1 + e] = from[e % from.length]; done[n] = 1; });
        layers.push(flat);
      }
      return layers;
    };
    const inU = borrow(oU, nx + 1, ny, nz), inV = borrow(oV, nx, ny + 1, nz), inW = borrow(oW, nx, ny, nz + 1);
    const fill = (f, layers) => { for (const l of layers) for (let m = 0; m < l.length; m += 7) f[l[m]] = (f[l[m + 1]] + f[l[m + 2]] + f[l[m + 3]] + f[l[m + 4]] + f[l[m + 5]] + f[l[m + 6]]) / 6 * SLIP; };
    const dead = (o, ni, nj, nk) => { const l = []; for (let i = 0; i < ni; i++) for (let j = 0; j < nj; j++) for (let k = 0; k < nk; k++) { const n = id(i, j, k); if (!o[n]) l.push(n); } return Int32Array.from(l); };
    const noU = dead(oU, nx + 1, ny, nz), noV = dead(oV, nx, ny + 1, nz), noW = dead(oW, nx, ny, nz + 1);
    const zero = (f, l) => { for (let m = 0; m < l.length; m++) f[l[m]] = 0; };

    function edges() { // walls of the tunnel, the road and the centre plane: air slides along them
      for (let i = -2; i < nx + 3; i++) {
        for (let k = 0; k < nz; k++) {
          let n = id(i, 0, k); u[n - sy] = u[n]; u[n - 2 * sy] = u[n + sy]; w[n - sy] = w[n]; w[n - 2 * sy] = w[n + sy]; v[n] = 0; v[n - sy] = -v[n + sy]; v[n - 2 * sy] = -v[n + 2 * sy];
          n = id(i, ny, k); u[n] = u[n + sy] = u[n - sy]; w[n] = w[n + sy] = w[n - sy]; v[n] = 0; v[n + sy] = -v[n - sy];
        }
        for (let j = -2; j < ny + 2; j++) {
          let n = id(i, j, 0); u[n - 1] = u[n]; u[n - 2] = u[n + 1]; v[n - 1] = v[n]; v[n - 2] = v[n + 1]; w[n] = 0; w[n - 1] = -w[n + 1]; w[n - 2] = -w[n + 2];
          n = id(i, j, nz); u[n] = u[n + 1] = u[n - 1]; v[n] = v[n + 1] = v[n - 1]; w[n] = 0; w[n + 1] = -w[n - 1];
        }
      }
      for (let m = 0; m < sx; m++) { // inlet, then outlet
        for (let i = 0; i < 3; i++) { u[i * sx + m] = 1; if (i < 2) { v[i * sx + m] = 0; w[i * sx + m] = 0; } }
        const o = (nx + 2) * sx + m; u[o + sx] = u[o + 2 * sx] = u[o]; v[o] = v[o + sx] = v[o + 2 * sx] = v[o - sx]; w[o] = w[o + sx] = w[o + 2 * sx] = w[o - sx];
      }
    }
    edges();

    const slope = (f, n, s, a) => (a > 0 ? a * (2 * f[n + s] + 3 * f[n] - 6 * f[n - s] + f[n - 2 * s]) : a * (-f[n + 2 * s] + 6 * f[n + s] - 3 * f[n] - 2 * f[n - s]));
    const DT = 0.36 * h, rx = DX.map((d) => 1 / (6 * d)), ry = DY.map((d) => 1 / (6 * d)), rz = DZ.map((d) => 1 / (6 * d)), gx = GX.map((d) => 1 / (6 * d)), gy = GY.map((d) => 1 / (6 * d)), gz = GZ.map((d) => 1 / (6 * d));

    // Wings: the air each one works on, and how hard it pushes (see wingForces)
    const foils = wings.map((g) => {
      const list = []; let sum = 0;
      for (let i = 1; i < nx; i++) for (let j = 0; j < ny; j++) for (let k = 0; k < nz; k++) {
        const n = id(i, j, k), dx = (nose - CX[i] - g.x) / Math.max(g.chord / 2, h), dy = (CY[j] - g.y) / (h * 0.9);
        if (!open[n] || CZ[k] > g.span / 2 + h * 0.3 || dx * dx + dy * dy > 4) continue;
        const e = Math.exp(-dx * dx - dy * dy) * DX[i] * DY[j] * DZ[k]; list.push(n, e); sum += e;
      }
      const AR = g.span / g.chord * (1 + 1.9 * (g.plate || 0) / g.span); // end plates act like extra span
      return { ...g, AR, list, sum: sum || 1, speed: 1, lift: 0, drag: 0 };
    });
    function wingForces(dt) {
      for (const g of foils) {
        let us = 0, vs = 0; for (let m = 0; m < g.list.length; m += 2) { const n = g.list[m]; us += (u[n] + u[n + sx]) / 2 * g.list[m + 1]; vs += (v[n] + v[n + sy]) / 2 * g.list[m + 1]; }
        const U = Math.max(0, us / g.sum), V = vs / g.sum, S = g.span * g.chord;
        // Downforce wing: nose-down angle, less what the air already rises by. It stalls beyond a lift of 1.8.
        const flowAngle = Math.atan2(V, Math.max(U, 0.2)), slopeCL = 2 * Math.PI * g.AR / (g.AR + 2);
        const cl = Math.max(-0.4, Math.min(1.8, slopeCL * (g.angle + 0.07 - flowAngle * 0.5))), cd = 0.012 + cl * cl / (Math.PI * 0.9 * g.AR);
        const press = 0.5 * U * U * S; g.lift += (press * cl - g.lift) * 0.1; g.drag += (press * cd - g.drag) * 0.1;
        const kx = -g.drag / 2 / g.sum * dt, ky = g.lift / 2 / g.sum * dt; // half the wing pushes on half the air
        for (let m = 0; m < g.list.length; m += 2) { const n = g.list[m], f = g.weight[m / 2] / 2; u[n] += kx * f; u[n + sx] += kx * f; if (oV[n]) v[n] += ky * f; if (oV[n + sy]) v[n + sy] += ky * f; }
      }
    }
    for (const g of foils) { // force per unit of air, strongest at the wing
      g.weight = []; let m = 0;
      for (let i = 1; i < nx; i++) for (let j = 0; j < ny; j++) for (let k = 0; k < nz; k++) if (m < g.list.length && g.list[m] === id(i, j, k)) { g.weight.push(g.list[m + 1] / (DX[i] * DY[j] * DZ[k])); m += 2; }
    }

    const mu = u.slice(), mv = F(), mw = F(), mq = F();
    let steps = 0, friction = 0;
    function step(sweeps = 8) {
      // 1. Air carries its own motion along
      for (let i = 0; i <= nx; i++) for (let j = 0; j <= ny; j++) {
        let n = id(i, j, 0);
        const inX = i < nx, inY = j < ny, a = gx[i], b = inY ? ry[j] : 0, c = inX ? rx[i] : 0, d = gy[j];
        for (let k = 0; k <= nz; k++, n++) {
          const inZ = k < nz;
          if (i > 0 && inY && inZ && oU[n]) nu[n] = -(slope(u, n, sx, u[n]) * a + slope(u, n, sy, (v[n] + v[n + sy] + v[n - sx] + v[n - sx + sy]) / 4) * b + slope(u, n, 1, (w[n] + w[n + 1] + w[n - sx] + w[n - sx + 1]) / 4) * rz[k]);
          if (inX && inZ && oV[n]) nv[n] = -(slope(v, n, sx, (u[n] + u[n + sx] + u[n - sy] + u[n - sy + sx]) / 4) * c + slope(v, n, sy, v[n]) * d + slope(v, n, 1, (w[n] + w[n + 1] + w[n - sy] + w[n - sy + 1]) / 4) * rz[k]);
          if (inX && inY && oW[n]) nw[n] = -(slope(w, n, sx, (u[n] + u[n + sx] + u[n - 1] + u[n - 1 + sx]) / 4) * c + slope(w, n, sy, (v[n] + v[n + sy] + v[n - 1] + v[n - 1 + sy]) / 4) * b + slope(w, n, 1, w[n]) * gz[k]);
        }
      }
      const p = steps ? 1.5 * DT : DT, r = steps ? -0.5 * DT : 0; // two-step time scheme
      for (let n = 0; n < size; n++) { u[n] += p * nu[n] + r * ou[n]; v[n] += p * nv[n] + r * ov[n]; w[n] += p * nw[n] + r * ow[n]; }
      [nu, ou] = [ou, nu]; [nv, ov] = [ov, nv]; [nw, ow] = [ow, nw];
      if (foils.length) wingForces(DT);

      // 2. Skin friction slows the air next to the car
      friction = 0;
      for (const c of walls) {
        const n = c.n, a = (u[n] + u[n + sx]) / 2, b = (v[n] + v[n + sy]) / 2, e = (w[n] + w[n + 1]) / 2, speed = Math.sqrt(a * a + b * b + e * e);
        const rub = 0.5 * FRICTION * speed * c.s, f = 1 / (1 + rub * DT / c.v / 2);
        friction += rub * a; u[n] *= f; u[n + sx] *= f; v[n] *= f; v[n + sy] *= f; w[n] *= f; w[n + 1] *= f;
      }
      zero(u, noU); zero(v, noV); zero(w, noW);
      // Air leaves at the rate it enters
      { let out = 0, area = 0; const o = id(nx, 0, 0); for (let j = 0; j < ny; j++) for (let k = 0; k < nz; k++) { const n = o + j * sy + k, m = areaX[j * nz + k]; u[n] = Math.max(0, u[n]); out += u[n] * m; area += m; } const fix = 1 - out / area; for (let j = 0; j < ny; j++) for (let k = 0; k < nz; k++) u[o + j * sy + k] += fix; }

      // 3. Find the pressure that stops air piling up anywhere
      for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) for (let k = 0, n = id(i, j, 0); k < nz; k++, n++) {
        div[n] = (oU[n + sx] * u[n + sx] - oU[n] * u[n]) * DY[j] * DZ[k] + ((oV[n + sy] * v[n + sy] - oV[n] * v[n]) * DZ[k] + (oW[n + 1] * w[n + 1] - oW[n] * w[n]) * DY[j]) * DX[i];
      }
      for (let round = 0; round < sweeps; round++) for (let c = 0; c < 2; c++) {
        const list = c ? black : red;
        for (let m = 0; m < list.length; m++) {
          const n = list[m];
          q[n] += 1.75 * ((aU[n] * q[n - sx] + aU[n + sx] * q[n + sx] + aV[n] * q[n - sy] + aV[n + sy] * q[n + sy] + aW[n] * q[n - 1] + aW[n + 1] * q[n + 1] - div[n]) * inv[n] - q[n]);
        }
      }
      for (let i = 0; i <= nx; i++) for (let j = 0; j < ny; j++) for (let k = 0, n = id(i, j, 0); k < nz; k++, n++) {
        if (i > 0 && oU[n]) u[n] -= (q[n] - q[n - sx]) / GX[i];
        if (i < nx) { if (oV[n]) v[n] -= (q[n] - q[n - sy]) / GY[j]; if (oW[n]) w[n] -= (q[n] - q[n - 1]) / GZ[k]; }
      }
      fill(u, inU); fill(v, inV); fill(w, inW);
      edges();
      steps++;
      if (steps % 4 === 0) { // running average, which is what a smoke picture shows
        const k = Math.min(0.5, 4 * DT / 2.5), blendIn = (m, f) => { for (let n = 0; n < size; n++) m[n] += (f[n] - m[n]) * k; };
        blendIn(mu, u); blendIn(mv, v); blendIn(mw, w); blendIn(mq, q);
      }
    }

    // Start from the air of a coarser run instead of from still conditions
    function startFrom(c) {
      const o = {};
      for (let i = 0; i <= nx; i++) for (let j = 0; j <= ny; j++) for (let k = 0; k <= nz; k++) {
        const n = id(i, j, k), x = nose - X[i], cx = nose - (CX[i] ?? X[i]), cy = CY[j] ?? Y[j], cz = CZ[k] ?? Z[k];
        if (oU[n] && i) u[n] = -c.velocity(x, cy, cz, o).x;
        if (oV[n]) v[n] = c.velocity(cx, Y[j], cz, o).y;
        if (oW[n]) w[n] = c.velocity(cx, cy, Z[k], o).z;
        if (open[n]) q[n] = (c.pressure(cx, cy, cz) || 0) * DT / 2;
      }
      fill(u, inU); fill(v, inV); fill(w, inW); edges();
      mu.set(u); mv.set(v); mw.set(w); mq.set(q);
    }

    // ---------- Reading the result ----------
    const table = (A) => { // quick position -> cell lookup on the uneven grid
      const lo = A[0], hi = A[A.length - 1], M = 2048, t = new Int16Array(M + 1); for (let m = 0, i = 0; m <= M; m++) { const x = lo + (hi - lo) * m / M; while (i < A.length - 2 && A[i + 1] <= x) i++; t[m] = i; }
      return (x) => { if (x <= lo) return 0; if (x >= hi) return A.length - 1 - 1e-6; let i = t[((x - lo) / (hi - lo) * M) | 0]; while (i < A.length - 2 && A[i + 1] <= x) i++; return i + (x - A[i]) / (A[i + 1] - A[i]); };
    };
    const fx = table(X), fy = table(Y), fz = table(Z);
    function blend(f, a, b, c) { // a, b, c: position in array cells, spare layers included
      const i = Math.floor(a), j = Math.floor(b), k = Math.floor(c), n = id(i, j, k), p = a - i, r = b - j, s = c - k, t = 1 - s, m = n + sx;
      return ((f[n] * t + f[n + 1] * s) * (1 - r) + (f[n + sy] * t + f[n + sy + 1] * s) * r) * (1 - p) + ((f[m] * t + f[m + 1] * s) * (1 - r) + (f[m + sy] * t + f[m + sy + 1] * s) * r) * p;
    }
    // Averaged air velocity at a point in car coordinates (the wind blows towards -x).
    function velocity(x, y, z, out) {
      const a = fx(nose - x), b = fy(Math.max(y, 0)), c = fz(Math.abs(z));
      out.x = -blend(mu, a, b - 0.5, c - 0.5); out.y = blend(mv, a - 0.5, b, c - 0.5); out.z = blend(mw, a - 0.5, b - 0.5, c) * (z < 0 ? -1 : 1);
      return out;
    }
    const CP = 2 / DT; // turns q into a pressure coefficient: 0 = undisturbed, 1 = air brought to rest
    function pressure(x, y, z) { // from the open cells around a point; null deep inside the car
      const a = fx(nose - x) - 0.5, b = fy(Math.max(y, 0)) - 0.5, c = fz(Math.abs(z)) - 0.5, i0 = Math.floor(a), j0 = Math.floor(b), k0 = Math.floor(c);
      let sum = 0, weight = 0;
      for (let i = i0; i <= i0 + 1; i++) for (let j = j0; j <= j0 + 1; j++) for (let k = k0; k <= k0 + 1; k++) {
        const n = id(Math.max(0, Math.min(nx - 1, i)), Math.max(0, Math.min(ny - 1, j)), Math.max(0, Math.min(nz - 1, k)));
        if (!open[n]) continue;
        const t = (1 - Math.abs(a - i)) * (1 - Math.abs(b - j)) * (1 - Math.abs(c - k)) + 1e-4; sum += mq[n] * t; weight += t;
      }
      return weight ? sum / weight * CP : null;
    }
    const blocked = (x, y, z) => shape.solid(x, y, Math.abs(z));
    // Coefficients for the whole car, right now. Lift is upwards.
    function forces() {
      let fxs = 0, fys = 0;
      for (const c of walls) { const p = q[c.n] / DT; fxs -= p * c.ax; fys -= p * c.ay; }
      const body = 2 / shape.area * 2, wingLift = foils.reduce((t, g) => t + g.lift, 0), wingDrag = foils.reduce((t, g) => t + g.drag, 0);
      return { cd: (fxs + friction) * body + wingDrag * 2 / shape.area, cl: fys * body - wingLift * 2 / shape.area, pressureDrag: fxs * body, frictionDrag: friction * body,
        wingDrag: wingDrag * 2 / shape.area, wingLift: -wingLift * 2 / shape.area, area: shape.area };
    }
    function wakeVolume() { // cubic metres of air that has lost over a third of its energy to the car
      let total = 0;
      for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) for (let k = 0; k < nz; k++) {
        const n = id(i, j, k); if (!open[n] || CX[i] > tail + 4) continue;
        const a = (mu[n] + mu[n + sx]) / 2, b = (mv[n] + mv[n + sy]) / 2, c = (mw[n] + mw[n + 1]) / 2;
        if (mq[n] * CP + a * a + b * b + c * c < 0.65) total += 2 * DX[i] * DY[j] * DZ[k];
      }
      return total;
    }
    return { step, wakeVolume, velocity, pressure, blocked, forces, startFrom, nose, back: shape.x0, h, DT, cells: red.length + black.length, get steps() { return steps; },
      leak() { let m = 0; for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) for (let k = 0, n = id(i, j, 0); k < nz; k++, n++) if (open[n]) m = Math.max(m, Math.abs((oU[n + sx] * u[n + sx] - oU[n] * u[n]) * DY[j] * DZ[k] + ((oV[n + sy] * v[n + sy] - oV[n] * v[n]) * DZ[k] + (oW[n + 1] * w[n + 1] - oW[n] * w[n]) * DY[j]) * DX[i]) / Math.min(DY[j] * DZ[k], DX[i] * DZ[k], DX[i] * DY[j])); return m; } };
  }

  // ---------- What the wind-tunnel view draws ----------
  // Paths of smoke released ahead of the car, as ribbons: two vertices per point.
  function traceLines(flow, { lines, points }) {
    const pos = new Float32Array(lines * points * 6), dir = new Float32Array(lines * points * 6), info = new Float32Array(lines * points * 8);
    const p = { x: 0, y: 0, z: 0 }, a = {}, b = {}, L = flow.nose - flow.back, across = 19, rows = lines / across, STEP = 12 / points;
    const heights = [0.1, 0.27, 0.45, 0.63, 0.82, 1.02, 1.25, 1.6];
    for (let l = 0; l < lines; l++) {
      const row = Math.floor(l / across), col = l % across;
      p.x = flow.nose + 2.5; p.y = heights[Math.floor(row * heights.length / rows)]; p.z = (col - (across - 1) / 2) * 0.155 + (row % 2) * 0.05;
      let t = 0, dead = false, reach = 0;
      for (let i = 0; i < points; i++) {
        const k = (l * points + i) * 2;
        flow.velocity(p.x, p.y, p.z, a);
        const speed = Math.hypot(a.x, a.y, a.z), cp = flow.pressure(p.x, p.y, p.z) || 0;
        if (!dead) reach = i;
        for (let s = 0; s < 2; s++) {
          const m = (k + s) * 3, o = (k + s) * 4;
          pos[m] = p.x; pos[m + 1] = p.y; pos[m + 2] = p.z; dir[m] = a.x || -1; dir[m + 1] = a.y; dir[m + 2] = a.z;
          info[o] = s ? 1 : -1; info[o + 1] = t; info[o + 2] = cp; info[o + 3] = l + 0.9;
        }
        if (dead || speed < 0.03 || p.x < flow.nose - L - 5.2) { dead = true; continue; }
        const d = STEP * Math.min(1.1, 0.35 + speed); // look half a step ahead, then take the full step
        flow.velocity(p.x + a.x * d / 2 / speed, p.y + a.y * d / 2 / speed, p.z + a.z * d / 2 / speed, b);
        const s2 = Math.hypot(b.x, b.y, b.z) || 1;
        let x = p.x + b.x * d / s2, y = Math.max(0.03, p.y + b.y * d / s2), z = p.z + b.z * d / s2;
        if (flow.blocked(x, y, z)) { // smoke that touches the car slides along it
          const out = p.z < 0 ? -1 : 1, way = [[0.05, 0], [0, 0.05 * out], [0.1, 0], [0, 0.1 * out], [-0.06, 0], [0.18, 0]].find(([dy, dz]) => !flow.blocked(x, y + dy, z + dz));
          if (!way) { dead = true; continue; }
          y = Math.max(0.03, y + way[0]); z += way[1];
        }
        t += d / Math.max(speed, 0.12); p.x = x; p.y = y; p.z = z;
      }
      for (let i = Math.max(0, reach - 7); i < points; i++) for (let s = 0; s < 2; s++) info[((l * points + i) * 2 + s) * 4 + 3] = l + Math.max(0, Math.min(0.9, (reach - i) / 7 * 0.06)); // fade the tail
    }
    return { pos, dir, info };
  }

  // Short paths through air that has lost energy to the car (total pressure below 65%): its wake.
  function traceWake(flow, { count, length }) {
    const path = new Float32Array(count * length * 3), loss = new Float32Array(count), a = {}, dt = 0.075;
    let seed = 7; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (let c = 0, tries = 0; c < count && tries < count * 60; tries++) {
      let x = flow.nose - 0.3 - rnd() * (flow.nose - flow.back + 3.6), y = 0.04 + rnd() * 1.7, z = (rnd() - 0.5) * 2.9;
      if (flow.blocked(x, y, z)) continue;
      flow.velocity(x, y, z, a);
      const total = (flow.pressure(x, y, z) ?? 1) + a.x * a.x + a.y * a.y + a.z * a.z;
      if (total > 0.65) continue;
      loss[c] = Math.min(1, (1 - total) * 0.9);
      for (let i = 0; i < length; i++) {
        path[(c * length + i) * 3] = x; path[(c * length + i) * 3 + 1] = y; path[(c * length + i) * 3 + 2] = z;
        flow.velocity(x, y, z, a);
        const nx = x + a.x * dt, ny = Math.max(0.02, y + a.y * dt), nz = z + a.z * dt; if (!flow.blocked(nx, ny, nz)) { x = nx; y = ny; z = nz; }
      }
      c++;
    }
    return { path, loss };
  }

  function paintBody(flow, verts, normals) { // pressure just outside each point of the bodywork
    const cp = new Float32Array(verts.length / 3);
    for (let i = 0; i < cp.length; i++) {
      const m = i * 3, d = flow.h * 0.6;
      cp[i] = flow.pressure(verts[m] + normals[m] * d, verts[m + 1] + normals[m + 1] * d, verts[m + 2] + normals[m + 2] * d) ?? 0;
    }
    return cp;
  }

  // The whole job: a quick coarse answer first, then a finer one if this device is fast enough.
  // job: { tris, verts, normals, wings, fine, draw: { lines, points, count, length } }
  // Call the returned function over and over; it does a little work, sends pictures, and says when it is done.
  function airJob(job, send) {
    const shape = solidShape(job.tris), STAGES = job.fine ? [[0.14, 6.5], [0.1, 9]] : [[0.14, 9]];
    let stage = 0, flow = null, n = 0, spent = 0;
    const picture = (progress) => {
      const l = traceLines(flow, job.draw), w = traceWake(flow, job.draw), cp = paintBody(flow, job.verts, job.normals);
      send({ progress, ...l, ...w, cp }, [l.pos.buffer, l.dir.buffer, l.info.buffer, w.path.buffer, w.loss.buffer, cp.buffer]);
    };
    return function work() {
      const [h, time] = STAGES[stage];
      if (!flow || flow.h !== h) { const next = createAirflow(shape, { h, wings: job.wings }); if (flow) next.startFrom(flow); flow = next; n = Math.round(time / flow.DT); spent = 0; }
      const t = Date.now(); flow.step(); spent += Date.now() - t;
      if (flow.steps < n) { if (flow.steps % Math.round(n / 5) === 0) picture((stage + flow.steps / n) / STAGES.length); return true; }
      const slow = spent / n > 25; stage = slow ? STAGES.length : stage + 1; // the fine grid takes several times longer
      picture(stage >= STAGES.length ? 1 : stage / STAGES.length);
      return stage < STAGES.length;
    };
  }

  Object.assign(R, { solidShape, createAirflow, traceLines, traceWake, paintBody, airJob });
};
RushIT.aeroCode(RushIT);

// Everything above, away from the main thread so the picture never stutters. Returns a function that stops it.
RushIT.runAirflow = function (job, onPicture) {
  let stopped = false, worker = null, timer = 0;
  const here = () => { // no worker available: one step between frames
    const work = RushIT.airJob(job, (p) => { if (!stopped) onPicture(p); });
    (function go() { if (!stopped && work()) timer = setTimeout(go, 8); })();
  };
  try {
    const url = URL.createObjectURL(new Blob([`const R = {}; (${RushIT.aeroCode})(R);
      onmessage = ({ data }) => { const work = R.airJob(data, (p, move) => postMessage(p, move)); while (work()); };`], { type: 'text/javascript' }));
    let heard = false;
    worker = new Worker(url);
    worker.onmessage = ({ data }) => { heard = true; if (stopped) return; onPicture(data); if (data.progress >= 1) worker.terminate(); };
    worker.onerror = (e) => { e.preventDefault(); worker.terminate(); if (!stopped && !heard) here(); };
    worker.postMessage(job);
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  } catch { here(); }
  return () => { stopped = true; clearTimeout(timer); if (worker) worker.terminate(); };
};
