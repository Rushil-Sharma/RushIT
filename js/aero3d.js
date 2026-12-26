// Wind-tunnel view: draws the simulated air around the car in the garage.
(function (R) {
  const T = THREE;
  const LINES = 152, POINTS = 120, SMOKE = 900;
  // Blue = suction, green = undisturbed, red = air piling up. Shared by the bodywork and the streamlines.
  const RAMP = `vec3 ramp(float cp){ float t = clamp(cp * .5 + .5, 0., 1.);
    vec3 a = vec3(.02, .06, 1.), b = vec3(0., .48, .9), c = vec3(.02, .48, .16), d = vec3(1., .57, .01), e = vec3(1., .03, .01);
    return t < .28 ? mix(a, b, t / .28) : t < .5 ? mix(b, c, (t - .28) / .22) : t < .72 ? mix(c, d, (t - .5) / .22) : mix(d, e, (t - .72) / .28); }`;

  function createAero(garage) {
    const root = new T.Group(); root.visible = false; garage.scene.add(root);
    const look = { time: { value: 0 }, show: { value: 0 }, h: { value: 700 } };

    // Streamlines: camera-facing ribbons with pulses that travel at the speed of the air
    const pos = new Float32Array(LINES * POINTS * 6), dir = new Float32Array(LINES * POINTS * 6), info = new Float32Array(LINES * POINTS * 8), index = [];
    for (let l = 0; l < LINES; l++) for (let p = 0; p < POINTS - 1; p++) { const k = (l * POINTS + p) * 2; index.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
    const ribbon = new T.BufferGeometry();
    const attr = (name, array, n) => { const a = new T.BufferAttribute(array, n); a.setUsage(T.DynamicDrawUsage); ribbon.setAttribute(name, a); return a; };
    const aPos = attr('position', pos, 3), aDir = attr('dir', dir, 3), aInfo = attr('info', info, 4); // info: side, travel time, pressure, strength
    ribbon.setIndex(index);
    const lines = new T.Mesh(ribbon, new T.ShaderMaterial({ uniforms: look, transparent: true, depthWrite: false, side: T.DoubleSide, blending: T.AdditiveBlending,
      vertexShader: `attribute vec3 dir; attribute vec4 info; varying vec4 i; varying float n;
        void main(){ i = info; vec4 p = modelViewMatrix * vec4(position, 1.); vec3 d = normalize((modelViewMatrix * vec4(dir, 0.)).xyz + 1e-5);
          p.xyz += normalize(cross(d, -p.xyz)) * info.x * (.003 + .0009 * -p.z); n = smoothstep(2.5, 6., -p.z); gl_Position = projectionMatrix * p; }`,
      fragmentShader: `${RAMP} varying vec4 i; varying float n; uniform float time, show;
        void main(){ float line = floor(i.w), f = fract(i.y * .42 - time * .62 + fract(line * .618));
          float pulse = smoothstep(.45, 1., f) * smoothstep(1., .97, f), edge = 1. - abs(i.x);
          float ends = smoothstep(0., .35, i.y) * smoothstep(0., .06, fract(i.w));
          gl_FragColor = vec4(ramp(i.z * 1.5) * (.7 + pulse * 1.1), (.1 + pulse * .75) * edge * ends * show * n); }` }));
    lines.frustumCulled = false; lines.renderOrder = 6; root.add(lines);

    // Turbulence: specks that tumble wherever the air has lost its speed
    const specks = Array.from({ length: SMOKE }, () => ({ life: 0, x: 0, y: 0, z: 0, span: 1 }));
    const sp = new T.BufferAttribute(new Float32Array(SMOKE * 3), 3), sa = new T.BufferAttribute(new Float32Array(SMOKE), 1), wake = new T.BufferGeometry();
    wake.setAttribute('position', sp); wake.setAttribute('fade', sa);
    const cloud = new T.Points(wake, new T.ShaderMaterial({ uniforms: look, transparent: true, depthWrite: false, blending: T.AdditiveBlending,
      vertexShader: 'attribute float fade; varying float a; uniform float h; void main(){ a = fade; vec4 p = modelViewMatrix * vec4(position, 1.); gl_Position = projectionMatrix * p; gl_PointSize = .085 * h / -p.z; }',
      fragmentShader: 'varying float a; uniform float show; void main(){ float r = length(gl_PointCoord - .5) * 2.; gl_FragColor = vec4(vec3(.78, .32, 1.) * 1.2, a * show * .5 * pow(max(1. - r, 0.), 1.5)); }' }));
    cloud.frustumCulled = false; cloud.renderOrder = 7; root.add(cloud);

    // Bodywork coloured by pressure
    const skin = new T.ShaderMaterial({ side: T.DoubleSide,
      vertexShader: 'attribute float cp; varying float c; varying vec3 n; varying vec3 v; void main(){ c = cp; n = normalMatrix * normal; vec4 p = modelViewMatrix * vec4(position, 1.); v = -p.xyz; gl_Position = projectionMatrix * p; }',
      fragmentShader: `${RAMP} varying float c; varying vec3 n; varying vec3 v; void main(){ vec3 m = normalize(n), e = normalize(v); if (dot(m, e) < 0.) m = -m;
        float light = .3 + .55 * max(dot(m, normalize(vec3(.3, .9, .4))), 0.) + .25 * pow(1. - max(dot(m, e), 0.), 3.); gl_FragColor = vec4(ramp(c * 1.25) * light, 1.); }` });

    let on = false, flow = null, stop = null, grid = null, worn = [], L = 5, level = 0;
    const p = new T.Vector3(), a = new T.Vector3(), b = new T.Vector3();

    function triangles(car) { // every solid part in car coordinates, straightened wheels included
      const list = []; let n = 0; car.root.updateMatrixWorld(true);
      for (const [mesh] of garage.pairs) {
        const from = mesh.geometry.attributes.position, m = mesh.matrixWorld, out = new Float32Array(from.count * 3);
        for (let i = 0; i < from.count; i++) { p.fromBufferAttribute(from, i).applyMatrix4(m); out[i * 3] = p.x; out[i * 3 + 1] = p.y; out[i * 3 + 2] = p.z; }
        list.push(out); n += out.length;
      }
      const all = new Float32Array(n); let at = 0; for (const o of list) { all.set(o, at); at += o.length; } return all;
    }

    function traceLines() {
      const across = 19, up = LINES / across, STEP = 0.1;
      for (let l = 0; l < LINES; l++) {
        const row = Math.floor(l / across), col = l % across;
        p.set(L / 2 + 2.5, [0.1, 0.27, 0.45, 0.63, 0.82, 1.02, 1.25, 1.6][row % up | 0], (col - (across - 1) / 2) * 0.155 + (row % 2) * 0.05);
        let t = 0, dead = false, reach = 0;
        for (let i = 0; i < POINTS; i++) {
          const k = l * POINTS + i;
          flow.velocity(p.x, p.y, p.z, a);
          const speed = Math.hypot(a.x, a.y, a.z);
          if (!dead) reach = i;
          const cp = flow.pressure(p.x, p.y, p.z) || 0;
          for (const s of [0, 1]) {
            pos.set([p.x, p.y, p.z], (k * 2 + s) * 3); dir.set([a.x || -1, a.y, a.z], (k * 2 + s) * 3);
            info.set([s ? 1 : -1, t, cp, l + 0.9], (k * 2 + s) * 4);
          }
          if (dead || speed < 0.04 || p.x < -L / 2 - 5.2) { dead = true; continue; }
          const d = STEP * Math.min(1.1, 0.35 + speed); // half step, look again, then full step
          b.copy(a).multiplyScalar(d / 2 / speed).add(p); flow.velocity(b.x, b.y, b.z, a);
          const s2 = Math.hypot(a.x, a.y, a.z) || 1; b.copy(p).addScaledVector(a, d / s2); b.y = Math.max(b.y, 0.04);
          if (flow.blocked(b.x, b.y, b.z)) { // slip along the bodywork instead of entering it
            let free = false;
            for (const [dy, dz] of [[0.09, 0], [0, 0.09 * (p.z < 0 ? -1 : 1)], [0.16, 0], [-0.09, 0]]) if (!flow.blocked(b.x, b.y + dy, b.z + dz)) { b.y = Math.max(0.04, b.y + dy); b.z += dz; free = true; break; }
            if (!free) { dead = true; continue; }
          }
          t += d / Math.max(speed, 0.12); p.copy(b);
        }
        for (let i = Math.max(0, reach - 7); i < POINTS; i++) for (const s of [0, 1]) info[((l * POINTS + i) * 2 + s) * 4 + 3] = l + Math.max(0, Math.min(0.9, (reach - i) / 7 * 0.06)); // fade the tail
      }
      aPos.needsUpdate = aDir.needsUpdate = aInfo.needsUpdate = true;
    }

    function colourBody() {
      const n = new T.Vector3();
      for (const [mesh] of garage.pairs) {
        const g = mesh.geometry, from = g.attributes.position, normal = g.attributes.normal, m = mesh.matrixWorld;
        const cp = g.attributes.cp ? g.attributes.cp.array : new Float32Array(from.count);
        for (let i = 0; i < from.count; i++) {
          p.fromBufferAttribute(from, i).applyMatrix4(m); n.fromBufferAttribute(normal, i).transformDirection(m);
          let v = null; for (const out of [0.1, 0.2, 0.32]) { v = flow.pressure(p.x + n.x * out, p.y + n.y * out, p.z + n.z * out); if (v !== null) break; }
          cp[i] = v === null ? 0 : v;
        }
        if (g.attributes.cp) g.attributes.cp.needsUpdate = true; else g.setAttribute('cp', new T.BufferAttribute(cp, 1));
      }
    }
    function wear() { // swap paint for pressure colours, on the car and its reflection
      if (worn.length) return;
      worn = garage.pairs.map(([o, m]) => [o, m, o.material]);
      for (const [o, m] of worn) o.material = m.material = skin;
    }
    function strip() { for (const [o, m, mat] of worn) o.material = m.material = mat; worn = []; }

    function end() { if (stop) stop(); stop = null; strip(); flow = null; }
    // onStats gets { progress 0..1, drag, downforce, wake } as the air settles.
    function begin(car, onStats) {
      end(); L = car.length;
      const h = 0.14; grid = { nx: 106, ny: 26, nz: 22, h, front: L / 2 + 3.6 };
      const STEPS = 130;
      specks.forEach((s) => { s.life = 0; });
      stop = R.runAirflow(triangles(car), grid, STEPS, (air) => {
        flow = air; traceLines(); colourBody(); wear();
        onStats({ progress: air.steps / STEPS, ...air.forces() });
      });
    }

    function moveSpecks(dt) {
      specks.forEach((s, i) => {
        if (s.life <= 0) {
          s.x = -L / 2 + 1.8 - Math.random() * 4.6; s.y = 0.05 + Math.random() * 1.7; s.z = (Math.random() - 0.5) * 2.8;
          if (Math.random() < dt * 14 && !flow.blocked(s.x, s.y, s.z)) { flow.velocity(s.x, s.y, s.z, a); if (Math.hypot(a.x, a.y, a.z) < 0.62) s.life = s.span = 0.8 + Math.random() * 1.4; }
        } else {
          s.life -= dt; flow.velocity(s.x, s.y, s.z, a);
          const lost = Math.max(0, 1 - Math.hypot(a.x, a.y, a.z)), shake = lost * 2.6 * dt, t = look.time.value * 5 + i; // the finer tumbling is only suggested
          const x = s.x + a.x * dt * 2.6 + Math.sin(t + s.y * 9) * shake, y = s.y + a.y * dt * 2.6 + Math.sin(t * 1.3 + s.x * 8) * shake, z = s.z + a.z * dt * 2.6 + Math.cos(t * 1.1 + s.x * 7) * shake;
          if (!flow.blocked(x, y, z) && y > 0.02) { s.x = x; s.y = y; s.z = z; }
          sp.setXYZ(i, s.x, s.y, s.z);
          sa.setX(i, Math.sin(Math.PI * Math.max(s.life, 0) / s.span) * Math.min(1, lost * 1.6)); return;
        }
        sa.setX(i, 0);
      });
      sp.needsUpdate = sa.needsUpdate = true;
    }

    return {
      set(active, car, onStats) { on = active; if (on) begin(car, onStats); else end(); },
      get on() { return on; },
      update(dt, pixels) {
        level += ((on && flow ? 1 : 0) - level) * (1 - Math.exp(-4 * dt));
        root.visible = on && !!flow; look.time.value += dt; look.show.value = level; look.h.value = pixels;
        if (on && flow) moveSpecks(dt);
      },
    };
  }

  // Range of simulated forces across the cars, used to scale the comparison bars.
  R.AIR_SCALE = { drag: [0.9, 3.3], wake: [45, 110] };
  R.createAero = createAero;
})(globalThis.RushIT = globalThis.RushIT || {});
