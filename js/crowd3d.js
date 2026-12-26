// Grandstands and small groups of spectators.
(function (R) {
  const T = THREE, U = 0.1;
  const SHIRTS = ['#e5383b', '#ffcb1f', '#1f6fd0', '#f4f4f0', '#2a9d6f', '#ff8a3d', '#7a4bc0', '#22262f'];
  const SKIN = ['#f1c9a5', '#d9a074', '#a86f48', '#6f4630'];
  const ROWS = 6, DEEP = 0.95, RISE = 0.5, WIDE = 26;

  // Finds clear ground beside the track. free(x, y, gap) says whether a point is off it.
  function planCrowd(track, at, sides, free) {
    const pts = track.points, stands = [], groups = [];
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
    for (let k = 2; k < track.corners.length && groups.length < 6; k += Math.max(2, Math.floor(track.corners.length / 6))) {
      const c = track.corners[k], [x, y] = at(index((c.from + c.to) / 2), -Math.sign(c.turn) * (track.limit + 32));
      if (free(x, y, 18)) groups.push({ x, y, face: at(index((c.from + c.to) / 2), 0) });
    }
    const blocked = (x, y, gap) => stands.some((o) => Math.hypot(o.x - x, o.y - y) < 190 + gap) || groups.some((o) => Math.hypot(o.x - x, o.y - y) < 40 + gap);
    return { stands, groups, blocked };
  }

  function buildCrowd(plan, height, rnd) {
    const root = new T.Group(), uniforms = { time: { value: 0 }, cheer: { value: 0.3 } };
    const flat = (color, extra) => new T.MeshStandardMaterial({ color, roughness: 0.8, ...extra });
    const steel = flat('#39414f', { metalness: 0.5, roughness: 0.5 }), concrete = flat('#a9adb4'), seat = flat('#0a4d9e'), seat2 = flat('#ffcb1f'), roofMat = flat('#eceff3', { side: T.DoubleSide });
    // People hop on the spot, each on their own beat.
    const lively = (mat) => {
      mat.onBeforeCompile = (sh) => {
        Object.assign(sh.uniforms, { time: uniforms.time, cheer: uniforms.cheer });
        sh.vertexShader = 'uniform float time, cheer;\n' + sh.vertexShader.replace('#include <begin_vertex>',
          '#include <begin_vertex>\nfloat beat = float(gl_InstanceID) * 2.399; transformed.y += max(0., sin(time * (6. + fract(beat) * 3.) + beat)) * .2 * cheer * step(.3, fract(beat * 1.7));');
      };
      return mat;
    };
    const cloth = lively(flat('#ffffff')), skin = lively(flat('#ffffff'));
    const torso = new T.CapsuleGeometry(0.19, 0.42, 3, 8).scale(1, 1, 0.7).translate(0, 0.95, 0), legs = new T.BoxGeometry(0.3, 0.7, 0.2).translate(0, 0.35, 0);
    const head = new T.SphereGeometry(0.125, 10, 8).translate(0, 1.46, 0);
    const arms = new T.BoxGeometry(0.07, 0.62, 0.07);
    const armPair = [-1, 1].map((s) => arms.clone().rotateZ(-s * 0.35).translate(s * 0.29, 1.5, 0));
    const jeans = lively(flat('#27324a'));

    function people(list) { // list: { p: Vector3, turn }
      const o = new T.Object3D(), c = new T.Color(), tones = list.map(() => [SHIRTS[Math.floor(rnd() * SHIRTS.length)], SKIN[Math.floor(rnd() * SKIN.length)], rnd()]);
      const layer = (geo, mat, color, only) => {
        const m = new T.InstancedMesh(geo, mat, list.length);
        list.forEach(({ p, turn }, i) => {
          o.position.copy(p); o.rotation.y = turn + (tones[i][2] - 0.5) * 0.6;
          o.scale.setScalar(only && tones[i][2] < 0.55 ? 0 : 0.92 + tones[i][2] * 0.16); o.updateMatrix(); m.setMatrixAt(i, o.matrix);
          if (color !== null) m.setColorAt(i, c.set(tones[i][color]));
        });
        root.add(m);
      };
      layer(torso, cloth, 0); layer(legs, jeans, null); layer(head, skin, 1);
      for (const a of armPair) layer(a, skin, 1, true); // some have their arms up
    }

    for (const s of plan.stands) {
      const g = new T.Group(), depth = ROWS * DEEP;
      const local = (x, z) => new T.Vector3(x, 0, z).applyAxisAngle(new T.Vector3(0, 1, 0), s.turn).add(new T.Vector3(s.x * U, 0, s.y * U));
      let ground = -Infinity;
      for (const x of [-1, 0, 1]) for (const z of [0, 1]) { const p = local(x * WIDE / 2, z * depth); ground = Math.max(ground, height(p.x / U, p.z / U)); }
      g.position.set(s.x * U, ground, s.y * U); g.rotation.y = s.turn;
      const box = (w, h, d, x, y, z, mat, cast = true) => { const m = new T.Mesh(new T.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); m.castShadow = cast; m.receiveShadow = true; g.add(m); return m; };
      const fans = [];
      for (let r = 0; r < ROWS; r++) {
        const y = 0.9 + r * RISE;
        box(WIDE, y + 5, DEEP, 0, (y - 5) / 2, (r + 0.5) * DEEP, concrete); // reaches down so slopes leave no gap
        for (let k = 0; k < 4; k++) box(WIDE / 4 - 0.5, 0.08, 0.38, (k - 1.5) * WIDE / 4, y + 0.36, (r + 0.68) * DEEP, (r + k) % 3 ? seat : seat2, false);
        for (let k = 0; k < WIDE / 0.62 - 1; k++) if (rnd() < 0.24) {
          const p = local(-WIDE / 2 + 0.6 + k * 0.62, (r + 0.4) * DEEP); p.y = ground + y; fans.push({ p, turn: s.turn });
        }
      }
      const top = 0.9 + ROWS * RISE + 3;
      for (const x of [-1, -0.33, 0.33, 1]) box(0.16, top + 4, 0.16, x * (WIDE / 2 - 0.3), top / 2 - 2, depth + 0.1, steel);
      const roof = box(WIDE + 1, 0.12, depth + 1.6, 0, top + 0.2, depth / 2 + 0.2, roofMat); roof.rotation.x = -0.1;
      box(WIDE, 1.1, 0.12, 0, top - 0.55, depth + 0.1, seat);
      box(WIDE, 0.05, 0.05, 0, 1.9, 0.02, steel); for (let k = 0; k <= 8; k++) box(0.04, 1, 0.04, (k / 8 - 0.5) * WIDE, 1.4, 0.02, steel, false);
      root.add(g); people(fans);
    }
    const flags = new T.PlaneGeometry(0.9, 0.55).translate(0.45, 0, 0);
    for (const s of plan.groups) {
      const turn = Math.atan2(s.x - s.face[0], s.y - s.face[1]), list = [];
      for (let k = 0; k < 6; k++) {
        const x = s.x * U + Math.cos(turn) * (k - 2.5) * 0.8 + (rnd() - 0.5) * 0.4, z = s.y * U - Math.sin(turn) * (k - 2.5) * 0.8 + (rnd() - 0.5) * 0.4;
        list.push({ p: new T.Vector3(x, height(x / U, z / U), z), turn });
      }
      people(list);
      const p = list[1].p, pole = new T.Mesh(new T.CylinderGeometry(0.02, 0.02, 2.8, 6), steel); pole.position.set(p.x, p.y + 1.6, p.z);
      const flag = new T.Mesh(flags, flat(SHIRTS[Math.floor(rnd() * 5)], { side: T.DoubleSide })); flag.position.set(p.x, p.y + 2.7, p.z); flag.rotation.y = turn + 0.4;
      root.add(pole, flag);
    }
    return { root, uniforms };
  }

  Object.assign(R, { planCrowd, buildCrowd });
})(globalThis.RushIT = globalThis.RushIT || {});
