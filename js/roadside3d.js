// Buildings, garages and parked cars beside the track. A new random set is made each time a track is loaded.
// planRoadside picks the spots; buildRoadside makes the models. Everything of one kind of material in an area
// ends up in one mesh, so dozens of detailed buildings cost only a few draws.
(function (R) {
  const T = THREE_OR_NOTHING(), U = 0.1;
  function THREE_OR_NOTHING() { return typeof THREE === 'undefined' ? null : THREE; } // planning alone also runs in tests

  // Footprint in metres: w along the road, d away from it. cars: how many can park there.
  const KINDS = {
    house: { w: 17, d: 15 }, garage: { w: 22, d: 19 }, lockups: { w: 21, d: 14 }, fuel: { w: 26, d: 20 }, flats: { w: 23, d: 18 },
    barn: { w: 24, d: 17 }, hut: { w: 15, d: 12 }, cabin: { w: 16, d: 14 }, depot: { w: 23, d: 16 }, carpark: { w: 20, d: 8 },
  };
  const LOCAL = {
    tree: ['house', 'garage', 'barn', 'fuel', 'house', 'lockups', 'carpark'], rock: ['garage', 'fuel', 'depot', 'house', 'carpark'],
    pine: ['cabin', 'garage', 'cabin', 'fuel', 'carpark'], palm: ['hut', 'house', 'garage', 'hut', 'fuel', 'carpark'],
    city: ['flats', 'garage', 'flats', 'fuel', 'lockups', 'flats', 'carpark'], acacia: ['hut', 'garage', 'fuel', 'depot', 'barn', 'carpark'], lava: ['depot', 'garage', 'depot', 'cabin', 'carpark'],
  };

  // blocked(x, y, gap): is something already standing there? height(x, y): ground in metres.
  function planRoadside(track, { rnd, height, blocked = () => false, few = false }) {
    const pts = track.points, sites = [], cars = [], scenery = track.def.theme.scenery, kinds = LOCAL[scenery] || LOCAL.tree;
    const FRONT = track.limit + 35; // clear of the barrier, arrow boards and lamps
    function fit(i, side, w, d, front, steepest) {
      const p = pts[i % pts.length], nx = -Math.sin(p.angle) * side, ny = Math.cos(p.angle) * side, tx = ny, ty = -nx;
      const x = p.x + nx * front, y = p.y + ny * front; let lo = Infinity, hi = -Infinity;
      for (let a = 0; a <= 6; a++) for (let b = 0; b <= 4; b++) {
        const u = (a / 6 - 0.5) * w / U, v = b / 4 * d / U, px = x + tx * u + nx * v, py = y + ty * u + ny * v;
        if (R.nearest(track, px, py).dist < track.limit + 25 || blocked(px, py, 20)) return null;
        const h = height(px, py); lo = Math.min(lo, h); hi = Math.max(hi, h);
      }
      if (hi - lo > steepest) return null;
      const spot = { x, y, nx, ny, tx, ty, w, d, base: hi + 0.06, turn: Math.atan2(nx, ny) };
      return near(x + nx * d / 2 / U, y + ny * d / 2 / U, Math.hypot(w, d) / 2 / U) ? null : spot;
    }
    const near = (x, y, r) => [...sites, ...cars].some((o) => Math.hypot(o.x + o.nx * o.d / 2 / U - x, o.y + o.ny * o.d / 2 / U - y) < r + Math.hypot(o.w, o.d) / 2 / U + 15);
    const most = few ? 14 : 72, gap = (scenery === 'city' ? 480 : 600) * Math.max(1, track.length / 1000 / most * (few ? 1.1 : 1));
    let last = '';
    for (let s = 150 + rnd() * 500; s < track.length && sites.length < most; s += gap * (0.6 + rnd() * 0.8)) {
      const i = Math.floor(s / track.length * pts.length), first = rnd() < 0.5 ? 1 : -1;
      for (let tries = 0; tries < 6; tries++) {
        const kind = kinds[Math.floor(rnd() * kinds.length)]; if (kind === last) continue;
        const spot = fit(i + tries * 4, tries % 2 ? -first : first, KINDS[kind].w, KINDS[kind].d, FRONT + rnd() * 40, 1.7);
        if (spot) { sites.push({ ...spot, kind, seed: Math.floor(rnd() * 1e9) }); last = kind; break; }
      }
    }
    for (let tries = 0, want = few ? 5 : Math.min(26, 8 + track.length / 3500); tries < want * 5 && cars.length < want; tries++) { // cars left on the grass
      const spot = fit(Math.floor(rnd() * pts.length), rnd() < 0.5 ? 1 : -1, 5.4, 3, FRONT + 5 + rnd() * 50, 0.6);
      if (spot) cars.push(spot);
    }
    return { sites, cars, blocked(x, y, gap) { // inside a footprint, or closer to it than gap?
      return [...sites, ...cars].some((o) => {
        const u = (x - o.x) * o.tx + (y - o.y) * o.ty, v = (x - o.x) * o.nx + (y - o.y) * o.ny;
        return Math.abs(u) < o.w / 2 / U + gap && v > -gap && v < o.d / U + gap;
      });
    } };
  }

  // ---------- Building parts ----------
  const SIGNS = ['Garage', 'Tyres', 'Fuel', 'Café', 'Car wash', 'Motors', 'Beach bar', 'Workshop'];
  const FACES = [[0, 1, 2, 1, 1], [0, 1, 2, -1, -1], [1, 2, 0, 1, 1], [1, 2, 0, -1, -1], [2, 0, 1, 1, 1], [2, 0, 1, -1, -1]];

  // Collects shapes. The local frame has x along the road, z away from it, and the front of the site at z = 0.
  function createKit() {
    const piles = {}, tone = new T.Color(), v = new T.Vector3(), nm = new T.Matrix3(), m = new T.Matrix4(), at = new T.Matrix4(), e = new T.Euler(), q = new T.Quaternion(), one = new T.Vector3(1, 1, 1), shapes = {};
    const site = new T.Matrix4();
    const pile = (n) => piles[n] || (piles[n] = { pos: [], nor: [], col: [], uv: [], index: [] });
    const matrix = (x, y, z, rx = 0, ry = 0, rz = 0) => m.multiplyMatrices(site, at.compose(v.set(x, y, z), q.setFromEuler(e.set(rx, ry, rz)), one));
    function vertex(p, x, y, z, nx, ny, nz) {
      v.set(x, y, z).applyMatrix4(m); p.pos.push(v.x, v.y, v.z);
      v.set(nx, ny, nz).applyMatrix3(nm).normalize(); p.nor.push(v.x, v.y, v.z); p.col.push(tone.r, tone.g, tone.b);
    }
    const kit = {
      piles, site,
      // Box by its centre in x and z, and its underside in y.
      box(w, h, d, x, y, z, color, { on = 'solid', rx, ry, rz } = {}) {
        const p = pile(on), s = [w / 2, h / 2, d / 2]; matrix(x, y + h / 2, z, rx, ry, rz); nm.getNormalMatrix(m); tone.set(color);
        for (const [a, b, c, dir] of FACES) {
          const k = p.pos.length / 3;
          for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const c3 = [0, 0, 0], n3 = [0, 0, 0]; c3[a] = s[a] * dir; c3[b] = s[b] * i * dir; c3[c] = s[c] * j; n3[a] = dir; vertex(p, ...c3, ...n3); }
          p.index.push(k, k + 1, k + 2, k, k + 2, k + 3);
        }
      },
      // Any other shape by its centre.
      add(key, make, x, y, z, color, { on = 'solid', rx, ry, rz } = {}) {
        const g = shapes[key] || (shapes[key] = make()), p = pile(on), k = p.pos.length / 3, a = g.attributes.position, n = g.attributes.normal; matrix(x, y, z, rx, ry, rz); nm.getNormalMatrix(m); tone.set(color);
        for (let i = 0; i < a.count; i++) vertex(p, a.getX(i), a.getY(i), a.getZ(i), n.getX(i), n.getY(i), n.getZ(i));
        if (g.index) for (const i of g.index.array) p.index.push(k + i); else for (let i = 0; i < a.count; i++) p.index.push(k + i);
      },
      rod(r, h, x, y, z, color, o = {}) { kit.add(`rod${r},${h}`, () => new T.CylinderGeometry(r, r, h, R.lite ? 6 : 10), x, y, z, color, o); },
      ring(r, t, x, y, z, color, o = {}) { kit.add(`ring${r},${t}`, () => new T.TorusGeometry(r, t, 6, R.lite ? 8 : 14), x, y, z, color, o); },
      // Triangular wall end, w wide and h tall, facing the +z or -z side.
      gable(w, h, t, x, y, z, color, ry = 0) {
        kit.add(`gable${w.toFixed(2)},${h.toFixed(2)},${t}`, () => { const s = new T.Shape([new T.Vector2(-w / 2, 0), new T.Vector2(w / 2, 0), new T.Vector2(0, h)]); return new T.ExtrudeGeometry(s, { depth: t, bevelEnabled: false }).translate(0, 0, -t / 2); }, x, y, z, color, { ry });
      },
      sign(n, w, h, x, y, z) { // lettering facing the road
        kit.box(w + 0.16, h + 0.16, 0.12, x, y - 0.08, z + 0.07, '#20242c');
        const p = pile('sign'), k = p.pos.length / 3; matrix(x, y + h / 2, z); nm.getNormalMatrix(m); tone.set('#ffffff');
        for (const [i, j] of [[1, 0], [0, 0], [0, 1], [1, 1]]) { vertex(p, (i - 0.5) * w, (j - 0.5) * h, 0, 0, 0, -1); p.uv.push(1 - i, 1 - (n + 1 - j) / SIGNS.length); }
        p.index.push(k, k + 1, k + 2, k, k + 2, k + 3);
      },
    };
    return kit;
  }

  const pick = (rnd, list) => list[Math.floor(rnd() * list.length)];

  // One site at the kit's current place. Returns where cars are parked: [x, z, turn].
  function construct(kind, k, rnd, night, theme) {
    const { w, d } = KINDS[kind], { box, rod, ring } = k, parked = [], trim = '#eceae4', steel = '#5b626d', dark = '#23262c';
    const glassOrLit = () => (night && rnd() < 0.55 ? ['lit', pick(rnd, ['#ffcf86', '#ffe2b0', '#ffc070'])] : ['glass', '#26343f']);
    const slab = (color) => box(w, 3, d, 0, -3, d / 2, color);
    const paving = theme.scenery === 'rock' || theme.scenery === 'acacia' ? '#8d7a62' : '#6c6f74';
    const fence = (x0, z0, x1, z1, color = '#d9d4c6') => {
      const long = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.round(long / 1.8)), ry = -Math.atan2(z1 - z0, x1 - x0);
      for (let i = 0; i <= n; i++) box(0.09, 1, 0.09, x0 + (x1 - x0) * i / n, 0, z0 + (z1 - z0) * i / n, color);
      for (const y of [0.35, 0.75]) box(long, 0.09, 0.04, (x0 + x1) / 2, y, (z0 + z1) / 2, color, { ry });
    };
    // Window with frame, sill and glazing bars. face: 0 front, 1 back, 2 left, 3 right of a block w x d.
    const window = (x, y, z, ww, hh, face = 0, frame = trim) => {
      const ry = [0, Math.PI, Math.PI / 2, -Math.PI / 2][face], out = [[0, -1], [0, 1], [-1, 0], [1, 0]][face], [on, color] = glassOrLit();
      const put = (a, b, c, u, up, lift, col, pile) => box(a, b, c, x + out[0] * lift + (face > 1 ? 0 : u), y + up, z + out[1] * lift + (face > 1 ? u : 0), col, { ry, on: pile });
      put(ww, hh, 0.06, 0, 0, 0.01, color, on);
      put(ww + 0.2, 0.1, 0.12, 0, hh, 0.05, frame); put(ww + 0.34, 0.1, 0.24, 0, -0.1, 0.1, frame);
      for (const s of [-1, 1]) put(0.1, hh, 0.12, s * (ww / 2 + 0.05), 0, 0.05, frame);
      put(0.05, hh, 0.08, 0, 0, 0.03, frame); if (hh > 1.1) put(ww, 0.05, 0.08, 0, hh * 0.55, 0.03, frame);
    };
    const door = (x, z, color, y = 0) => {
      box(1.24, 2.26, 0.12, x, y, z - 0.03, trim); box(1, 2.1, 0.12, x, y, z - 0.07, color);
      for (const up of [0.25, 1.2]) box(0.7, 0.7, 0.04, x, y + up, z - 0.14, color); rod(0.04, 0.12, x + 0.38, y + 1.05, z - 0.18, '#d8b75a', { rx: Math.PI / 2 });
      box(1.7, 0.16, 0.8, x, y - 0.02, z - 0.4, '#a8a69f');
    };
    const roller = (x, z, ww, hh, color, open) => { // workshop door made of slats, or raised with the room showing
      box(ww + 0.4, hh + 0.45, 0.16, x, 0, z - 0.02, steel); box(ww, hh, 0.1, x, 0, z - 0.07, '#0c0d10');
      const from = open ? hh - 0.5 : 0; for (let y = from; y < hh - 0.05; y += 0.25) box(ww, 0.22, 0.07, x, y, z - 0.13, color);
      if (!open) { box(0.5, 0.06, 0.06, x, 0.5, z - 0.19, dark); return; }
      box(ww * 0.9, 0.05, 0.03, x, 1.5, z - 0.13, '#59616c'); for (let i = 0; i < 4; i++) box(0.3, 0.3, 0.03, x + (i - 1.5) * ww * 0.2, 1.56, z - 0.135, pick(rnd, ['#c0392b', '#e0a030', '#2f6fb0', '#8a8f98']));
      box(ww * 0.4, 0.9, 0.03, x - ww * 0.22, 0.02, z - 0.135, '#b8322a'); for (const y of [0.25, 0.5, 0.75]) box(ww * 0.34, 0.03, 0.02, x - ww * 0.22, y, z - 0.16, '#e8e8e4');
      if (night) box(ww * 0.7, 0.08, 0.04, x, hh - 0.62, z - 0.14, '#fff4d6', { on: 'lit' });
    };
    const lamp = (x, y, z) => { box(0.24, 0.12, 0.34, x, y + 0.1, z - 0.17, dark); box(0.18, 0.05, 0.24, x, y + 0.05, z - 0.2, night ? '#fff0cc' : '#e9e6dc', { on: night ? 'lit' : 'solid' }); };
    const tyres = (x, z, n = 4) => { for (let i = 0; i < n; i++) ring(0.25, 0.1, x + (rnd() - 0.5) * 0.08, 0.11 + i * 0.2, z, '#17181b', { rx: Math.PI / 2 }); };
    const drum = (x, z, color) => { rod(0.29, 0.86, x, 0.43, z, color); for (const y of [0.05, 0.3, 0.58, 0.84]) ring(0.29, 0.02, x, y, z, dark, { rx: Math.PI / 2 }); };
    const bin = (x, z, color = '#2f6b45') => { box(1.3, 0.95, 0.8, x, 0.15, z, color); box(1.4, 0.1, 0.9, x, 1.1, z, dark, { rx: 0.06 }); for (const s of [-1, 1]) rod(0.09, 0.08, x + s * 0.5, 0.09, z - 0.3, '#111', { rz: Math.PI / 2 }); };
    const cooler = (x, y, z) => { box(1.3, 0.8, 0.9, x, y, z, '#b5b9bd'); for (let i = 0; i < 5; i++) box(1.1, 0.05, 0.03, x, y + 0.12 + i * 0.13, z - 0.46, dark); ring(0.28, 0.03, x, y + 0.82, z, dark, { rx: Math.PI / 2 }); };
    const pitched = (ww, dd, x, y, z, rise, color, wall, eaves = 0.5) => { // ridge along x
      const run = dd / 2 + eaves, tilt = Math.atan2(rise, dd / 2), long = run / Math.cos(tilt), drop = eaves * Math.tan(tilt);
      for (const s of [-1, 1]) {
        box(ww + 0.9, 0.16, long, x, y + (rise - drop) / 2 - 0.02, z + s * run / 2, color, { rx: -s * -tilt });
        const rows = R.lite ? 4 : 8; for (let i = 1; i < rows; i++) { const f = i / rows; box(ww + 0.94, 0.05, 0.07, x, y + rise - f * (rise + drop) + 0.1, z + s * run * f, shade(color, 0.8), { rx: s * tilt }); }
        rod(0.07, ww + 0.9, x, y - drop + 0.02, z + s * (run + 0.04), trim, { rz: Math.PI / 2 });
      }
      box(ww + 0.95, 0.14, 0.3, x, y + rise + 0.06, z, shade(color, 0.7));
      for (const s of [-1, 1]) k.gable(dd, rise, 0.2, x + s * (ww / 2 - 0.1), y, z, wall, Math.PI / 2);
    };
    const parapet = (ww, dd, x, y, z, color) => { for (const s of [-1, 1]) { box(ww + 0.2, 0.5, 0.2, x, y, z + s * dd / 2, color); box(0.2, 0.5, dd, x + s * ww / 2, y, z, color); box(ww + 0.32, 0.07, 0.32, x, y + 0.5, z + s * dd / 2, trim); } };

    if (kind === 'house') {
      const ww = 9 + rnd() * 2, dd = 7.5, z = 5 + dd / 2, x = -1.8, wall = pick(rnd, ['#e9e2d0', '#cfd8dc', '#d9c3a5', '#b9c9b4', '#e4d3d0', '#c97b5a']), roof = pick(rnd, ['#8a3f30', '#4a4d55', '#6b4a3a']), tall = rnd() < 0.45 ? 5.4 : 2.9, f = z - dd / 2, tint = pick(rnd, ['#2f5d50', '#8c2f2b', '#27496d', '#5a3d2b']);
      slab(shade(theme.runoff, 0.95)); box(ww + 0.3, 0.35, dd + 0.3, x, 0, z, '#8f8b84'); box(ww, tall, dd, x, 0.3, z, wall);
      if (!R.lite) for (let y = 0.7; y < tall; y += 0.42) { box(ww + 0.06, 0.03, dd + 0.06, x, y, z, shade(wall, 0.82)); } // boards
      for (const a of [-1, 1]) for (const b of [-1, 1]) box(0.22, tall, 0.22, x + a * ww / 2, 0.3, z + b * dd / 2, trim);
      pitched(ww, dd, x, tall + 0.3, z, 2.3, roof, wall);
      box(0.8, 2.2, 0.8, x + ww * 0.28, tall + 1.4, z + 1.2, '#94523f'); box(1, 0.16, 1, x + ww * 0.28, tall + 3.6, z + 1.2, '#6d6a66'); rod(0.14, 0.4, x + ww * 0.28, tall + 3.9, z + 1.2, '#a55a3f');
      door(x, f, tint, 0.35); for (const s of [-1, 1]) { window(x + s * ww * 0.31, 1.25, f, 1.5, 1.25); for (const t of [-1, 1]) box(0.36, 1.35, 0.06, x + s * ww * 0.31 + t * 1.05, 1.2, f - 0.05, tint); if (tall > 4) window(x + s * ww * 0.31, 3.9, f, 1.3, 1.2); }
      if (tall > 4) window(x, 3.9, f, 1, 1.2);
      for (const b of [-1, 1]) { window(x - ww / 2, 1.3, z + b * 2, 1.2, 1.2, 2); window(x + ww / 2, 1.3, z + b * 2, 1.2, 1.2, 3); }
      box(3, 0.12, 1.6, x, 2.95, f - 0.8, roof, { rx: -0.14 }); for (const s of [-1, 1]) rod(0.07, 2.5, x + s * 1.3, 1.6, f - 1.4, trim); lamp(x + 0.95, 2.1, f);
      rod(0.06, tall, x + ww / 2 - 0.3, 0.3 + tall / 2, f - 0.1, trim);
      box(1.3, 0.05, 4.2, x, 0.01, 2.2, '#b3aea3'); box(3.2, 0.05, 10, 6, 0.01, 5, paving);
      fence(-w / 2 + 0.3, 0.3, x - 1, 0.3); fence(x + 1, 0.3, 4, 0.3); fence(-w / 2 + 0.3, 0.3, -w / 2 + 0.3, d - 0.4);
      box(0.12, 1.1, 0.12, x + 1.3, 0, 0.7, '#6b5140'); box(0.28, 0.26, 0.5, x + 1.3, 1.1, 0.7, tint);
      parked.push([6, 5.4, Math.PI / 2]);
    } else if (kind === 'garage') {
      const ww = 17, dd = 8.5, z = 9.5 + dd / 2, f = 9.5, tall = 4.6, wall = pick(rnd, ['#d8d9d6', '#b5543c', '#8fa3ad', '#e2c26a', '#5f7a86']), accent = pick(rnd, ['#c0392b', '#ffcb1f', '#1f5fa8', '#e06a1c']), x = -1;
      slab(paving); box(ww, tall, dd, x, 0, z, wall); if (!R.lite) for (let i = 0; i < 34; i++) box(0.06, tall - 1.3, 0.05, x - ww / 2 + 0.25 + i * 0.5, 0, f + dd + 0.01, shade(wall, 0.85));
      box(ww + 0.06, 0.6, dd + 0.06, x, 0, z, shade(wall, 0.55)); box(ww + 0.1, 0.28, 0.12, x, tall - 1.25, f - 0.05, accent); parapet(ww, dd, x, tall, z, shade(wall, 0.9));
      const open = Math.floor(rnd() * 3); [-1, 0, 1].forEach((s, i) => { roller(x - 2.6 + s * 4.1, f, 3.3, 2.9, pick(rnd, ['#c9ccd0', '#aeb4ba', shade(accent, 0.95)]), i === open); lamp(x - 2.6 + s * 4.1, 3.38, f - 0.1); });
      door(x + 5.4, f, accent); window(x + 7.2, 1, f, 1.5, 1.4); window(x + ww / 2, 1.2, z, 1.8, 1.2, 3); window(x - ww / 2, 1.2, z, 1.8, 1.2, 2);
      k.sign(pick(rnd, [0, 5, 7]), 6.4, 0.9, x - 2.6, tall - 0.75, f - 0.2); k.sign(1, 2.6, 0.5, x + 6.2, tall - 0.62, f - 0.2);
      cooler(x - 4, tall, z + 1); cooler(x + 3, tall, z); rod(0.25, 0.9, x, tall + 0.45, z + 2, '#a9adb2'); add_cap(x, tall + 1, z + 2);
      for (let i = 0; i < 3; i++) tyres(x - ww / 2 + 0.6 + i * 0.75, f - 0.6, 3 + Math.floor(rnd() * 3)); drum(x + 4, f - 0.6, '#2a5d8f'); drum(x + 3.4, f - 0.5, '#a8322a'); bin(x + 8.6, f - 1.2);
      for (let i = 0; i <= 4; i++) box(0.12, 0.02, 5, -8 + i * 3.1, 0.005, 3.4, '#e8e6df');
      for (const s of [-1, 1]) box(1.8, 0.14, 0.24, s * (w / 2 - 1.2), 0, 0.5, '#d6b52c');
      for (let i = 0; i < 4; i++) if (rnd() < 0.65) parked.push([-6.45 + i * 3.1, 3.4, rnd() < 0.5 ? Math.PI / 2 : -Math.PI / 2]);
    } else if (kind === 'lockups') {
      const n = 6, bay = 3.2, dd = 6, z = 7.5 + dd / 2, f = 7.5, wall = pick(rnd, ['#a5583f', '#c9b79a', '#9aa0a4']);
      slab(paving); box(n * bay + 0.3, 2.9, dd, 0, 0, z, wall); box(n * bay + 0.7, 0.18, dd + 0.7, 0, 2.95, z, '#4b4f55', { rx: -0.04 }); box(n * bay + 0.72, 0.24, 0.1, 0, 2.72, f - 0.32, trim);
      if (!R.lite) for (let y = 0.25; y < 2.7; y += 0.25) box(n * bay + 0.34, 0.025, dd + 0.04, 0, y, z, shade(wall, 0.75));
      const doors = ['#2f5d50', '#8c2f2b', '#27496d', '#d8d5cc', '#c98a2b', '#5b5f66'];
      for (let i = 0; i < n; i++) {
        const x = (i - (n - 1) / 2) * bay, c = pick(rnd, doors); box(2.72, 2.34, 0.1, x, 0, f - 0.01, trim); box(2.5, 2.2, 0.1, x, 0, f - 0.05, c);
        for (let j = 0; j < 9; j++) box(0.05, 2, 0.04, x - 1.12 + j * 0.28, 0.1, f - 0.11, shade(c, 0.78)); box(0.3, 0.07, 0.08, x, 0.95, f - 0.15, '#c9ccd0'); box(0.3, 0.2, 0.03, x, 2.42, f - 0.03, '#f0eee6');
        if (rnd() < 0.4) parked.push([x, 3.4, rnd() < 0.5 ? Math.PI / 2 : -Math.PI / 2]);
      }
      lamp(-bay * 1.5, 2.45, f - 0.1); lamp(bay * 1.5, 2.45, f - 0.1); bin(-w / 2 + 1, 5.6, '#3b5f8a');
    } else if (kind === 'fuel') {
      const accent = pick(rnd, ['#c0392b', '#1f7a4d', '#1f5fa8', '#e06a1c']), f = 13;
      slab('#777a7e'); // shop
      box(13, 3.5, 6, 3, 0, f + 3, '#e6e6e2'); box(13.2, 0.5, 6.2, 3, 3.2, f + 3, accent); parapet(13, 6, 3, 3.6, f + 3, '#d5d5d0'); cooler(5, 3.6, f + 3.5);
      for (let i = 0; i < 5; i++) window(-1.9 + i * 1.75 + (i > 1 ? 1.6 : 0), 0.5, f, 1.5, 2.2, 0, dark); door(1.55, f, '#33424e'); k.sign(3, 3.4, 0.6, 3, 3.9, f - 0.1); bin(9.6 + 1.2, f + 1);
      box(0.9, 1.7, 0.7, 8.6, 0, f - 0.5, '#e9eef2'); box(0.7, 1.1, 0.04, 8.6, 0.45, f - 0.86, '#7fa9c4'); // ice box
      box(13, 0.7, 7, 0, 4.7, 5.5, '#f1f1ee'); box(13.1, 0.3, 7.1, 0, 4.9, 5.5, accent); box(12.8, 0.05, 6.8, 0, 4.66, 5.5, '#d9dad6'); // canopy
      for (const x of [-4, 4]) {
        box(0.4, 4.7, 0.4, x, 0, 5.5, '#d3d5d6'); box(4.6, 0.18, 1.3, x, 0, 5.5, '#c8c6bf');
        for (const s of [-1, 1]) {
          const px = x + s * 1.4; box(0.8, 1.75, 0.55, px, 0.18, 5.5, '#eceeef'); box(0.82, 0.36, 0.57, px, 1.6, 5.5, accent);
          for (const o of [-1, 1]) { box(0.5, 0.3, 0.02, px, 1.2, 5.5 + o * 0.285, night ? '#bfe8ff' : '#22303a', { on: night ? 'lit' : 'glass' }); box(0.12, 0.34, 0.12, px - 0.25, 0.75, 5.5 + o * 0.32, dark); ring(0.22, 0.025, px + 0.42, 0.85, 5.5 + o * 0.15, '#111', { ry: Math.PI / 2 }); }
          rod(0.08, 0.9, x + s * 2.6, 0.45, 5.5, '#e0b92e');
        }
        for (const dz of [-2, 2]) box(1.3, 0.05, 0.6, x, 4.62, 5.5 + dz, night ? '#fffbe8' : '#f8f8f4', { on: night ? 'lit' : 'solid' });
      }
      k.sign(2, 3.4, 0.7, -2, 4.85, 1.9);
      const sx = -w / 2 + 2; for (const s of [-1, 1]) rod(0.1, 5.6, sx + s * 0.9, 2.8, 1.4, steel); box(2.4, 3, 0.3, sx, 2.8, 1.4, '#22262d'); box(2.2, 0.8, 0.04, sx, 4.85, 1.23, accent); // price board
      for (let i = 0; i < 3; i++) for (let j = 0; j < 4; j++) box(0.26, 0.42, 0.03, sx - 0.55 + j * 0.37, 3 + i * 0.6, 1.23, night ? '#ffcf4a' : '#f2f2ec', { on: night ? 'lit' : 'solid' });
      if (rnd() < 0.8) parked.push([-4, 3.2, 0]); if (rnd() < 0.6) parked.push([4.2, 7.9, Math.PI]); parked.push([-7.5, 14.5, -Math.PI / 2]); if (rnd() < 0.5) parked.push([-10.6, 14.5, Math.PI / 2]);
    } else if (kind === 'flats') {
      const floors = 3 + Math.floor(rnd() * 3), ww = 18, dd = 10, f = 6, z = f + dd / 2, wall = pick(rnd, ['#a96a52', '#c8bfae', '#8b97a1', '#d6cfc0', '#75675c']), band = pick(rnd, ['#e6e2d8', '#50565e']), fh = 3, tall = floors * fh + 0.6;
      slab('#85878a'); box(ww, tall, dd, 0, 0, z, wall); box(ww + 0.1, 0.7, dd + 0.1, 0, 0, z, shade(wall, 0.6));
      const balcony = Math.floor(rnd() * 2);
      for (let n = 0; n < floors; n++) {
        const y = n * fh + 0.6; if (n) box(ww + 0.24, 0.22, dd + 0.24, 0, y - 0.25, z, band);
        for (let i = 0; i < 6; i++) {
          const x = (i - 2.5) * 2.85; if (n === 0 && (i === 2 || i === 3)) continue;
          window(x, y + 0.7, f, 1.5, 1.5, 0, band); if (!R.lite) window(x, y + 0.7, f + dd, 1.3, 1.4, 1, band);
          if (n && i % 3 === balcony) { box(2.5, 0.14, 1.2, x, y - 0.1, f - 0.6, '#b9b6ae'); for (let j = 0; j <= 8; j++) box(0.04, 0.95, 0.04, x - 1.2 + j * 0.3, y, f - 1.16, dark); for (const s of [-1, 1]) box(0.05, 0.06, 1.15, x + s * 1.22, y + 0.92, f - 0.6, dark); box(2.5, 0.06, 0.07, x, y + 0.93, f - 1.16, dark); if (rnd() < 0.6) { box(1.2, 0.24, 0.24, x, y + 0.08, f - 1, '#8a4b32'); box(1.1, 0.24, 0.3, x, y + 0.3, f - 1, '#4f8a45'); } }
        }
        for (const [face, x] of [[2, -ww / 2], [3, ww / 2]]) for (const s of [-1, 1]) window(x, y + 0.7, z + s * 2.6, 1.3, 1.4, face, band);
      }
      box(3.4, 2.7, 0.14, 0, 0, f - 0.03, '#31373e'); for (const s of [-1, 1]) { const [on, c] = glassOrLit(); box(1.35, 2.3, 0.08, s * 0.72, 0.1, f - 0.1, c, { on }); rod(0.03, 0.6, s * 0.12, 1.2, f - 0.18, '#d5d8dc'); }
      box(4.4, 0.18, 2, 0, 2.95, f - 1, band); for (const s of [-1, 1]) rod(0.07, 2.95, s * 2, 1.47, f - 1.8, steel); box(4, 0.2, 1.6, 0, 0, f - 0.9, '#a5a39c');
      parapet(ww, dd, 0, tall, z, wall); cooler(-5, tall, z + 1); cooler(-3, tall, z + 1); box(3, 2.2, 3, 4, tall, z, shade(wall, 0.9)); box(0.9, 1.9, 0.06, 4, tall, z - 1.52, steel);
      rod(0.9, 1.5, 0.6, tall + 1.4, z + 2, '#8b6a4a'); for (const a of [-1, 1]) for (const b of [-1, 1]) rod(0.05, 0.7, 0.6 + a * 0.6, tall + 0.35, z + 2 + b * 0.6, dark); rod(0.03, 3, 7, tall + 1.5, z + 3, steel); for (let i = 0; i < 4; i++) box(1.2 - i * 0.2, 0.03, 0.03, 7, tall + 1.7 + i * 0.35, z + 3, steel);
      for (let i = 0; i <= 6; i++) if (Math.abs(i - 3) > 0) box(0.1, 0.02, 4.4, (i - 3) * 2.9, 0.005, 2.5, '#e8e6df');
      for (const x of [-7.2, -4.3, 4.3, 7.2]) if (rnd() < 0.6) parked.push([x, 2.6, rnd() < 0.5 ? Math.PI / 2 : -Math.PI / 2]); bin(w / 2 - 1, 8);
    } else if (kind === 'barn') {
      const ww = 12, dd = 9, f = 5, z = f + dd / 2, x = -2.5, wall = pick(rnd, ['#9b3b2e', '#7c4a35', '#a8a08e']); slab(shade(theme.runoff, 0.95));
      box(ww, 4, dd, x, 0, z, wall); if (!R.lite) for (let i = 0; i < 30; i++) for (const zz of [f - 0.02, f + dd + 0.02]) box(0.05, 4, 0.04, x - ww / 2 + 0.2 + i * 0.4, 0, zz, shade(wall, 0.75));
      pitched(ww, dd, x, 4, z, 3.2, '#5d6167', wall, 0.6);
      for (const s of [-1, 1]) { const dx = x + s * 1.35; box(2.6, 3.2, 0.12, dx, 0, f - 0.08, shade(wall, 0.85)); for (const y of [0, 1.5, 3]) box(2.6, 0.2, 0.06, dx, y, f - 0.17, trim); for (const t of [-1, 1]) { box(0.18, 3.2, 0.06, dx + t * 1.21, 0, f - 0.17, trim); box(0.16, 2.7, 0.05, dx, 0.25, f - 0.17, trim, { rz: t * 0.98 }); } }
      window(x - 4.4, 1.5, f, 1, 1); window(x + 4.4, 1.5, f, 1, 1); window(x - ww / 2, 1.6, z, 1.2, 1, 2); lamp(x, 3.6, f);
      const sx = 8; rod(1.7, 8, sx, 4, z, '#b9bdc0'); for (let y = 1; y < 8; y += 1) ring(1.71, 0.04, sx, y, z, '#8c9196', { rx: Math.PI / 2 }); k.add('dome', () => new T.SphereGeometry(1.7, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2), sx, 8, z, '#9aa0a5'); for (const s of [-1, 1]) rod(0.03, 8, sx + s * 0.22, 4, z - 1.78, steel); for (let y = 0.4; y < 8; y += 0.4) rod(0.025, 0.44, sx, y, z - 1.78, steel, { rz: Math.PI / 2 });
      for (let i = 0; i < 5; i++) { const bx = 4.6 + (i % 3) * 1.5, by = i > 2 ? 1.75 : 0.62, bz = 2 + (i > 2 ? 0.1 : 0); if (i > 3) break; rod(0.62, 1.2, bx + (i > 2 ? 0.75 : 0), by, bz, '#cfae5a', { rx: Math.PI / 2 }); for (const s of [-1, 1]) ring(0.35, 0.04, bx + (i > 2 ? 0.75 : 0), by, bz + s * 0.6, '#a98a3f'); }
      fence(-w / 2 + 0.3, 0.4, x - 2, 0.4, '#8a7358'); fence(x + 2, 0.4, w / 2 - 0.3, 0.4, '#8a7358'); fence(w / 2 - 0.3, 0.4, w / 2 - 0.3, d - 0.4, '#8a7358'); parked.push([-8.5, 2.8, 0.3]);
    } else if (kind === 'hut') {
      const f = 5, x = -2, wood = pick(rnd, ['#b98a5a', '#4fa3a5', '#e08a5a', '#e9d9a8']); slab(shade(theme.runoff, 0.97)); box(8, 0.35, 6.6, x, 0, f + 2.2, '#9a7a55'); for (let i = 0; i < 16; i++) box(8.02, 0.03, 0.03, x, 0.34, f - 1 + i * 0.41, '#6e5439');
      box(6, 2.6, 4, x, 0.35, f + 3.2, wood); for (let i = 0; i < 15; i++) box(0.05, 2.6, 4.06, x - 2.9 + i * 0.414, 0.35, f + 3.2, shade(wood, 0.8));
      box(3.6, 1.1, 0.08, x - 0.8, 1.45, f + 1.19, night ? '#ffd58a' : '#1b1712', { on: night ? 'lit' : 'solid' }); box(4, 0.1, 0.6, x - 0.8, 1.38, f + 1, '#d9b98a'); for (let i = 0; i < 9; i++) box(0.42, 0.06, 1.1, x - 0.8 - 1.7 + i * 0.425, 2.7, f + 0.75, i % 2 ? '#f4f1e8' : '#d9483b', { rx: -0.45 }); for (let i = 0; i < 6; i++) rod(0.05, 0.26, x - 2 + i * 0.45, 1.6, f + 1.05, pick(rnd, ['#4b8f5a', '#c0392b', '#e8d27a', '#6aa9c9']));
      door(x + 2.2, f + 1.2, shade(wood, 0.6), 0.35); for (let i = 0; i < 4; i++) k.add(`thatch${i}`, () => new T.ConeGeometry(5.4 - i * 1.25, 1.1, 4, 1).rotateY(Math.PI / 4).scale(1, 1, 0.78), x, 3.4 + i * 0.55, f + 3, i % 2 ? '#b89a58' : '#a5884a');
      for (const s of [-1, 1]) rod(0.09, 2.7, x + s * 3.7, 1.7, f - 0.8, '#7d5f3e'); k.sign(6, 2.6, 0.5, x - 0.8, 3.05, f + 0.1);
      for (let i = 0; i < 3; i++) { const px = 1.6 + (i % 2) * 2.9, pz = 1.8 + i * 1.9, c = pick(rnd, ['#d9483b', '#2f7fa8', '#e0a030']); rod(0.03, 2.3, px, 1.15, pz, '#e8e4da'); k.add('parasol', () => new T.ConeGeometry(1.25, 0.5, 8), px, 2.35, pz, c); rod(0.55, 0.06, px, 0.75, pz, '#f1ece0'); for (const s of [-1, 1]) { box(0.42, 0.06, 0.42, px + s * 0.95, 0.45, pz, c); box(0.05, 0.5, 0.42, px + s * 1.15, 0.45, pz, c); for (const t of [-1, 1]) box(0.04, 0.45, 0.04, px + s * 0.95 + t * 0.17, 0, pz, '#d9d3c4'); } }
      for (let i = 0; i < 3; i++) k.add('board', () => new T.SphereGeometry(1, 10, 8).scale(0.26, 1.15, 0.05), x + 3.2 + i * 0.55, 1.45, f + 1.1 - 0.1, pick(rnd, ['#ffcb1f', '#e85d75', '#3fb6c6', '#ffffff']), { rx: 0.14 });
    } else if (kind === 'cabin') {
      const ww = 9, dd = 6.5, f = 5, z = f + dd / 2, x = -1.5, log = pick(rnd, ['#7a5335', '#8d623e', '#5f4029']), snowy = theme.scenery === 'pine' && theme.snowy !== false; slab(shade(theme.runoff, 0.96)); box(ww + 0.3, 0.4, dd + 0.3, x, 0, z, '#77736d'); box(ww - 0.2, 2.9, dd - 0.2, x, 0.4, z, shade(log, 0.7));
      for (let i = 0; i < 10; i++) { const y = 0.55 + i * 0.29; for (const s of [-1, 1]) { rod(0.15, ww + 0.7, x, y, z + s * (dd / 2 - 0.05), i % 2 ? log : shade(log, 0.9), { rz: Math.PI / 2 }); rod(0.15, dd + 0.7, x + s * (ww / 2 - 0.05), y, z, i % 2 ? shade(log, 0.9) : log, { rx: Math.PI / 2 }); } }
      pitched(ww, dd, x, 3.35, z, 3, snowy ? '#eef3fa' : '#4d5a4a', shade(log, 0.85), 0.8);
      box(1, 3.6, 1, x + 2.6, 3.4, z + 1.2, '#8b8780'); box(1.2, 0.18, 1.2, x + 2.6, 7, z + 1.2, '#5f5c57');
      door(x - 0.6, f - 0.12, '#3f5a3c', 0.4); window(x + 2.3, 1.3, f - 0.1, 1.5, 1.2, 0, '#d9c9a6'); window(x - 3.1, 1.3, f - 0.1, 1.1, 1.2, 0, '#d9c9a6'); lamp(x + 0.35, 2.3, f - 0.15);
      box(ww, 0.3, 2, x, 0.05, f - 1, '#8a6a48'); for (const s of [-1, -0.35, 0.35, 1]) rod(0.1, 2.9, x + s * (ww / 2 - 0.2), 1.7, f - 1.8, log); for (const [a, b] of [[-1, -0.35], [0.35, 1]]) box((b - a) * (ww / 2 - 0.2), 0.1, 0.1, x + (a + b) / 2 * (ww / 2 - 0.2), 1.1, f - 1.8, log); box(ww + 0.6, 0.14, 2.3, x, 3.2, f - 1, snowy ? '#eef3fa' : '#4d5a4a', { rx: -0.1 });
      for (let i = 0; i < 18; i++) rod(0.13, 0.9, 5.1 + (i % 6) * 0.27 + (Math.floor(i / 6) % 2) * 0.13, 0.13 + Math.floor(i / 6) * 0.23, f + 1, i % 3 ? '#a67c52' : '#8d623e', { rx: Math.PI / 2 }); parked.push([5.4, 2.4, Math.PI * 0.95]);
    } else if (kind === 'depot') {
      slab(paving); const colours = ['#a8432f', '#2f5f8a', '#3f7a55', '#c98a2b', '#8a8f94'];
      const container = (x, y, z, ry, c) => { box(6.06, 2.6, 2.44, x, y, z, c, { ry }); const n = R.lite ? 10 : 20; for (let i = 0; i < n; i++) for (const s of [-1, 1]) { const u = (i + 0.5) / n * 5.8 - 2.9, vv = s * 1.24; box(0.13, 2.3, 0.06, x + Math.cos(ry) * u + Math.sin(ry) * vv, y + 0.15, z - Math.sin(ry) * u + Math.cos(ry) * vv, shade(c, 0.82), { ry }); }
        for (const u of [-1, 1]) for (const vv of [-1, 1]) box(0.18, 2.62, 0.18, x + Math.cos(ry) * u * 2.98 + Math.sin(ry) * vv * 1.17, y, z - Math.sin(ry) * u * 2.98 + Math.cos(ry) * vv * 1.17, shade(c, 0.65), { ry }); };
      container(-7.5, 0, 11, 0.04, pick(rnd, colours)); container(-1, 0, 11.3, -0.03, pick(rnd, colours)); container(-6.6, 2.62, 11.1, 0.1, pick(rnd, colours));
      box(6, 2.7, 3, 7, 0.4, 11, '#d9d6cb'); box(6.3, 0.16, 3.4, 7, 3.1, 11, '#5b626d'); for (const s of [-1, 1]) box(0.4, 0.4, 2.6, 7 + s * 2.2, 0, 11, '#77736d'); door(5.4, 9.5, '#2f5f8a', 0.45); window(7.4, 1.4, 9.5, 1.5, 1.1); window(9.1, 1.4, 9.5, 0.9, 1.1); cooler(8.6, 3.26, 11); // site office
      rod(0.09, 8, 1.9, 4, 7.6, steel); box(1.9, 0.12, 0.12, 1.9, 7.8, 7.6, steel); for (const s of [-1, 0, 1]) { box(0.5, 0.36, 0.16, 1.9 + s * 0.65, 7.95, 7.5, dark, { rx: 0.4 }); box(0.42, 0.28, 0.04, 1.9 + s * 0.65, 7.96, 7.39, night ? '#fff6dc' : '#dfe6ea', { on: night ? 'lit' : 'solid', rx: 0.4 }); }
      for (let i = 0; i < 5; i++) drum(-10 + i * 0.68, 8.6 + (i % 2) * 0.5, pick(rnd, ['#2a5d8f', '#a8322a', '#d0a02c'])); for (let i = 0; i < 3; i++) { for (const o of [-1, 0, 1]) box(1.2, 0.09, 0.22, -3.6, 0.2 + i * 0.16, 8 + o * 0.42, '#b08d5c'); box(0.1, 0.1, 1.05, -3.6, 0.1 + i * 0.16, 8, '#957447'); } tyres(-5.4, 8.4, 5);
      for (let i = 0; i < 5; i++) { const x = -9 + i * 4.5; box(2.2, 0.8, 0.5, x, 0, 0.6, i % 2 ? '#d9dad6' : '#c8452f'); box(2.2, 0.2, 0.3, x, 0.8, 0.6, i % 2 ? '#c8c9c4' : '#b03c29'); } parked.push([4.5, 5, 0.2]); if (rnd() < 0.6) parked.push([-5, 4.6, Math.PI + 0.1]);
    } else { // car park
      slab(paving); for (let i = 0; i <= 6; i++) box(0.11, 0.02, 5, (i - 3) * 3, 0.005, 4.6, '#e8e6df'); for (let i = 0; i < 6; i++) { box(1.7, 0.13, 0.2, (i - 2.5) * 3, 0, 7.2, '#c9c6bd'); if (rnd() < 0.7) parked.push([(i - 2.5) * 3, 4.5, rnd() < 0.6 ? Math.PI / 2 : -Math.PI / 2]); }
      const sx = -w / 2 + 0.6; rod(0.05, 2.6, sx, 1.3, 1, steel); box(0.8, 0.8, 0.05, sx, 2.2, 0.95, '#1f5fa8'); box(0.13, 0.52, 0.02, sx + 0.13, 2.34, 0.915, '#fff'); box(0.3, 0.1, 0.02, sx - 0.05, 2.76, 0.915, '#fff'); box(0.3, 0.1, 0.02, sx - 0.05, 2.54, 0.915, '#fff'); box(0.1, 0.32, 0.02, sx - 0.17, 2.54, 0.915, '#fff');
      box(0.5, 1.4, 0.4, w / 2 - 0.8, 0, 1, '#3a4048'); box(0.34, 0.24, 0.02, w / 2 - 0.8, 1, 0.79, night ? '#9fe0ff' : '#1e2a33', { on: night ? 'lit' : 'glass' });
    }
    function add_cap(x, y, z) { k.add('cap', () => new T.ConeGeometry(0.42, 0.3, 10), x, y, z, '#8d9297'); }
    return parked;
  }
  const mixer = {}; // darker or lighter version of a colour
  function shade(color, f) { const id = color + f; return mixer[id] || (mixer[id] = `#${new T.Color(color).multiplyScalar(f).getHexString()}`); }

  // ---------- Parked cars ----------
  // The same models you can drive, folded into three meshes each: paint, shiny parts and everything else.
  const MODELS = ['pebble', 'jackrabbit', 'volt', 'boreal', 'ronin', 'nomad', 'dune', 'monarch', 'comet', 'heritage', 'brawler', 'zephyr'], folded = {};
  function foldCar(id) {
    if (folded[id]) return folded[id];
    const spec = R.CARS.find((c) => c.id === id), lite = R.lite; R.lite = true; // the simpler build is plenty for a parked car
    const car = R.buildCar3d(spec); R.lite = lite;
    const piles = { paint: [], shine: [], rest: [] }, body = spec.paint.body;
    car.root.updateMatrixWorld(true);
    const p = car.parts, painted = new Set([p.body, ...['roof', 'spoiler'].filter((n) => spec.paint[n] === body).map((n) => p[n])]);
    car.root.traverse((o) => {
      if (!o.isMesh || o === car.shade || car.flames.includes(o)) return;
      const g = (o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone()).applyMatrix4(o.matrixWorld), m = o.material;
      const color = m === car.tail ? new T.Color('#6d1014') : m === car.head ? new T.Color('#cfd8e0') : m.color;
      piles[painted.has(m) ? 'paint' : m.metalness > 0.6 || m.roughness < 0.45 ? 'shine' : 'rest'].push([g, color]);
    });
    const out = {};
    for (const [name, list] of Object.entries(piles)) {
      const n = list.reduce((t, [g]) => t + g.attributes.position.count, 0), pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3); let at = 0;
      for (const [g, c] of list) { pos.set(g.attributes.position.array, at * 3); nor.set(g.attributes.normal.array, at * 3); for (let i = 0; i < g.attributes.position.count; i++) col.set([c.r, c.g, c.b], (at + i) * 3); at += g.attributes.position.count; g.dispose(); }
      const g = out[name] = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(pos, 3)); g.setAttribute('normal', new T.BufferAttribute(nor, 3)); g.setAttribute('color', new T.BufferAttribute(col, 3)); g.computeBoundingSphere();
    }
    R.disposeTree(car.root);
    return folded[id] = out;
  }

  // plan from planRoadside; height in metres; matt: the world's material maker.
  function buildRoadside(plan, height, theme, rnd, matt) {
    const root = new T.Group(), night = !!theme.lamps, areas = new Map(), cars = [], up = new T.Vector3(0, 1, 0);
    for (const s of plan.sites) {
      const id = `${Math.floor(s.x / 2600)},${Math.floor(s.y / 2600)}`; if (!areas.has(id)) areas.set(id, createKit());
      const kit = areas.get(id); kit.site.makeRotationY(s.turn).setPosition(s.x * U, s.base, s.y * U);
      let seed = s.seed; const own = () => { seed = (seed * 16807 + 11) % 2147483647; return seed / 2147483647; };
      for (const [x, z, turn] of construct(s.kind, kit, own, night, theme)) {
        const m = new T.Matrix4().makeRotationY(turn).setPosition(x + (own() - 0.5) * 0.2, 0.01, z + (own() - 0.5) * 0.3).premultiply(kit.site); cars.push(m);
      }
    }
    for (const c of plan.cars) { // on open ground: lean with the slope
      const x = c.x + c.nx * 15, y = c.y + c.ny * 15, e = 12, n = new T.Vector3(height(x - e, y) - height(x + e, y), 2 * e * U, height(x, y - e) - height(x, y + e)).normalize();
      const q = new T.Quaternion().setFromUnitVectors(up, n).multiply(new T.Quaternion().setFromAxisAngle(up, c.turn + (rnd() < 0.5 ? Math.PI : 0) + (rnd() - 0.5) * 0.5));
      cars.push(new T.Matrix4().compose(new T.Vector3(x * U, height(x, y) + 0.02, y * U), q, new T.Vector3(1, 1, 1)));
    }

    const board = document.createElement('canvas'); board.width = 512; board.height = 64 * SIGNS.length;
    const c = board.getContext('2d'); c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = '700 46px Bahnschrift, "Arial Narrow", sans-serif';
    SIGNS.forEach((text, i) => { c.fillStyle = ['#14171d', '#ffcb1f', '#b3281e', '#f4efe2', '#1c5f9a', '#14171d', '#1f8f9a', '#e8e8e4'][i]; c.fillRect(0, i * 64, 512, 64); c.fillStyle = ['#ffcb1f', '#14171d', '#ffffff', '#6b3420', '#ffffff', '#ffffff', '#ffffff', '#14171d'][i]; c.fillText(text, 256, i * 64 + 35); });
    const map = new T.CanvasTexture(board); map.colorSpace = T.SRGBColorSpace; map.anisotropy = 4;
    const mats = {
      solid: matt({ vertexColors: true, roughness: 0.86 }), glass: matt({ vertexColors: true, roughness: 0.12, metalness: 0.4 }),
      lit: new T.MeshBasicMaterial({ vertexColors: true }), sign: matt({ map, roughness: 0.6, ...(night && { emissive: '#ffffff', emissiveMap: map, emissiveIntensity: 0.8 }) }),
    };
    for (const { piles } of areas.values()) for (const [name, p] of Object.entries(piles)) {
      const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(p.pos, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(p.nor, 3));
      if (name === 'sign') g.setAttribute('uv', new T.Float32BufferAttribute(p.uv, 2)); else g.setAttribute('color', new T.Float32BufferAttribute(p.col, 3));
      g.setIndex(p.index); const m = new T.Mesh(g, mats[name]); m.castShadow = name === 'solid'; m.receiveShadow = true; root.add(m);
    }

    // Cars: a few models in many colours; far away they are not drawn at all
    const ids = MODELS.slice().sort(() => rnd() - 0.5).slice(0, R.lite ? 2 : 5), paints = ['#b3202a', '#e9ebee', '#1c1f25', '#2b5f9e', '#7d858e', '#2f6b4f', '#d9a520', '#6f3a8a'].map((color) => new T.MeshStandardMaterial({ color, metalness: 0.45, roughness: 0.3, side: T.DoubleSide }));
    const shine = new T.MeshStandardMaterial({ vertexColors: true, metalness: 0.5, roughness: 0.25 }), rest = matt({ vertexColors: true, roughness: 0.8, side: T.DoubleSide });
    const shown = R.lite ? cars.slice(0, 12) : cars;
    shown.forEach((m) => {
      const model = foldCar(pick(rnd, ids)), group = new T.Group(), lod = new T.LOD(); m.decompose(lod.position, lod.quaternion, lod.scale);
      for (const [g, mat] of [[model.paint, pick(rnd, paints)], [model.shine, shine], [model.rest, rest]]) { const part = new T.Mesh(g, mat); part.castShadow = mat !== shine; part.receiveShadow = true; group.add(part); }
      lod.addLevel(group, 0); lod.addLevel(new T.Group(), R.lite ? 90 : 260); root.add(lod);
    });
    root.updateMatrixWorld(true); root.traverse((o) => { o.matrixAutoUpdate = false; });
    return root;
  }

  Object.assign(R, { planRoadside, buildRoadside, ROADSIDE_KINDS: Object.keys(KINDS) });
})(globalThis.RushIT = globalThis.RushIT || {});
