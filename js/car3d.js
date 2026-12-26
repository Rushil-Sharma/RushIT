// Builds car models from their specs. Cars face +x, sit on y = 0, sizes in metres.
// Everything that never moves is merged by material, so detail costs few draw calls.
(function (R) {
  const T = THREE;

  // Smooth curve through evenly indexed values.
  const smooth = (v, u) => {
    const i = Math.max(0, Math.min(Math.floor(u), v.length - 2)), f = u - i;
    const a = v[Math.max(i - 1, 0)], b = v[i], c = v[i + 1], d = v[Math.min(i + 2, v.length - 1)];
    return b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a)));
  };

  // A body surface from cross-sections: [x, [[z, y], ...]], each listing the right
  // half from its lower edge to the centre line. u runs rear to front (0..1),
  // w from lower edge to centre (0..1), side is 1 (right) or -1 (left).
  function surface(sections, adjust) {
    const ns = sections.length - 1, np = sections[0][1].length - 1;
    const xs = sections.map((s) => s[0]);
    const pts = sections.map((q) => q[1]);
    const curve = (a, b, c, d, f) => b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a)));
    const lane = (row, j, f, k) => curve(row[j > 0 ? j - 1 : 0][k], row[j][k], row[j + 1][k], row[j + 2 > np ? np : j + 2][k], f);
    const at = (u, w, side) => { // only the four sections around u matter
      const g = u * ns, i = Math.max(0, Math.min(Math.floor(g), ns - 1)), f = g - i, i0 = i > 0 ? i - 1 : 0, i3 = i + 2 > ns ? ns : i + 2;
      const v = w * np, j = Math.max(0, Math.min(Math.floor(v), np - 1)), e = v - j;
      const row = (k) => curve(lane(pts[i0], j, e, k), lane(pts[i], j, e, k), lane(pts[i + 1], j, e, k), lane(pts[i3], j, e, k), f);
      const x = curve(xs[i0], xs[i], xs[i + 1], xs[i3], f);
      let y = row(1); if (adjust) y = adjust(x, y, w);
      return new T.Vector3(x, y, Math.max(row(0), 0) * side);
    };
    const normal = (u, w, side) => {
      const e = 0.004, w0 = Math.min(w, 1 - e), u0 = Math.min(u, 1 - e), p = at(u0, w0, side);
      return at(u0 + e, w0, side).sub(p).cross(at(u0, w0 + e, side).sub(p)).multiplyScalar(side).normalize();
    };
    const uAt = (x) => { // u at which the surface reaches x
      let lo = 0, hi = 1;
      for (let i = 0; i < 24; i++) { const m = (lo + hi) / 2; if (smooth(xs, m * ns) < x) lo = m; else hi = m; }
      return lo;
    };
    return { at, normal, uAt };
  }

  function geometry(pos, index, normals) {
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    g.setIndex(index);
    if (normals) g.setAttribute('normal', new T.Float32BufferAttribute(normals, 3)); else g.computeVertexNormals();
    return g;
  }

  // The whole surface, both sides, with closed ends.
  function skin(surf, rows, cols) {
    const pos = [], index = [], width = cols * 2 + 1;
    for (let r = 0; r <= rows; r++) for (let c = 0; c < width; c++) {
      pos.push(...surf.at(r / rows, (c <= cols ? c : cols * 2 - c) / cols, c <= cols ? 1 : -1).toArray());
    }
    for (let r = 0; r < rows; r++) for (let c = 0; c < width - 1; c++) {
      const a = r * width + c, b = a + width;
      index.push(a, b, a + 1, a + 1, b, b + 1);
    }
    for (const r of [0, rows]) for (let c = 1; c < width - 1; c++) {
      const base = r * width;
      if (r) index.push(base, base + c + 1, base + c); else index.push(base, base + c, base + c + 1);
    }
    return geometry(pos, index);
  }

  // A piece lying on the surface, both sides: lamps, stripes, vents, windows.
  function patch(surf, u0, u1, w0, w1, lift, nu = 12, nw = 6) {
    const pos = [], nor = [], index = [];
    for (const side of [1, -1]) {
      const base = pos.length / 3;
      for (let i = 0; i <= nu; i++) for (let j = 0; j <= nw; j++) {
        const u = u0 + (u1 - u0) * i / nu, w = w0 + (w1 - w0) * j / nw, n = surf.normal(u, w, side);
        pos.push(...surf.at(u, w, side).addScaledVector(n, lift).toArray()); nor.push(...n.toArray());
        if (i < nu && j < nw) {
          const a = base + i * (nw + 1) + j, b = a + nw + 1;
          if (side > 0) index.push(a, b, a + 1, a + 1, b, b + 1); else index.push(a, a + 1, b, b, a + 1, b + 1);
        }
      }
    }
    return geometry(pos, index, nor);
  }

  // A thin line drawn on the surface through [u, w] points, both sides: panel gaps, trim.
  function seam(surf, points, width, lift = 0.004) {
    const pos = [], nor = [], index = [];
    for (const side of [1, -1]) {
      const path = [];
      for (let i = 0; i < points.length - 1; i++) for (let k = 0; k < 10; k++) {
        const f = k / 10, a = points[i], b = points[i + 1]; path.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]);
      }
      path.push(points[points.length - 1]);
      const base = pos.length / 3, p = path.map(([u, w]) => surf.at(u, w, side));
      path.forEach(([u, w], i) => {
        const n = surf.normal(u, w, side), t = p[Math.min(i + 1, p.length - 1)].clone().sub(p[Math.max(i - 1, 0)]);
        const across = n.clone().cross(t).normalize().multiplyScalar(width / 2);
        for (const s of [-1, 1]) { pos.push(...p[i].clone().addScaledVector(n, lift).addScaledVector(across, s).toArray()); nor.push(...n.toArray()); }
        if (i) { const k = base + i * 2; index.push(k - 2, k, k - 1, k - 1, k, k + 1); }
      });
    }
    return geometry(pos, index, nor);
  }

  // Merges every mesh under a group into one mesh per material.
  function bake(group) {
    group.updateMatrixWorld(true);
    const inverse = group.matrixWorld.clone().invert(), piles = new Map();
    group.traverse((o) => {
      if (!o.isMesh) return;
      const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
      g.applyMatrix4(inverse.clone().multiply(o.matrixWorld));
      if (!piles.has(o.material)) piles.set(o.material, []);
      piles.get(o.material).push(g); o.geometry.dispose();
    });
    group.clear();
    for (const [mat, list] of piles) {
      const g = new T.BufferGeometry();
      for (const name of ['position', 'normal']) {
        const all = new Float32Array(list.reduce((n, p) => n + p.attributes[name].array.length, 0));
        let at = 0; for (const p of list) { all.set(p.attributes[name].array, at); at += p.attributes[name].array.length; }
        g.setAttribute(name, new T.BufferAttribute(all, 3));
      }
      list.forEach((p) => p.dispose());
      const m = new T.Mesh(g, mat); m.castShadow = true; group.add(m);
    }
  }

  function materials(paint) {
    const { MeshStandardMaterial: Plain, MeshPhysicalMaterial: Coated } = T; // clear coat is too costly for old phones
    const gloss = (color, { side, metalness = 0.5 } = {}) => R.lite ? new Plain({ color, metalness, roughness: 0.3, side: side ?? T.FrontSide }) : new Coated({ color, metalness, roughness: 0.42, clearcoat: 1, clearcoatRoughness: 0.14, side: side ?? T.FrontSide });
    return {
      parts: {
        body: gloss(paint.body, { side: T.DoubleSide }), roof: gloss(paint.roof), stripe: gloss(paint.stripe, { metalness: 0.2 }),
        rims: new T.MeshStandardMaterial({ color: paint.rims, metalness: 0.75, roughness: 0.28 }),
        spoiler: gloss(paint.spoiler), calipers: new T.MeshStandardMaterial({ color: paint.calipers, roughness: 0.4 }),
      },
      glass: R.lite ? new Plain({ color: '#07090d', metalness: 0.3, roughness: 0.12 }) : new Coated({ color: '#07090d', metalness: 0.2, roughness: 0.16, clearcoat: 1, clearcoatRoughness: 0.14 }),
      black: new T.MeshStandardMaterial({ color: '#0d0e11', roughness: 0.55, metalness: 0.2, side: T.DoubleSide }),
      gap: new T.MeshStandardMaterial({ color: '#020203', roughness: 1, side: T.DoubleSide }),
      rubber: new T.MeshStandardMaterial({ color: '#131418', roughness: 0.88 }),
      metal: new T.MeshStandardMaterial({ color: '#b9bec7', metalness: 0.95, roughness: 0.28 }),
      disc: new T.MeshStandardMaterial({ color: '#7d828b', metalness: 0.8, roughness: 0.42 }),
      plate: new T.MeshStandardMaterial({ color: '#f0f0ea', roughness: 0.6 }),
      head: new T.MeshStandardMaterial({ color: '#fff', emissive: '#eaf3ff', emissiveIntensity: 1.4 }),
      amber: new T.MeshStandardMaterial({ color: '#ff8a1c', emissive: '#ff7a00', emissiveIntensity: 0.5 }),
      tail: new T.MeshStandardMaterial({ color: '#300', emissive: '#ff1420', emissiveIntensity: 1.5 }),
    };
  }

  // Tyre, rim and disc. The outer face looks along +z. Returns the spinning part and the fixed brake.
  function buildWheel(m, r, width, open, style = open ? 'nine' : 'split') {
    const N = R.lite ? 18 : 40;
    const spin = new T.Group(), fixed = new T.Group(), half = width / 2, rim = r * 0.72;
    const add = (parent, geo, mat, x = 0, y = 0, z = 0) => { const o = new T.Mesh(geo, mat); o.position.set(x, y, z); parent.add(o); return o; };
    const tyre = [[rim, -half], [r * 0.93, -half], [r * 0.985, -half * 0.8], [r, -half * 0.55], [r, half * 0.55], [r * 0.985, half * 0.8], [r * 0.93, half], [rim, half]];
    add(spin, new T.LatheGeometry(tyre.map(([a, b]) => new T.Vector2(a, b)), N).rotateX(Math.PI / 2), m.rubber);
    for (const g of [-0.28, 0.28]) add(spin, new T.TorusGeometry(r * 0.997, 0.008, 4, N), m.gap, 0, 0, half * g); // tread grooves
    add(spin, new T.TorusGeometry(r * 0.86, 0.005, 4, N), m.disc, 0, 0, half * 1.0);                                // sidewall line
    add(spin, new T.CylinderGeometry(rim, rim, width * 0.9, N, 1, true).rotateX(Math.PI / 2), m.black);             // barrel
    add(spin, new T.CircleGeometry(rim, 28), m.black, 0, 0, -half * 0.4);
    add(spin, new T.TorusGeometry(rim * 0.98, 0.016, R.lite ? 5 : 8, N), m.parts.rims, 0, 0, half * 0.93);
    // Rim designs: [spokes, sideways leans, width, twist]
    const [spokes, leans, thick, twist] = { split: [5, [-0.16, 0.16], 0.034, 0], nine: [9, [0], 0.026, 0], mesh: [10, [-0.3, 0.3], 0.018, 0],
      star: [5, [0], 0.1, 0], turbine: [14, [0.22], 0.03, 0.7], six: [6, [0], 0.07, 0], wire: [16, [-0.22, 0.22], 0.008, 0] }[style] || [1, [0], 0.03, 0];
    if (style === 'disc') { // smooth covers
      add(spin, new T.CylinderGeometry(rim * 0.9, rim * 0.96, 0.03, N).rotateX(Math.PI / 2), m.parts.rims, 0, 0, half * 0.78);
      for (let i = 0; i < 5; i++) add(spin, new T.CylinderGeometry(rim * 0.09, rim * 0.09, 0.01, 10).rotateX(Math.PI / 2), m.gap, Math.cos(i * 1.257) * rim * 0.62, Math.sin(i * 1.257) * rim * 0.62, half * 0.92);
    } else for (let i = 0; i < spokes; i++) for (const lean of leans) {
      const arm = new T.Group(); arm.rotation.z = i * Math.PI * 2 / spokes + lean;
      const s = add(arm, new T.BoxGeometry(thick, rim * 0.86, 0.034), m.parts.rims, 0, rim * 0.53, half * 0.72);
      s.rotation.x = -0.12; s.rotation.y = twist; spin.add(arm);
    }
    add(spin, new T.CylinderGeometry(rim * 0.2, rim * 0.24, 0.05, N / 2).rotateX(Math.PI / 2), m.parts.rims, 0, 0, half * 0.76);
    for (let i = 0; i < 5; i++) add(spin, new T.CylinderGeometry(0.012, 0.012, 0.02, 6).rotateX(Math.PI / 2), m.metal, Math.cos(i * 1.257) * rim * 0.14, Math.sin(i * 1.257) * rim * 0.14, half * 0.93);
    add(spin, new T.CylinderGeometry(rim * 0.74, rim * 0.74, 0.025, N).rotateX(Math.PI / 2), m.disc, 0, 0, half * 0.12);
    const cal = add(fixed, new T.TorusGeometry(rim * 0.66, 0.05, 8, 10, 1.1), m.parts.calipers, 0, 0, half * 0.24); cal.rotation.z = 2.5; cal.scale.z = 0.9;
    bake(spin); bake(fixed);
    return { spin, fixed };
  }

  function assemble(root, body, m, spec, { axleF, axleR, track, r, width, L, half, bonnet, exhausts, open, rim, wings = [] }) {
    bake(body);
    const wheels = [];
    for (const [x, front] of [[axleF, true], [axleR, false]]) for (const side of [-1, 1]) {
      const hub = new T.Group(), face = new T.Group(), { spin, fixed } = buildWheel(m, r, front || !open ? width : width * 1.2, open, rim);
      if (side < 0) face.rotation.y = Math.PI;
      hub.position.set(x, r, side * track); face.add(spin, fixed); hub.add(face); root.add(hub);
      wheels.push({ hub, spin, front, turn: side });
    }
    const flameMat = new T.MeshBasicMaterial({ color: new T.Color(1.2, 3, 9), transparent: true, opacity: 0.85, blending: T.AdditiveBlending, depthWrite: false });
    const flames = exhausts.map(([x, y, z]) => {
      const f = new T.Mesh(new T.ConeGeometry(0.1, 1, 12, 1, true).translate(0, 0.5, 0), flameMat);
      f.rotation.z = Math.PI / 2; f.position.set(x, y, z); f.visible = false; body.add(f); return f;
    });
    // Soft dark patch that anchors the car to the road
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d'), grad = g.createRadialGradient(32, 32, 6, 32, 32, 32);
    grad.addColorStop(0, 'rgba(0,0,0,.85)'); grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad; g.fillRect(0, 0, 64, 64);
    const shade = new T.Mesh(new T.PlaneGeometry(L * 1.18, half * 2.9), new T.MeshBasicMaterial({ map: new T.CanvasTexture(c), transparent: true, depthWrite: false }));
    shade.rotation.x = -Math.PI / 2; shade.position.y = 0.03; shade.renderOrder = 2; root.add(shade);
    return { root, body, wheels, flames, shade, tail: m.tail, head: m.head, parts: m.parts, dark: m.black, length: L, half: track + 0.15, wheelRadius: r, axleF, axleR, bonnet, wings };
  }

  // ---------- Closed cars ----------
  function buildRoadCar(spec, paint) {
    const root = new T.Group(), body = new T.Group(), m = materials(paint), sh = spec.shape;
    root.add(body);
    const L = spec.length / 10 * 0.9, half = Math.min(spec.width / 10 * 0.41, 1.1);
    const { cabin, roof, nose, wing, deck = 0.86, ride = 0, wheel = 0.35, flare = 0, narrow = 1 } = sh, wings = [];
    const roundLamps = sh.retro || sh.square || sh.rally || sh.lamps === 'round';
    const axleF = L * 0.31, axleR = -L * 0.3, up = deck - 0.86;
    const put = (geo, mat, x = 0, y = 0, z = 0) => { const o = new T.Mesh(geo, mat); o.position.set(x, y, z); body.add(o); return o; };
    const box = (w, h, d, x, y, z, mat) => put(new T.BoxGeometry(w, h, d), mat, x, y, z);
    const rod = (r, len, x, y, z, mat, axis = 'x') => { const g = new T.CylinderGeometry(r, r, len, 16); if (axis === 'x') g.rotateZ(Math.PI / 2); if (axis === 'z') g.rotateX(Math.PI / 2); return put(g, mat, x, y, z); };
    const both = (fn) => [-1, 1].forEach(fn);

    // Body shell. e: how square the shoulders are.
    const e = sh.square ? 0.9 : sh.rally ? 0.93 : 0.84, end = sh.square || sh.rally ? 0.94 : sh.retro ? 0.7 : 0.88;
    const front = sh.square || sh.rally ? 0.9 : sh.retro ? 0.66 : 0.74;
    const section = (t, w, sill, s, top) => [t * L, [[w * 0.95, sill + ride], [w, (sill + ride + s) / 2], [w * 0.97, s],
      [w * e, s + (top - s) * 0.75], [w * 0.45, top], [0, top + 0.015]]];
    const tailY = sh.retro ? deck - 0.14 : deck;
    const shell = surface([
      section(-0.5, half * end, 0.42, 0.7 + up * 0.8, tailY - 0.03), section(-0.46, half * Math.min(end + 0.07, 1), 0.32, 0.76 + up, tailY + 0.02),
      section(-0.3, half * (1.02 + flare), 0.2, 0.84 + up, deck + 0.02), section(-0.08, half * 0.92, 0.17, 0.72 + up, deck - 0.02),
      section(0.12, half * 0.92, 0.17, 0.72 + up, deck - 0.04), section(0.3, half * (1 + flare), 0.2, 0.8 + up, (deck + nose) / 2 + 0.02),
      section(0.43, half * Math.max(0.94, front), 0.22, nose * 0.86, nose), section(0.5, half * front, 0.26, nose * 0.66, nose * 0.78),
    ], (x, y, w) => { // lift the lower edge over each wheel to cut the arches
      if (w > 0.42) return y;
      let floor = 0;
      for (const ax of [axleF, axleR]) {
        const r = wheel + 0.05, d = Math.abs(x - ax);
        if (d < r) floor = Math.max(floor, wheel + Math.sqrt(r * r - d * d));
      }
      return Math.max(y, floor - w * 0.05);
    });
    const U = (t) => shell.uAt(t * L);
    put(R.lite ? skin(shell, 64, 10) : skin(shell, 120, 16), m.parts.body);

    // Panel gaps: doors, bonnet, boot, bumpers, sills
    const mid = (t) => cabin[0] + (cabin[1] - cabin[0]) * t;
    const doorB = Math.max(mid(0.3), -0.3 + (wheel + 0.1) / L), doorF = Math.min(mid(0.88), 0.31 - (wheel + 0.12) / L);
    const line = (pts, w = 0.011, mat = m.gap) => put(seam(shell, pts.map(([t, v]) => [U(t), v]), w), mat);
    line([[doorB, 0.6], [doorB, 0.09], [doorF, 0.09], [doorF, 0.6]]);
    if (doorF - doorB > 0.3) line([[(doorB + doorF) / 2, 0.6], [(doorB + doorF) / 2, 0.09]]);
    line([[mid(1) + 0.01, 0.68], [0.425, 0.68], [0.44, 1]]);
    if (cabin[0] > -0.4) line([[cabin[0] - 0.01, 0.7], [-0.47, 0.7]]);
    line([[0.41, 0.12], [0.41, 0.6]]); line([[-0.435, 0.14], [-0.435, 0.6]]);
    line([[-0.2, 0.05], [0.2, 0.05]], 0.05, m.black);
    put(patch(shell, U(doorB + 0.025), U(doorB + 0.06), 0.34, 0.37, 0.016), sh.retro ? m.metal : m.black);         // door handles
    put(patch(shell, U(-0.245), U(-0.225), 0.45, 0.52, 0.006), m.gap);                                              // fuel flap
    if (!sh.retro && !sh.rally) put(patch(shell, U(0.155), U(0.195), 0.18, 0.36, 0.006), m.black);                 // vents behind front wheels
    put(patch(shell, 0.004, 0.996, 0.915, 1, 0.006, 90, 4), m.parts.stripe);
    for (const t of [0.34, 0.36, 0.38]) if (!sh.scoop && !sh.retro) put(patch(shell, U(t), U(t + 0.008), 0.74, 0.86, 0.007), m.black); // bonnet louvres

    // Underbody, bumpers and grille
    box(L * 0.9, 0.34, half * 1.25, 0, 0.36 + ride, 0, m.black);
    both((s) => box(L * 0.3, 0.09, 0.1, 0.02 * L, 0.2 + ride, s * half * 0.92, m.black));
    const face = L * 0.5 - 0.02, fw = half * front;
    box(0.08, nose * 0.2, fw * 1.2, face, nose * 0.52, 0, m.black);
    for (let i = 0; i < 4; i++) box(0.09, 0.008, fw * 1.18, face + 0.004, nose * (0.445 + i * 0.05), 0, sh.retro || sh.square ? m.metal : m.disc);
    both((s) => { box(0.12, 0.13, fw * 0.36, L * 0.468, 0.36 + ride, s * fw * 0.86, m.black).rotation.y = s * 0.5; });
    if (!sh.retro && !sh.rally) {
      box(0.2, 0.03, fw * 2.1, L * 0.47, 0.19, 0, m.black);
      both((s) => { box(0.24, 0.1, 0.02, L * 0.455, 0.23, s * fw * 1.08, m.black); });
      for (let i = -2; i <= 2; i++) box(0.3, 0.16, 0.022, -L * 0.485, 0.3, i * half * 0.24, m.black);
    }
    box(0.2, 0.2, half * 1.45, -L * 0.478, 0.33 + ride, 0, m.black);
    const back = -L * 0.5, lampY = 0.67 + up * 0.8;
    box(0.02, 0.11, 0.46, back - 0.012, 0.52 + ride, 0, m.plate); box(0.012, 0.06, 0.34, back - 0.02, 0.52 + ride, 0, m.gap);

    // Cabin glass with painted roof and pillars
    const hatch = cabin[0] < -0.4, base = deck - 0.1, tall = roof - deck;
    const ring = (t, full, top, w = full * narrow) => [mid(t) * L, [[half * w, base], [half * w * 0.95, deck + (top - deck) * 0.5], [half * w * 0.8, deck + (top - deck) * 0.9], [half * w * 0.4, top], [0, top + 0.015]]];
    const wide = sh.rally ? 0.08 : 0, rearTop = hatch ? roof - tall * 0.1 : deck + 0.03, backTop = hatch ? roof : deck + tall * 0.72;
    const cab = surface([ring(0, 0.72 + wide * 1.8, rearTop), ring(0.2, 0.79 + wide, backTop), ring(0.4, 0.82 + wide, roof), ring(0.6, 0.82 + wide, roof - 0.015),
      ring(0.8, 0.78 + wide, deck + tall * 0.6), ring(1, 0.7 + wide, deck - 0.03)]);
    if (sh.open) { // no roof: windscreen, seats, roll hoops
      put(patch(cab, 0.72, 0.97, 0.12, 1, 0, 14, 12), m.glass); put(seam(cab, [[0.72, 0.1], [0.72, 1]], 0.035, 0.006), sh.retro ? m.metal : m.black);
      const seatX = mid(0.42) * L, long = Math.min(1.75, (cabin[1] - cabin[0]) * L * 0.72);
      put(new T.SphereGeometry(0.5, 24, 12).scale(long, 0.12, half * 1.32), m.gap, seatX, deck + 0.02, 0);
      both((s) => { const z = s * half * 0.36;
        box(0.14, 0.42, 0.4, seatX - long * 0.28, deck + 0.1, z, m.parts.stripe).rotation.z = 0.2; box(0.1, 0.13, 0.22, seatX - long * 0.31, deck + 0.36, z, m.parts.stripe).rotation.z = 0.2;
        if (!sh.rally) put(new T.TorusGeometry(0.19, 0.024, 8, 20, Math.PI).rotateY(Math.PI / 2), m.metal, seatX - long * 0.4, deck + 0.27, z); });
      put(new T.TorusGeometry(0.16, 0.016, 8, 20).rotateY(Math.PI / 2).rotateZ(0.35), m.black, seatX + long * 0.25, deck + 0.13, half * 0.36);
      if (sh.rally) both((s) => { // roll cage
        const z = s * half * 0.62; rod(0.03, 0.9, seatX - long * 0.42, deck + 0.42, z, m.parts.spoiler, 'y'); rod(0.03, long * 0.75, seatX - long * 0.05, deck + 0.86, z, m.parts.spoiler);
        const bar = rod(0.03, 0.95, seatX + long * 0.44, deck + 0.45, z, m.parts.spoiler, 'y'); bar.rotation.z = 0.35; if (s > 0) { rod(0.03, half * 1.24, seatX - long * 0.42, deck + 0.86, 0, m.parts.spoiler, 'z'); rod(0.03, half * 1.24, seatX + long * 0.31, deck + 0.86, 0, m.parts.spoiler, 'z'); } });
    } else {
    put(R.lite ? skin(cab, 26, 8) : skin(cab, 44, 14), m.glass);
    const r0 = hatch ? 0.01 : 0.2;
    put(patch(cab, r0, 0.66, 0.6, 1, 0.012, 26, 10), m.parts.roof);
    put(seam(cab, [[r0, 0.6], [0.66, 0.6]], 0.03, 0.013), m.parts.roof);
    put(patch(cab, r0 + 0.004, 0.656, 0.86, 1, 0.017, 26, 4), m.parts.stripe);
    put(seam(cab, [[0.66, 0.6], [0.82, 0.55], [0.995, 0.5]], 0.055, 0.008), m.parts.body);        // windscreen pillar
    put(seam(cab, [[0.42, 0.62], [0.4, 0.2]], 0.07, 0.007), m.black);                             // door pillar
    put(seam(cab, [[hatch ? 0.16 : 0.24, 0.62], [hatch ? 0.12 : 0.06, 0.2]], 0.13, 0.008), m.parts.body); // rear pillar
    if (!hatch) for (const u of [0.05, 0.09, 0.13]) put(patch(cab, u, u + 0.012, 0.72, 1, 0.012), m.black);        // rear slats
    }
    both((s) => {
      const w = box(0.012, 0.012, half * 0.52 * narrow, mid(0.965) * L, deck + tall * 0.1, s * half * 0.26, m.black); w.rotation.x = s * 0.06; // wipers
      const mx = mid(0.82) * L, mz = s * half * 0.93, my = deck + 0.1;
      const shellMirror = put(new T.SphereGeometry(0.1, 14, 10).scale(0.75, 0.55, 1), sh.retro ? m.metal : m.parts.body, mx, my, mz);
      shellMirror.rotation.y = s * 0.2;
      put(new T.CircleGeometry(0.06, 14).scale(1.35, 0.8, 1).rotateY(-Math.PI / 2), m.glass, mx - 0.077, my, mz);
      box(0.03, 0.06, 0.12, mx + 0.01, my - 0.05, s * half * 0.86, m.black);
    });

    // Lamps
    if (sh.lamps === 'bar') { // one thin light across the whole nose
      put(patch(shell, U(0.452), U(0.476), 0.5, 1, 0.007, 4, 14), m.gap); put(patch(shell, U(0.459), U(0.468), 0.52, 1, 0.013, 3, 14), m.head);
    } else if (roundLamps) {
      const r = sh.retro ? 0.1 : 0.085, y = nose * (sh.retro ? 0.8 : 0.66);
      const zs = sh.square ? [0.62, 0.86] : [0.78];
      both((s) => zs.forEach((z) => {
        const x = L * (sh.retro ? 0.478 : 0.494), pz = s * fw * z;
        rod(r * 1.3, 0.09, x - 0.02, y, pz, sh.retro ? m.metal : m.black); rod(r, 0.09, x - 0.012, y, pz, m.head);
      }));
    } else {
      put(patch(shell, U(0.385), U(0.452), 0.46, 0.66, 0.004), m.gap);
      put(patch(shell, U(0.393), U(0.446), 0.56, 0.62, 0.011), m.head);
      put(patch(shell, U(0.41), U(0.44), 0.49, 0.53, 0.011), m.head);
    }
    put(patch(shell, U(0.36), U(0.385), 0.4, 0.43, 0.007), m.amber);
    if (sh.retro) {
      both((s) => { rod(0.055, 0.05, back + 0.01, 0.63, s * half * 0.48, m.tail); rod(0.055, 0.05, back + 0.01, 0.63, s * half * 0.3, m.tail); });
      rod(0.04, half * 1.35, back - 0.03, 0.42, 0, m.metal, 'z'); rod(0.04, half * 1.2, L * 0.505, 0.36, 0, m.metal, 'z');
    } else {
      box(0.05, 0.14, half * end * 1.75, back + 0.012, lampY, 0, m.black);
      if (sh.tails === 'round') both((s) => [0.45, 0.74].forEach((z) => { rod(0.062, 0.05, back - 0.006, lampY, s * half * end * z, m.tail); rod(0.025, 0.056, back - 0.008, lampY, s * half * end * z, m.amber); }));
      else if (sh.square) both((s) => [0.4, 0.58, 0.76].forEach((z) => box(0.05, 0.1, half * 0.13, back - 0.004, lampY, s * half * z, m.tail)));
      else if (hatch) both((s) => { box(0.05, 0.1, half * 0.3, back - 0.004, lampY, s * half * 0.68, m.tail); box(0.05, 0.03, half * 0.3, back - 0.005, lampY - 0.04, s * half * 0.68, m.amber); });
      else { box(0.05, 0.04, half * 1.5, back - 0.006, lampY + 0.012, 0, m.tail); both((s) => box(0.05, 0.03, half * 0.3, back - 0.006, lampY - 0.04, s * half * 0.6, m.tail)); }
    }

    // Spoiler
    if (wing > 0.1) {
      const y = deck + wing;
      const foil = put(new T.CylinderGeometry(0.19, 0.19, half * 1.86, 20).rotateX(Math.PI / 2).scale(1, 0.13, 1), m.parts.spoiler, -L * 0.45, y, 0); foil.rotation.z = -0.12; // trailing edge up, so it presses the car down
      wings.push({ x: -L * 0.45, y, span: half * 1.86, chord: 0.38, angle: 0.12, plate: 0.18 });
      if (wing > 0.3) wings.push({ x: -L * 0.485, y: y + 0.09, span: half * 1.86, chord: 0.18, angle: 0.35, plate: 0.18 });
      if (wing > 0.3) put(new T.CylinderGeometry(0.09, 0.09, half * 1.86, 16).rotateX(Math.PI / 2).scale(1, 0.15, 1), m.parts.spoiler, -L * 0.485, y + 0.09, 0).rotation.z = -0.35;
      both((s) => {
        box(0.1, wing, 0.03, -L * 0.44, deck + wing / 2 - 0.02, s * half * 0.55, m.black).rotation.z = 0.15;
        box(0.42, 0.18, 0.02, -L * 0.45, y + 0.01, s * half * 0.93, m.parts.spoiler);
      });
    } else if (hatch && !sh.open) {
      const lip = put(new T.CylinderGeometry(0.17, 0.17, half * 1.35, 16).rotateX(Math.PI / 2).scale(1, 0.16, 1), m.parts.spoiler, cabin[0] * L - 0.1, roof - tall * 0.08, 0); lip.rotation.z = -0.1;
    } else {
      const lip = put(new T.CylinderGeometry(0.15, 0.15, half * end * 1.6, 16).rotateX(Math.PI / 2).scale(1, 0.2, 1), m.parts.spoiler, -L * 0.475, tailY + 0.045, 0); lip.rotation.z = -0.22;
    }

    if (sh.scoop) { box(0.55, 0.09, half * 0.56, L * 0.23, deck + 0.01, 0, m.parts.stripe).rotation.z = -0.06; box(0.03, 0.055, half * 0.48, L * 0.23 + 0.275, deck + 0.005, 0, m.gap); }
    if (sh.bed) { // pickup: open load bed behind the cab
      const from = -0.475 * L, to = mid(-0.02) * L, long = to - from, x = (from + to) / 2;
      put(patch(shell, U(-0.465), U(cabin[0] - 0.015), 0.8, 1, 0.01, 10, 8), m.gap);
      both((s) => { box(long, 0.2, 0.07, x, deck + 0.07, s * half * 0.83, m.parts.body); rod(0.02, long, x, deck + 0.21, s * half * 0.83, m.black); });
      box(0.07, 0.2, half * 1.6, from + 0.03, deck + 0.07, 0, m.parts.body);
      rod(0.035, half * 1.4, to - 0.1, deck + 0.62, 0, m.black, 'z'); both((s) => rod(0.035, 0.6, to - 0.1, deck + 0.32, s * half * 0.7, m.black, 'y'));
    }
    if (sh.fin) { const from = -0.47 * L, to = mid(0.3) * L; const g = new T.BufferGeometry(); const y0 = deck - 0.05, y1 = roof - 0.02, t = 0.012;
      const P = [[from, y0], [to, y1 - 0.12], [from + 0.25, y1 + 0.12], [from, y1 + 0.12]], pos = [];
      for (const [a, b, c] of [[0, 1, 2], [0, 2, 3]]) for (const z of [t, -t]) for (const k of z > 0 ? [a, b, c] : [a, c, b]) pos.push(P[k][0], P[k][1], z);
      g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.computeVertexNormals(); put(g, m.parts.spoiler);
    }
    if (sh.rally && !sh.bed && !sh.open) { // roof rack, light bar, bull bar, spare wheel, mud flaps
      const ry = roof + 0.11, rx = mid(0.35) * L;
      both((s) => { rod(0.022, 1.5, rx, ry, s * half * 0.6, m.black); [-0.65, 0, 0.65].forEach((x) => rod(0.018, 0.12, rx + x, ry - 0.06, s * half * 0.6, m.black, 'y')); });
      for (let i = 0; i < 6; i++) rod(0.016, half * 1.2, rx - 0.7 + i * 0.28, ry, 0, m.black, 'z');
      for (let i = 0; i < 4; i++) { const z = (i - 1.5) * half * 0.32; rod(0.085, 0.1, rx + 0.78, ry + 0.04, z, m.black); rod(0.07, 0.1, rx + 0.79, ry + 0.04, z, m.head); }
    }
    if (sh.rally) {
      both((s) => rod(0.03, 0.5, L * 0.53, 0.62, s * half * 0.42, m.metal, 'y')); [0.48, 0.84].forEach((y) => rod(0.03, half * 1.3, L * 0.53, y, 0, m.metal, 'z'));
      put(new T.TorusGeometry(0.27, 0.11, 12, 28).rotateY(Math.PI / 2), m.rubber, back - 0.13, 1.05, 0); rod(0.2, 0.1, back - 0.13, 1.05, 0, m.parts.rims);
      both((s) => { box(0.03, 0.32, 0.3, axleR - wheel - 0.1, 0.32, s * (half - 0.14), m.black); box(0.03, 0.28, 0.3, axleF - wheel - 0.1, 0.34, s * (half - 0.14), m.black); });
    }
    if (!sh.retro && !sh.open) { const fin = box(0.13, 0.05, 0.03, mid(0.24) * L, (hatch ? roof : backTop) + 0.05, 0, m.black); fin.rotation.z = 0.2; }

    const exhausts = [];
    both((s) => (sh.square || sh.retro ? [0.42, 0.55] : [0.42]).forEach((z) => {
      const r = sh.square || sh.retro ? 0.05 : 0.075, y = 0.36 + ride * 0.7;
      put(new T.CylinderGeometry(r, r, 0.18, 18, 1, true).rotateZ(Math.PI / 2), m.black, back - 0.03, y, s * half * z);
      put(new T.TorusGeometry(r, 0.011, 8, 20).rotateY(Math.PI / 2), m.metal, back - 0.12, y, s * half * z);
      if (z === 0.42) exhausts.push([back - 0.1, y, s * half * z]);
    }));
    return assemble(root, body, m, spec, { axleF, axleR, track: half - 0.13, r: wheel, width: sh.rally ? 0.3 : 0.28, L, half, bonnet: [L * 0.12, deck + 0.3], exhausts, rim: sh.rim, wings });
  }

  // ---------- Open-wheel racer ----------
  function buildFormula(spec, paint) {
    const root = new T.Group(), body = new T.Group(), m = materials(paint), old = spec.shape.vintage, wings = [];
    root.add(body);
    const L = spec.length / 10 * 0.92, r = 0.36, axleF = L * 0.3, axleR = -L * 0.33, track = 0.84;
    const put = (geo, mat, x = 0, y = 0, z = 0) => { const o = new T.Mesh(geo, mat); o.position.set(x, y, z); body.add(o); return o; };
    const box = (w, h, d, x, y, z, mat) => put(new T.BoxGeometry(w, h, d), mat, x, y, z);
    const both = (fn) => [-1, 1].forEach(fn);
    const strut = (a, b, rad, mat) => {
      const p = new T.Vector3(...a), q = new T.Vector3(...b), d = q.clone().sub(p);
      const o = put(new T.CylinderGeometry(rad, rad, d.length(), 8), mat); o.position.copy(p).addScaledVector(d, 0.5);
      o.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), d.normalize());
    };
    const wing = (chord, span, x, y, tilt, mat, plate = 0) => { wings.push({ x, y, span, chord, angle: tilt, plate }); const o = put(new T.CylinderGeometry(chord / 2, chord / 2, span, 18).rotateX(Math.PI / 2).scale(1, 0.12, 1), mat, x, y, 0); o.rotation.z = -tilt; };

    const cut = (t, w, low, top) => [t * L, [[w * 0.8, low], [w, low + (top - low) * 0.35], [w * 0.95, low + (top - low) * 0.7], [w * 0.5, top], [0, top + 0.01]]];
    const hull = surface([cut(-0.46, 0.1, 0.24, 0.48), cut(-0.3, 0.24, 0.12, 0.72), cut(-0.12, 0.36, 0.1, 0.72), cut(0.04, 0.36, 0.1, 0.64),
      cut(0.2, 0.26, 0.14, 0.58), cut(0.38, 0.17, 0.2, 0.44), cut(0.5, 0.1, 0.2, 0.3)]);
    const U = (t) => hull.uAt(t * L);
    put(skin(hull, 80, 14), m.parts.body);
    put(patch(hull, U(0.1), 0.985, 0.8, 1, 0.006, 40, 4), m.parts.stripe);
    put(seam(hull, [[U(-0.3), 0.4], [U(0.4), 0.45]], 0.035, 0.005), m.parts.stripe);
    put(seam(hull, [[U(0.12), 0.1], [U(0.12), 1]], 0.01), m.gap);

    if (!old) { // modern: floor, pods, engine cover, halo and wings
    // Floor, sidepods with intakes, engine cover
    box(L * 0.6, 0.04, 1.42, -L * 0.07, 0.1, 0, m.black); box(L * 0.18, 0.04, 0.9, -L * 0.42, 0.13, 0, m.black);
    const pod = (t, w, low, top) => [t * L, [[w, low], [w * 1.05, (low + top) / 2], [w * 0.8, top - 0.02], [0, top]]];
    const podSurface = surface([pod(-0.3, 0.05, 0.14, 0.26), pod(-0.2, 0.17, 0.13, 0.42), pod(-0.05, 0.24, 0.13, 0.54), pod(0.07, 0.22, 0.17, 0.56)]);
    both((s) => {
      put(skin(podSurface, 30, 10), m.parts.body, 0, 0, s * 0.45);
      box(0.03, 0.27, 0.34, 0.07 * L + 0.006, 0.38, s * 0.45, m.gap);
      put(seam(podSurface, [[0.15, 0.45], [0.97, 0.45]], 0.05, 0.006), m.parts.stripe, 0, 0, s * 0.45);
    });
    const cover = surface([pod(-0.42, 0.02, 0.4, 0.5), pod(-0.28, 0.07, 0.5, 0.78), pod(-0.14, 0.12, 0.55, 1.02), pod(-0.09, 0.12, 0.6, 1.06)]);
    put(skin(cover, 24, 8), m.parts.roof); box(0.03, 0.15, 0.17, -0.09 * L + 0.006, 0.94, 0, m.gap);
    box(L * 0.2, 0.26, 0.012, -L * 0.3, 0.82, 0, m.parts.roof);

    } else { // sixties: cigar body, side exhausts, small screen
      box(L * 0.62, 0.04, 0.5, -L * 0.05, 0.11, 0, m.black);
      put(new T.SphereGeometry(0.24, 18, 10, 0, Math.PI, 0, Math.PI / 2).rotateY(Math.PI / 2).scale(0.7, 1, 1.05), m.glass, 0.42, 0.66, 0);
      box(0.5, 0.2, 0.34, -L * 0.24, 0.72, 0, m.metal); for (let i = 0; i < 4; i++) both((s) => put(new T.CylinderGeometry(0.035, 0.025, 0.16, 10), m.metal, -L * 0.24 + (i - 1.5) * 0.12, 0.88, s * 0.09));
      both((s) => { strut([-L * 0.16, 0.5, s * 0.3], [-L * 0.52, 0.42, s * 0.26], 0.04, m.metal); });
      put(patch(hull, 0.985, 1, 0, 1, 0.004), m.gap);
    }
    // Cockpit: headrest, wheel, halo
    put(new T.SphereGeometry(0.3, 20, 12).scale(1.25, 0.32, 0.8), m.gap, 0.0, 0.66, 0);
    box(0.12, 0.2, 0.34, -0.3, 0.78, 0, m.black).rotation.z = 0.25;
    put(new T.TorusGeometry(0.09, 0.014, 8, 20).rotateY(Math.PI / 2), m.black, 0.26, 0.74, 0);
    if (!old) put(new T.TorusGeometry(0.31, 0.028, 10, 28, Math.PI * 1.2).rotateZ(-Math.PI * 0.6).rotateX(Math.PI / 2).scale(1.35, 1, 1), m.parts.roof, 0, 0.98, 0);
    if (!old) strut([0.42, 0.98, 0], [0.56, 0.62, 0], 0.025, m.parts.roof);
    both((s) => { if (!old) strut([-0.2, 0.98, s * 0.28], [-0.4, 0.7, s * 0.28], 0.025, m.parts.roof);
      strut([0.42, 0.6, s * 0.3], [0.42, 0.72, s * 0.52], 0.01, m.black); box(0.05, 0.07, 0.16, 0.42, 0.75, s * 0.54, m.parts.body); });

    // Wings
    if (!old) {
    wing(0.36, 1.86, L * 0.475, 0.15, 0.05, m.parts.spoiler, 0.22); wing(0.2, 1.8, L * 0.44, 0.22, 0.25, m.parts.spoiler, 0.22); wing(0.16, 1.76, L * 0.415, 0.29, 0.42, m.parts.spoiler, 0.22);
    both((s) => { box(0.48, 0.22, 0.02, L * 0.455, 0.21, s * 0.93, m.parts.spoiler); strut([L * 0.47, 0.17, s * 0.08], [L * 0.46, 0.28, s * 0.07], 0.018, m.black); });
    wing(0.36, 1.16, -L * 0.47, 0.9, 0.12, m.parts.spoiler, 0.62); wing(0.18, 1.16, -L * 0.505, 1.0, 0.5, m.parts.spoiler, 0.62); wing(0.2, 1.1, -L * 0.47, 0.46, 0.15, m.black, 0.62);
    both((s) => box(0.5, 0.62, 0.02, -L * 0.475, 0.78, s * 0.585, m.parts.spoiler)); strut([-L * 0.45, 0.42, 0], [-L * 0.47, 0.88, 0], 0.025, m.black);
    }
    box(0.05, 0.1, 0.09, -L * 0.5, 0.36, 0, m.tail); if (!old) box(0.03, 0.04, 1.0, -L * 0.525, 0.9, 0, m.tail);

    // Suspension
    for (const [x, inner] of [[axleF, 0.17], [axleR, 0.18]]) both((s) => {
      for (const [dx, y] of [[0.22, 0.44], [-0.22, 0.44], [0.24, 0.24], [-0.24, 0.24]]) strut([x + dx, y, s * inner], [x, y === 0.44 ? 0.46 : 0.24, s * (track - 0.12)], 0.013, m.black);
      strut([x, 0.52, s * inner], [x, 0.26, s * (track - 0.14)], 0.013, m.metal);
    });
    put(new T.CylinderGeometry(0.06, 0.06, 0.25, 16, 1, true).rotateZ(Math.PI / 2), m.metal, -L * 0.47, 0.6, 0);
    return assemble(root, body, m, spec, { axleF, axleR, track, r, width: 0.32, L, half: 0.96, bonnet: [0.05, 1.12], exhausts: [[-L * 0.5, 0.6, 0]], open: true, rim: spec.shape.rim, wings });
  }

  const buildCar3d = (spec, paint = spec.paint) => (spec.shape.formula ? buildFormula : buildRoadCar)(spec, { ...spec.paint, ...paint });

  // See-through version for the ghost: a depth-only pass hides its insides, then a tinted shell.
  // What the airflow simulation needs to know about a car: every solid triangle, and each
  // vertex with its normal. Wings are left out of the triangles; they are too thin for the grid (see aero.js).
  function airModel(car) {
    const meshes = [], tris = [], turned = car.wheels.map((w) => w.hub.rotation.y), v = new T.Vector3();
    car.wheels.forEach((w) => { w.hub.rotation.y = 0; }); car.root.updateMatrixWorld(true);
    car.root.traverse((o) => { if (o.isMesh && o !== car.shade && !car.flames.includes(o)) meshes.push(o); });
    const count = meshes.reduce((n, m) => n + m.geometry.attributes.position.count, 0), verts = new Float32Array(count * 3), normals = new Float32Array(count * 3);
    const inWing = (k) => car.wings.some((w) => Math.abs(verts[k] - w.x) < w.chord / 2 + 0.02 && Math.abs(verts[k + 1] - w.y) < w.chord * 0.3 + 0.02 && Math.abs(verts[k + 2]) < w.span / 2 + 0.005);
    let at = 0;
    for (const m of meshes) {
      const p = m.geometry.attributes.position, n = m.geometry.attributes.normal, index = m.geometry.index, first = at;
      for (let i = 0; i < p.count; i++, at++) { v.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld).toArray(verts, at * 3); v.fromBufferAttribute(n, i).transformDirection(m.matrixWorld).toArray(normals, at * 3); }
      const corners = index ? index.count : p.count;
      for (let i = 0; i < corners; i += 3) {
        const k = [0, 1, 2].map((c) => (first + (index ? index.getX(i + c) : i + c)) * 3);
        if (m.material === car.parts.spoiler || m.material === car.dark ? k.every(inWing) : false) continue;
        for (const j of k) tris.push(verts[j], verts[j + 1], verts[j + 2]);
      }
    }
    car.wheels.forEach((w, i) => { w.hub.rotation.y = turned[i]; }); car.root.updateMatrixWorld(true);
    return { meshes, tris: new Float32Array(tris), verts, normals };
  }

  function buildGhost3d(spec, paint) {
    const car = buildCar3d(spec, paint), tint = new T.Color(car.parts.body.color).lerp(new T.Color('#6fc4ff'), 0.75);
    const depth = new T.MeshBasicMaterial({ colorWrite: false });
    const shell = new T.MeshStandardMaterial({ color: tint, emissive: tint, emissiveIntensity: 0.55, transparent: true, opacity: 0.38, roughness: 0.3, depthWrite: false });
    const meshes = [];
    car.shade.removeFromParent(); car.flames.forEach((f) => f.removeFromParent());
    car.root.traverse((o) => { if (o.isMesh) meshes.push(o); });
    for (const o of meshes) {
      o.material = depth; o.castShadow = false; o.renderOrder = 4;
      const top = new T.Mesh(o.geometry, shell); top.renderOrder = 5; o.add(top);
    }
    car.shell = shell;
    return car;
  }

  R.airModel = airModel; Object.assign(R, { buildCar3d, buildGhost3d });
})(globalThis.RushIT = globalThis.RushIT || {});
