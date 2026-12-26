// Empty grandstands beside the track.
(function (R) {
  const T = THREE, U = 0.1;
  const ROWS = 6, DEEP = 0.95, RISE = 0.5, WIDE = 26;

  // Finds clear ground beside the track. free(x, y, gap) says whether a point is off it.
  function planStands(track, at, sides, free) {
    const pts = track.points, stands = [];
    const tryStand = (i, s) => {
      const near = track.limit + 40, far = near + (ROWS * DEEP + 2.5) / U;
      const [ax, ay] = at(i, s * near), n = sides[((i % pts.length) + pts.length) % pts.length], tx = n.y, ty = -n.x;
      for (const a of [-1, -0.5, 0, 0.5, 1]) for (const d of [0, 0.5, 1]) {
        const x = ax + tx * a * WIDE / 2 / U + n.x * s * d * (far - near), y = ay + ty * a * WIDE / 2 / U + n.y * s * d * (far - near);
        if (!free(x, y, 18)) return false;
      }
      if (stands.some((o) => Math.hypot(o.x - ax, o.y - ay) < 900)) return false;
      stands.push({ x: ax, y: ay, turn: Math.atan2(n.x * s, n.y * s) });
      return true;
    };
    const index = (s) => pts.findLastIndex((p) => p.s <= Math.max(0, s));
    for (const i of [22, 45, 10]) if (tryStand(i, -1) || tryStand(i, 1)) break; // beside the start line
    const wanted = [Math.floor(track.corners.length * 0.35), Math.floor(track.corners.length * 0.7)];
    wanted.forEach((k, j) => { // two more before corners, on the outside
      for (let t = 0; t < track.corners.length && stands.length < j + 2; t++) {
        const c = track.corners[(k + t) % track.corners.length]; tryStand(index(c.from - 160), -Math.sign(c.turn));
      }
    });
    const blocked = (x, y, gap) => stands.some((o) => Math.hypot(o.x - x, o.y - y) < 190 + gap);
    return { stands, blocked };
  }

  function buildStands(plan, height) {
    const root = new T.Group();
    const flat = (color, extra) => (R.lite ? new T.MeshLambertMaterial({ color, side: extra?.side ?? T.FrontSide }) : new T.MeshStandardMaterial({ color, roughness: 0.8, ...extra }));
    const steel = flat('#39414f', { metalness: 0.5, roughness: 0.5 }), concrete = flat('#a9adb4'), seat = flat('#23262d'), seat2 = flat('#ffcb1f'), roofMat = flat('#eceff3', { side: T.DoubleSide });
    for (const s of plan.stands) {
      const g = new T.Group(), depth = ROWS * DEEP;
      const local = (x, z) => new T.Vector3(x, 0, z).applyAxisAngle(new T.Vector3(0, 1, 0), s.turn).add(new T.Vector3(s.x * U, 0, s.y * U));
      let ground = -Infinity;
      for (const x of [-1, 0, 1]) for (const z of [0, 1]) { const p = local(x * WIDE / 2, z * depth); ground = Math.max(ground, height(p.x / U, p.z / U)); }
      g.position.set(s.x * U, ground, s.y * U); g.rotation.y = s.turn;
      const box = (w, h, d, x, y, z, mat, cast = true) => { const m = new T.Mesh(new T.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); m.castShadow = cast; m.receiveShadow = true; g.add(m); return m; };
      for (let r = 0; r < ROWS; r++) {
        const y = 0.9 + r * RISE;
        box(WIDE, y + 5, DEEP, 0, (y - 5) / 2, (r + 0.5) * DEEP, concrete); // reaches down so slopes leave no gap
        for (let k = 0; k < 4; k++) box(WIDE / 4 - 0.5, 0.08, 0.38, (k - 1.5) * WIDE / 4, y + 0.36, (r + 0.68) * DEEP, (r + k) % 3 ? seat : seat2, false);
      }
      const top = 0.9 + ROWS * RISE + 3;
      for (const x of [-1, -0.33, 0.33, 1]) box(0.16, top + 4, 0.16, x * (WIDE / 2 - 0.3), top / 2 - 2, depth + 0.1, steel);
      const roof = box(WIDE + 1, 0.12, depth + 1.6, 0, top + 0.2, depth / 2 + 0.2, roofMat); roof.rotation.x = -0.1;
      box(WIDE, 1.1, 0.12, 0, top - 0.55, depth + 0.1, seat);
      box(WIDE, 0.05, 0.05, 0, 1.9, 0.02, steel); for (let k = 0; k <= 8; k++) box(0.04, 1, 0.04, (k / 8 - 0.5) * WIDE, 1.4, 0.02, steel, false);
      root.add(g);
    }
    return root;
  }

  Object.assign(R, { planStands, buildStands });
})(globalThis.RushIT = globalThis.RushIT || {});
