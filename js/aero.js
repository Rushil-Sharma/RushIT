// A small airflow simulation: incompressible flow through a coarse grid of cells,
// some of them blocked by the car. It is an honest calculation on the car's shape,
// but far too coarse for real aerodynamic figures. Use it to look at, not to quote.
//
// Only the right half is solved (cars are symmetrical). i runs with the wind,
// j up, k out from the centre line. Wind speed is 1.
(globalThis.RushIT = globalThis.RushIT || {}).aeroCode = function (R) { // also run as text inside a worker
  // tris: x, y, z of each triangle corner, car facing +x. Returns blocked cells.
  function voxelise(tris, g) {
    const { nx, ny, nz, h, front } = g, skin = new Uint8Array(nx * ny * nz), at = (i, j, k) => (i * ny + j) * nz + k;
    for (let t = 0; t < tris.length; t += 9) {
      const [ax, ay, az, bx, by, bz, cx, cy, cz] = tris.subarray(t, t + 9);
      if (Math.max(az, bz, cz) < 0) continue;
      const size = Math.max(Math.hypot(bx - ax, by - ay, bz - az), Math.hypot(cx - ax, cy - ay, cz - az), Math.hypot(cx - bx, cy - by, cz - bz));
      const n = Math.max(1, Math.ceil(size / (h * 0.5)));
      for (let a = 0; a <= n; a++) for (let b = 0; b <= n - a; b++) {
        const p = a / n, q = b / n, r = 1 - p - q;
        const i = Math.floor((front - (ax * r + bx * p + cx * q)) / h), j = Math.floor((ay * r + by * p + cy * q) / h), z = az * r + bz * p + cz * q;
        if (z >= 0 && i >= 0 && i < nx && j >= 0 && j < ny && z < nz * h) skin[at(i, j, Math.floor(z / h))] = 1;
      }
    }
    // Fill the inside: anything with bodywork above, outboard, ahead and behind.
    const solid = skin.slice(), seen = (n, get, mark) => { let hit = 0; for (let a = 0; a < n; a++) { if (hit) mark(a); if (get(a)) hit = 1; } };
    const count = new Uint8Array(skin.length);
    for (let i = 0; i < nx; i++) for (let k = 0; k < nz; k++) seen(ny, (a) => skin[at(i, ny - 1 - a, k)], (a) => count[at(i, ny - 1 - a, k)]++);
    for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) seen(nz, (a) => skin[at(i, j, nz - 1 - a)], (a) => count[at(i, j, nz - 1 - a)]++);
    for (let j = 0; j < ny; j++) for (let k = 0; k < nz; k++) {
      seen(nx, (a) => skin[at(a, j, k)], (a) => count[at(a, j, k)]++);
      seen(nx, (a) => skin[at(nx - 1 - a, j, k)], (a) => count[at(nx - 1 - a, j, k)]++);
    }
    for (let c = 0; c < solid.length; c++) if (count[c] === 4) solid[c] = 1;
    return solid;
  }

  function createAirflow(solid, g) {
    const { nx, ny, nz, h, front } = g, sy = nz + 1, sx = (ny + 1) * (nz + 1), size = (nx + 1) * sx;
    // Velocities sit on cell faces, pressure in cell centres.
    let u = new Float32Array(size), v = new Float32Array(size), w = new Float32Array(size);
    let u2 = new Float32Array(size), v2 = new Float32Array(size), w2 = new Float32Array(size);
    // Pressure has one spare slab in front, and stays 0 in blocked cells, so the solver needs no tests.
    const q = new Float32Array(size + sx), div = new Float32Array(size), block = new Uint8Array(size).fill(1);
    for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) for (let k = 0; k < nz; k++) block[i * sx + j * sy + k] = solid[(i * ny + j) * nz + k];
    let cells = [[], []]; // open cells, in two alternating colours
    for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) for (let k = 0; k < nz; k++) { const c = i * sx + j * sy + k; if (!block[c]) cells[(i + j + k) & 1].push(c); }
    cells = cells.map((list) => Int32Array.from(list));
    const share = new Float32Array(size); // 1 / number of open neighbours
    for (const list of cells) for (const n of list) {
      const open = (n >= sx && !block[n - sx]) + (n >= (nx - 1) * sx || !block[n + sx]) + (n % sx >= sy && !block[n - sy]) + !block[n + sy] + (n % sy > 0 && !block[n - 1]) + !block[n + 1];
      share[n] = open ? 1 / open : 0;
    }
    const DT = 1.4; // cells travelled per step at wind speed

    function tri(f, x, y, z, mx, my, mz) { // blend of the 8 values around a point, in array coordinates
      x = x < 0 ? 0 : x > mx ? mx : x; y = y < 0 ? 0 : y > my ? my : y; z = z < 0 ? 0 : z > mz ? mz : z;
      const i = Math.min(x | 0, mx - 1), j = Math.min(y | 0, my - 1), k = Math.min(z | 0, mz - 1), a = x - i, b = y - j, c = z - k, n = i * sx + j * sy + k;
      const m = n + sx, d = 1 - c;
      return ((f[n] * d + f[n + 1] * c) * (1 - b) + (f[n + sy] * d + f[n + sy + 1] * c) * b) * (1 - a) +
        ((f[m] * d + f[m + 1] * c) * (1 - b) + (f[m + sy] * d + f[m + sy + 1] * c) * b) * a;
    }
    const shut = [[], [], []]; // faces no air passes through, for u, v and w
    for (let i = 0; i <= nx; i++) for (let j = 0; j <= ny; j++) for (let k = 0; k <= nz; k++) {
      const n = i * sx + j * sy + k;
      if (i > 0 && i < nx && (block[n] || block[n - sx])) shut[0].push(n);
      if (j === 0 || block[n] || block[n - sy]) shut[1].push(n);
      if (k === 0 || block[n] || block[n - 1]) shut[2].push(n);
    }
    const [shutU, shutV, shutW] = shut.map((l) => Int32Array.from(l));
    const walls = () => {
      u.fill(1, 0, sx);
      for (let m = 0; m < shutU.length; m++) u[shutU[m]] = 0;
      for (let m = 0; m < shutV.length; m++) v[shutV[m]] = 0;
      for (let m = 0; m < shutW.length; m++) w[shutW[m]] = 0;
    };
    for (let n = 0; n < size; n++) u[n] = 1;
    walls();

    let steps = 0;
    function step() {
      // Carry the velocity along with the air
      for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) for (let k = 0; k < nz; k++) {
        const n = i * sx + j * sy + k;
        if (i > 0) {
          const b = (v[n] + v[n + sy] + v[n - sx] + v[n - sx + sy]) / 4, c = (w[n] + w[n + 1] + w[n - sx] + w[n - sx + 1]) / 4;
          u2[n] = tri(u, i - u[n] * DT, j - b * DT, k - c * DT, nx, ny - 1, nz - 1);
        }
        if (j > 0) {
          const a = (u[n] + u[n + sx] + u[n - sy] + u[n - sy + sx]) / 4, c = (w[n] + w[n + 1] + w[n - sy] + w[n - sy + 1]) / 4;
          v2[n] = tri(v, i - a * DT, j - v[n] * DT, k - c * DT, nx - 1, ny, nz - 1);
        }
        if (k > 0) {
          const a = (u[n] + u[n + sx] + u[n - 1] + u[n - 1 + sx]) / 4, b = (v[n] + v[n + sy] + v[n - 1] + v[n - 1 + sy]) / 4;
          w2[n] = tri(w, i - a * DT, j - b * DT, k - w[n] * DT, nx - 1, ny - 1, nz);
        }
      }
      for (let j = 0; j < ny; j++) for (let k = 0; k < nz; k++) { const n = nx * sx + j * sy + k; u2[n] = u2[n - sx]; }
      [u, u2, v, v2, w, w2] = [u2, u, v2, v, w2, w];
      walls();
      // Find the pressure that stops air piling up anywhere, and let it push
      for (const list of cells) for (let m = 0; m < list.length; m++) { const n = list[m]; div[n] = u[n + sx] - u[n] + v[n + sy] - v[n] + w[n + 1] - w[n]; }
      const last = (nx - 1) * sx;
      for (let round = 0; round < 14; round++) for (let c = 0; c < 2; c++) {
        const list = cells[c];
        for (let m = 0; m < list.length; m++) {
          const n = list[m], o = n + sx;
          q[o] += 1.7 * ((q[o - sx] + q[o + sx] + q[o - sy] + q[o + sy] + q[o - 1] + q[o + 1] - div[n]) * share[n] - q[o]);
        }
      }
      for (const list of cells) for (let m = 0; m < list.length; m++) {
        const n = list[m], p = q[n + sx];
        if (n >= sx && !block[n - sx]) u[n] -= p - q[n];
        if (n >= last) u[n + sx] += p;
        if (n % sx >= sy && !block[n - sy]) v[n] -= p - q[n + sx - sy];
        if (n % sy && !block[n - 1]) w[n] -= p - q[n + sx - 1];
      }
      steps++;
    }

    const CP = 2 / DT; // turns q into a pressure coefficient (0 = undisturbed, 1 = air brought to rest)
    const index = (x, y, z) => { const i = Math.floor((front - x) / h), j = Math.floor(y / h), k = Math.floor(Math.abs(z) / h); return i < 0 || j < 0 || i >= nx || j >= ny || k >= nz ? -1 : i * sx + j * sy + k; };
    const blocked = (x, y, z) => { const n = index(x, y, z); return n >= 0 && block[n] === 1; };
    // Air velocity at a point in car coordinates (wind blows towards -x).
    function velocity(x, y, z, out) {
      const a = (front - x) / h, b = y / h, c = Math.abs(z) / h;
      out.x = -tri(u, a, b - 0.5, c - 0.5, nx, ny - 1, nz - 1);
      out.y = tri(v, a - 0.5, b, c - 0.5, nx - 1, ny, nz - 1);
      out.z = tri(w, a - 0.5, b - 0.5, c, nx - 1, ny - 1, nz) * (z < 0 ? -1 : 1);
      return out;
    }
    function pressure(x, y, z) { // average of the open cells around a point
      const a = (front - x) / h - 0.5, b = y / h - 0.5, c = Math.abs(z) / h - 0.5; let sum = 0, weight = 0;
      for (let i = Math.floor(a); i <= Math.floor(a) + 1; i++) for (let j = Math.floor(b); j <= Math.floor(b) + 1; j++) for (let k = Math.floor(c); k <= Math.floor(c) + 1; k++) {
        if (i < 0 || j < 0 || i >= nx || j >= ny || k >= nz) continue;
        const n = i * sx + j * sy + Math.max(k, 0), t = (1 - Math.abs(a - i)) * (1 - Math.abs(b - j)) * (1 - Math.abs(c - k)) + 1e-4;
        if (!block[n]) { sum += q[n + sx] * t; weight += t; }
      }
      return weight ? sum / weight * CP : null;
    }
    // Pressure pushing on the blocked cells, per unit of frontal area. For comparing shapes only.
    function forces() {
      let drag = 0, lift = 0, slow = 0; const face = new Set();
      for (let i = 1; i < nx - 1; i++) for (let j = 0; j < ny; j++) for (let k = 0; k < nz; k++) {
        const n = i * sx + j * sy + k;
        if (block[n]) { face.add(j * sy + k); continue; }
        const p = q[n + sx];
        if (block[n + sx]) drag += p; if (block[n - sx]) drag -= p;
        if (j < ny - 1 && block[n + sy]) lift += p; if (j && block[n - sy]) lift -= p;
        slow += Math.max(0, 0.7 - u[n]);
      }
      const area = face.size || 1;
      return { drag: drag * CP / area, downforce: -lift * CP / area, wake: slow / area, area: area * 2 * h * h };
    }
    // Copies of the current air, and a way to show air computed elsewhere.
    const snapshot = () => ({ u: u.slice(), v: v.slice(), w: w.slice(), q: q.slice(), steps });
    const adopt = (s) => { u = s.u; v = s.v; w = s.w; q.set(s.q); steps = s.steps; };
    return { step, velocity, pressure, blocked, forces, snapshot, adopt, get steps() { return steps; },
      leak() { let m = 0; for (const list of cells) for (const n of list) m = Math.max(m, Math.abs(u[n + sx] - u[n] + v[n + sy] - v[n] + w[n + 1] - w[n])); return m; } };
  }

  Object.assign(R, { voxelise, createAirflow });
};
RushIT.aeroCode(RushIT);

// Runs the simulation in the background. onAir(flow) is called as the air develops.
// Returns a function that stops it.
RushIT.runAirflow = function (tris, grid, steps, onAir) {
  const solid = RushIT.voxelise(tris, grid), flow = RushIT.createAirflow(solid, grid), EVERY = 10;
  let stopped = false, worker = null, timer = 0;
  const here = () => { // no worker available: a step at a time between frames
    const go = () => { if (stopped) return; flow.step(); if (flow.steps % EVERY === 0) onAir(flow); if (flow.steps < steps) timer = setTimeout(go, 8); };
    go();
  };
  try {
    const url = URL.createObjectURL(new Blob([`const R = {}; (${RushIT.aeroCode})(R);
      onmessage = ({ data: d }) => { const f = R.createAirflow(d.solid, d.grid);
        while (f.steps < d.steps) { f.step(); if (f.steps % ${EVERY} === 0) { const s = f.snapshot(); postMessage(s, [s.u.buffer, s.v.buffer, s.w.buffer, s.q.buffer]); } } };`], { type: 'text/javascript' }));
    worker = new Worker(url);
    worker.onmessage = ({ data }) => { if (stopped) return; flow.adopt(data); onAir(flow); if (data.steps >= steps) worker.terminate(); };
    worker.onerror = (e) => { e.preventDefault(); worker.terminate(); if (!stopped && !flow.steps) here(); };
    worker.postMessage({ solid, grid, steps });
    URL.revokeObjectURL(url);
  } catch { here(); }
  return () => { stopped = true; clearTimeout(timer); if (worker) worker.terminate(); };
};
