// Wind-tunnel view: draws the simulated air around the car in the garage.
// The simulation and the tracing of smoke run in the background (aero.js); this file only shows the result.
(function (R) {
  const T = THREE;
  // Blue = suction, green = undisturbed, red = air piling up. Shared by the bodywork and the streamlines.
  const RAMP = `vec3 ramp(float cp){ float t = clamp(cp * .5 + .5, 0., 1.);
    vec3 a = vec3(.02, .06, 1.), b = vec3(0., .48, .9), c = vec3(.02, .48, .16), d = vec3(1., .57, .01), e = vec3(1., .03, .01);
    return t < .28 ? mix(a, b, t / .28) : t < .5 ? mix(b, c, (t - .28) / .22) : t < .72 ? mix(c, d, (t - .5) / .22) : mix(d, e, (t - .72) / .28); }`;
  const FINISH = '\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n';

  function createAero(garage) {
    const LINES = R.lite ? 76 : 152, POINTS = R.lite ? 70 : 120, SMOKE = R.lite ? 260 : 900, TRAIL = 16;
    const root = new T.Group(); root.visible = false; garage.scene.add(root);
    const look = { time: { value: 0 }, show: { value: 0 }, h: { value: 700 } };

    // Streamlines: camera-facing ribbons with pulses that travel at the speed of the air
    const index = [];
    for (let l = 0; l < LINES; l++) for (let p = 0; p < POINTS - 1; p++) { const k = (l * POINTS + p) * 2; index.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
    const ribbon = new T.BufferGeometry(); ribbon.setIndex(index);
    const attr = (geo, name, count, n) => { const a = new T.BufferAttribute(new Float32Array(count * n), n); a.setUsage(T.DynamicDrawUsage); geo.setAttribute(name, a); return a; };
    const N = LINES * POINTS * 2, aPos = attr(ribbon, 'position', N, 3), aDir = attr(ribbon, 'dir', N, 3), aInfo = attr(ribbon, 'info', N, 4); // info: side, travel time, pressure, strength
    const lines = new T.Mesh(ribbon, new T.ShaderMaterial({ uniforms: look, transparent: true, depthWrite: false, side: T.DoubleSide, blending: T.AdditiveBlending,
      vertexShader: `attribute vec3 dir; attribute vec4 info; varying vec4 i; varying float n;
        void main(){ i = info; vec4 p = modelViewMatrix * vec4(position, 1.); vec3 d = normalize((modelViewMatrix * vec4(dir, 0.)).xyz + 1e-5);
          p.xyz += normalize(cross(d, -p.xyz)) * info.x * (.003 + .0009 * -p.z) * ${R.lite ? '1.5' : '1.'}; n = smoothstep(1.2, 4., -p.z); gl_Position = projectionMatrix * p; }`,
      fragmentShader: `${RAMP} varying vec4 i; varying float n; uniform float time, show;
        void main(){ float line = floor(i.w), f = fract(i.y * .42 - time * .62 + fract(line * .618));
          float pulse = smoothstep(.45, 1., f) * smoothstep(1., .97, f), edge = 1. - abs(i.x);
          float ends = smoothstep(0., .35, i.y) * smoothstep(0., .06, fract(i.w));
          gl_FragColor = vec4(ramp(i.z * 1.5) * (.7 + pulse * 1.1), (.1 + pulse * .75) * edge * ends * show * n);${FINISH}}` }));
    lines.frustumCulled = false; lines.renderOrder = 6; root.add(lines);

    // Turbulence: specks that drift through air which has lost energy to the car
    const specks = Array.from({ length: SMOKE }, () => ({ age: Math.random() * 1.2, span: 0.9 + Math.random() * 0.5 }));
    const wake = new T.BufferGeometry(), sp = attr(wake, 'position', SMOKE, 3), sa = attr(wake, 'fade', SMOKE, 1);
    const cloud = new T.Points(wake, new T.ShaderMaterial({ uniforms: look, transparent: true, depthWrite: false, blending: T.AdditiveBlending,
      vertexShader: `attribute float fade; varying float a; uniform float h; void main(){ a = fade; vec4 p = modelViewMatrix * vec4(position, 1.); gl_Position = projectionMatrix * p; gl_PointSize = ${R.lite ? '.13' : '.085'} * h / -p.z; }`,
      fragmentShader: `varying float a; uniform float show; void main(){ float r = length(gl_PointCoord - .5) * 2.; gl_FragColor = vec4(vec3(.78, .32, 1.) * 1.2, a * show * .5 * pow(max(1. - r, 0.), 1.5));${FINISH}}` }));
    cloud.frustumCulled = false; cloud.renderOrder = 7; root.add(cloud);

    // Bodywork coloured by pressure
    const skin = new T.ShaderMaterial({ side: T.DoubleSide,
      vertexShader: 'attribute float cp; varying float c; varying vec3 n; varying vec3 v; void main(){ c = cp; n = normalMatrix * normal; vec4 p = modelViewMatrix * vec4(position, 1.); v = -p.xyz; gl_Position = projectionMatrix * p; }',
      fragmentShader: `${RAMP} varying float c; varying vec3 n; varying vec3 v; void main(){ vec3 m = normalize(n), e = normalize(v); if (dot(m, e) < 0.) m = -m;
        float light = .3 + .55 * max(dot(m, normalize(vec3(.3, .9, .4))), 0.) + .25 * pow(1. - max(dot(m, e), 0.), 3.); gl_FragColor = vec4(ramp(c * 1.25) * light, 1.);${FINISH}}` });

    let on = false, air = null, stop = null, worn = [], level = 0;

    function wear() { // swap paint for pressure colours, on the car and its reflection
      if (worn.length) return;
      worn = garage.pairs.map(([o, m]) => [o, m, o.material]);
      for (const [o, m] of worn) o.material = m.material = skin;
    }
    function strip() { for (const [o, m, mat] of worn) o.material = m.material = mat; worn = []; }

    function end() { if (stop) stop(); stop = null; strip(); air = null; }
    function begin(car, onStats) { // onStats gets the share of the work done, 0 to 1
      end();
      const model = R.airModel(car);
      stop = R.runAirflow({ tris: model.tris, verts: model.verts, normals: model.normals, wings: car.wings, fine: !R.lite,
        draw: { lines: LINES, points: POINTS, count: SMOKE, length: TRAIL } }, (picture) => {
        air = picture;
        aPos.array.set(air.pos); aDir.array.set(air.dir); aInfo.array.set(air.info); aPos.needsUpdate = aDir.needsUpdate = aInfo.needsUpdate = true;
        let at = 0;
        for (const mesh of model.meshes) {
          const g = mesh.geometry, n = g.attributes.position.count, cp = air.cp.subarray(at, at += n);
          if (g.attributes.cp) { g.attributes.cp.array.set(cp); g.attributes.cp.needsUpdate = true; } else g.setAttribute('cp', new T.BufferAttribute(new Float32Array(cp), 1));
        }
        wear(); onStats(air.progress);
      });
    }

    function moveSpecks(dt) {
      const { path, loss } = air;
      specks.forEach((s, i) => {
        s.age += dt; if (s.age > s.span) s.age = 0;
        const u = s.age / s.span, f = u * (TRAIL - 1.001), k = Math.floor(f), g = f - k, a = (i * TRAIL + k) * 3, t = look.time.value * 5 + i;
        const shake = loss[i] * 0.05 * u; // eddies smaller than the grid are only suggested
        sp.setXYZ(i, path[a] * (1 - g) + path[a + 3] * g + Math.sin(t) * shake, path[a + 1] * (1 - g) + path[a + 4] * g + Math.sin(t * 1.3) * shake, path[a + 2] * (1 - g) + path[a + 5] * g + Math.cos(t * 1.1) * shake);
        sa.setX(i, Math.sin(Math.PI * u) * loss[i]);
      });
      sp.needsUpdate = sa.needsUpdate = true;
    }

    return {
      set(active, car, onStats) { on = active; if (on) begin(car, onStats); else end(); },
      get on() { return on; },
      update(dt, pixels) {
        level += ((on && air ? 1 : 0) - level) * (1 - Math.exp(-4 * dt));
        root.visible = on && !!air; look.time.value += dt; look.show.value = level; look.h.value = pixels;
        if (on && air) moveSpecks(dt);
      },
    };
  }

  R.createAero = createAero;
})(globalThis.RushIT = globalThis.RushIT || {});
