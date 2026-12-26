// Builds the 3D surroundings of a track: sky, hills, road, barriers and scenery.
// Simulation units are 10 cm, so everything is multiplied by U to get metres.
(function (R) {
  const T = THREE;
  const U = R.UNIT = 0.1;
  const TAU = Math.PI * 2;

  const FINISH = '\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n';
  // On slow devices surfaces use simpler lighting, which costs a fraction as much per pixel.
  const matt = ({ roughness, metalness, ...rest }) => (R.lite ? new T.MeshLambertMaterial(rest) : new T.MeshStandardMaterial({ roughness, metalness: metalness || 0, ...rest }));

  function random(seed) { // seeded, so scenery is the same every visit
    return () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const ramp = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
  function noise(x, y) {
    const h = (i, j) => { const n = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return n - Math.floor(n); };
    const i = Math.floor(x), j = Math.floor(y), u = ramp(0, 1, x - i), v = ramp(0, 1, y - j);
    return (h(i, j) * (1 - u) + h(i + 1, j) * u) * (1 - v) + (h(i, j + 1) * (1 - u) + h(i + 1, j + 1) * u) * v;
  }

  function canvasTexture(w, h, draw, repeat) {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    draw(c.getContext('2d'), w, h);
    const t = new T.CanvasTexture(c);
    t.colorSpace = T.SRGBColorSpace; t.anisotropy = R.lite ? 2 : 8;
    if (repeat) t.wrapS = t.wrapT = T.RepeatWrapping;
    return t;
  }
  function speckle(ctx, w, h, colors, count, size, alpha, rnd) {
    ctx.globalAlpha = alpha;
    for (let i = 0; i < count; i++) {
      ctx.fillStyle = colors[Math.floor(rnd() * colors.length)];
      const s = size * (0.4 + rnd());
      ctx.fillRect(rnd() * w, rnd() * h, s, s);
    }
    ctx.globalAlpha = 1;
  }

  // ---------- Sky ----------
  function createSky(theme) {
    const el = theme.sunHeight, sunDir = new T.Vector3(Math.cos(theme.sunAngle) * Math.cos(el), Math.sin(el), Math.sin(theme.sunAngle) * Math.cos(el));
    const mat = new T.ShaderMaterial({
      side: T.BackSide, depthWrite: false, fog: false,
      uniforms: { top: { value: new T.Color(theme.skyTop) }, low: { value: new T.Color(theme.horizon) },
        sun: { value: new T.Color(theme.sun) }, dir: { value: sunDir }, night: { value: theme.lamps ? 1 : 0 }, rain: { value: theme.rain ? 1 : 0 } },
      vertexShader: 'varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: `
        varying vec3 d; uniform vec3 top, low, sun, dir; uniform float night, rain;
        float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
          return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
        float fbm(vec2 p){ float a = .5, s = 0.; for (int i = 0; i < 5; i++) { s += a*n(p); p = p*2.1 + 7.; a *= .5; } return s; }
        void main(){
          vec3 v = normalize(d); float y = max(v.y, 0.);
          vec3 c = mix(low, top, pow(smoothstep(0., .75, y), .6));
          float s = max(dot(v, dir), 0.);
          c += sun * (pow(s, 6.) * .25 + pow(s, 60.) * .5) * (1. - night * .6) * (1. - rain * .85);
          vec2 q = v.xz / (y + .18);
          float cl = smoothstep(.48 - rain * .3, .8, fbm(q * vec2(1.1, 2.4))) * smoothstep(.02, .2, y);
          c = mix(c, mix(low, sun, .5) * (1. + pow(s, 4.)) * mix(1., .35, night) * mix(1., .72, rain), cl * .75);
          vec3 g = v * 190., id = floor(g);
          c += night * step(.997, h(id.xy + id.z * 17.3)) * smoothstep(.4, .05, length(fract(g) - .5)) * 2.5 * smoothstep(.15, .5, y) * (1. - cl) * .9 * (1. - rain);
          c += sun * smoothstep(.9992, .9996, s) * mix(14., 3., night) * (1. - rain);
          gl_FragColor = vec4(c, 1.);${FINISH}
        }`,
    });
    const dome = new T.Mesh(new T.SphereGeometry(1900, 32, 24), mat);
    dome.frustumCulled = false; dome.renderOrder = -1;
    return { dome, sunDir };
  }

  // ---------- Ground shape ----------
  // One height function shared by the ground, road, props, car and camera.
  function heightField(track) {
    const { hills: A, mountains, sea } = track.def.theme, b = track.bounds, seed = track.def.width;
    const base = (x, y) => A * (0.62 * Math.sin(x / 330 + seed) * Math.cos(y / 390) + 0.38 * Math.sin((x + y) / 270 + seed * 2));
    const outside = (x, y) => Math.hypot(Math.max(b.x0 - x, 0, x - b.x1), Math.max(b.y0 - y, 0, y - b.y1));
    const far = (x, y) => {
      const out = outside(x, y);
      if (sea) return -ramp(500, 1700, out) * 16; // the island ends and the sea begins
      if (out < 900 || !mountains) return 0;
      const ridge = 1 - Math.abs(noise(x / 1500 + seed, y / 1500) * 2 - 1);
      return ramp(900, 5000, out) * mountains * (0.25 + ridge * ridge * 0.9 + noise(x / 500, y / 500) * 0.25);
    };
    return { near: base, full: (x, y) => base(x, y) + far(x, y) };
  }

  function normals(geo, height) { // from the height function, so joined meshes shade alike
    const p = geo.attributes.position, n = new Float32Array(p.count * 3), e = 8;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i) / U, y = p.getZ(i) / U;
      const v = new T.Vector3(height(x - e, y) - height(x + e, y), 2 * e * U, height(x, y - e) - height(x, y + e)).normalize();
      n.set([v.x, v.y, v.z], i * 3);
    }
    geo.setAttribute('normal', new T.BufferAttribute(n, 3));
  }

  function grid(x0, y0, x1, y1, cell, height) {
    const nx = Math.round((x1 - x0) / cell), ny = Math.round((y1 - y0) / cell);
    const pos = new Float32Array((nx + 1) * (ny + 1) * 3), uv = new Float32Array((nx + 1) * (ny + 1) * 2), index = [];
    for (let j = 0, k = 0; j <= ny; j++) for (let i = 0; i <= nx; i++, k++) {
      const x = x0 + i * cell, y = y0 + j * cell;
      pos.set([x * U, height(x, y), y * U], k * 3); uv.set([i / nx, 1 - j / ny], k * 2);
      if (i < nx && j < ny) index.push(k, k + nx + 1, k + 1, k + 1, k + nx + 1, k + nx + 2);
    }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(pos, 3));
    g.setAttribute('uv', new T.BufferAttribute(uv, 2));
    g.setIndex(index);
    return g;
  }

  // ---------- Strips that follow the road ----------
  // theme: the look from R.lookFor, i.e. the track's theme under a given sky.
  function createWorld(track, theme) {
    const pts = track.points, N = pts.length, rnd = random(track.def.width * 7919);
    const root = new T.Group(), height = heightField(track), h = height.near;
    const sides = pts.map((p, i) => { // unit vector to the driver's right at each sample
      const q = pts[(i + N - 1) % N], a = p.angle + R.wrapAngle(q.angle - p.angle) / 2;
      return { x: -Math.sin(a), y: Math.cos(a) };
    });
    const at = (i, off) => { i = ((i % N) + N) % N; return [pts[i].x + sides[i].x * off, pts[i].y + sides[i].y * off]; };

    // Is the centre line within r of a point? Samples are filed by area to keep this quick.
    const FILE = 300, files = new Map(), slot = (i, j) => i * 4096 + j;
    for (const p of pts) { const k = slot(Math.floor(p.x / FILE), Math.floor(p.y / FILE)); if (!files.has(k)) files.set(k, []); files.get(k).push(p); }
    function within(x, y, r) {
      for (let i = Math.floor((x - r) / FILE); i <= Math.floor((x + r) / FILE); i++) for (let j = Math.floor((y - r) / FILE); j <= Math.floor((y + r) / FILE); j++) {
        for (const p of files.get(slot(i, j)) || []) if ((p.x - x) ** 2 + (p.y - y) ** 2 < r * r) return true;
      }
      return false;
    }

    // Strip across offsets (units) for samples from..to, raised above the ground.
    function strip(from, to, offsets, raise, vScale) {
      const pos = [], uv = [], index = [], w = offsets.length;
      for (let i = from; i <= to; i++) {
        const s = i >= N ? pts[i - N].s + track.length : pts[i].s;
        offsets.forEach((off, c) => {
          const [x, y] = at(i, off);
          pos.push(x * U, h(x, y) + raise, y * U); uv.push(c / (w - 1), s * U / vScale);
          if (i < to && c < w - 1) { const k = (i - from) * w + c; index.push(k, k + w, k + 1, k + 1, k + w, k + w + 1); }
        });
      }
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
      g.setIndex(index.reverse());
      g.computeVertexNormals();
      return g;
    }
    const add = (geo, mat, cast = false) => {
      const m = new T.Mesh(geo, mat); m.receiveShadow = true; m.castShadow = cast; root.add(m); return m;
    };

    // Ground: a detailed patch around the circuit, painted with the run-off, and coarse land beyond.
    const CELL = R.lite ? 50 : 25, WIDE = 200, b = track.bounds;
    const x0 = Math.floor((b.x0 - 500) / WIDE) * WIDE, x1 = Math.ceil((b.x1 + 500) / WIDE) * WIDE;
    const y0 = Math.floor((b.y0 - 500) / WIDE) * WIDE, y1 = Math.ceil((b.y1 + 500) / WIDE) * WIDE;
    const tones = [theme.ground, theme.detail, theme.runoff];
    const grain = canvasTexture(512, 512, (c, w, hh) => {
      c.fillStyle = theme.ground; c.fillRect(0, 0, w, hh);
      speckle(c, w, hh, tones, 9000, 5, 0.28, rnd);
    }, true);
    const K = (R.lite ? 2048 : 4096) / Math.max(x1 - x0, y1 - y0);
    const painted = canvasTexture(Math.round((x1 - x0) * K), Math.round((y1 - y0) * K), (c, w, hh) => {
      c.fillStyle = c.createPattern(grain.image, 'repeat'); c.fillRect(0, 0, w, hh);
      for (let i = 0; i < 260; i++) { // large soft patches break up the repeat
        const x = rnd() * w, y = rnd() * hh, r = 60 + rnd() * 200, g = c.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, theme.detail + '38'); g.addColorStop(1, theme.detail + '00');
        c.fillStyle = g; c.fillRect(x - r, y - r, r * 2, r * 2);
      }
      c.setTransform(K, 0, 0, K, -x0 * K, -y0 * K);
      c.beginPath(); pts.forEach((p) => c.lineTo(p.x, p.y)); c.closePath();
      c.lineJoin = 'round'; c.strokeStyle = theme.runoff; c.lineWidth = track.limit * 2 + 16; c.stroke();
      c.globalAlpha = 0.35; c.strokeStyle = theme.detail; c.lineWidth = track.def.width + 34; c.stroke();
      c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = 1;
      speckle(c, w, hh, tones, R.lite ? 15000 : 60000, 2.4, 0.35, rnd);
    });
    const damp = theme.rain ? 0.62 : 1; // wet ground is darker and has a sheen
    const groundMat = (map) => matt({ map, color: new T.Color(damp, damp, damp), roughness: theme.rain ? 0.66 : 0.96 });
    const inner = grid(x0, y0, x1, y1, CELL, height.full);
    normals(inner, height.full);
    add(inner, groundMat(painted));

    const inside = (x, y) => x > x0 + 1 && x < x1 - 1 && y > y0 + 1 && y < y1 - 1;
    const REACH = 9000;
    const outer = grid(x0 - REACH, y0 - REACH, x1 + REACH, y1 + REACH, WIDE, (x, y) => height.full(x, y) - (inside(x, y) ? 5 : 0));
    normals(outer, height.full);
    const col = [], flat = new T.Color('#ffffff'), cliff = new T.Color(theme.cliff), snow = new T.Color(1.5, 1.5, 1.6);
    const op = outer.attributes.position, on = outer.attributes.normal, ouv = outer.attributes.uv;
    for (let i = 0; i < op.count; i++) {
      const steep = ramp(0.95, 0.78, on.getY(i)), c = flat.clone().lerp(cliff, steep);
      if (theme.mountains && theme.scenery !== 'rock' && theme.snowy !== false) c.lerp(snow, ramp(theme.mountains * 0.55, theme.mountains * 0.85, op.getY(i)) * (1 - steep * 0.6));
      col.push(c.r, c.g, c.b);
      ouv.setXY(i, op.getX(i) / U * K / 512, op.getZ(i) / U * K / 512);
    }
    outer.setAttribute('color', new T.Float32BufferAttribute(col, 3));
    if (theme.sea) {
      const water = new T.Mesh(new T.CircleGeometry(1800, 48).rotateX(-Math.PI / 2), new T.MeshStandardMaterial({ color: theme.lamps ? '#0a2233' : '#1580a0', roughness: 0.16, metalness: 0.1 }));
      water.position.set((x0 + x1) / 2 * U, -theme.hills - 1.2, (y0 + y1) / 2 * U); root.add(water);
    }
    const outerMat = groundMat(grain); outerMat.vertexColors = true;
    add(outer, outerMat);

    // Road
    const hw = track.halfWidth, across = Array.from({ length: 13 }, (_, i) => -hw + i * hw / 6);
    const roadMap = canvasTexture(512, 1024, (c, w, hh) => {
      c.fillStyle = theme.road; c.fillRect(0, 0, w, hh);
      for (const x of [0.33, 0.67]) { // darker worn lines where tyres run
        const g = c.createLinearGradient(w * (x - 0.12), 0, w * (x + 0.12), 0);
        g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.5, 'rgba(0,0,0,.28)'); g.addColorStop(1, 'rgba(0,0,0,0)');
        c.fillStyle = g; c.fillRect(0, 0, w, hh);
      }
      speckle(c, w, hh, ['#000', '#fff', '#889'], 26000, 2, 0.1, rnd);
      const m = w / (track.def.width * U);
      c.fillStyle = '#f2f2ee';
      c.fillRect(0.25 * m, 0, 0.25 * m, hh); c.fillRect(w - 0.5 * m, 0, 0.25 * m, hh);
      c.globalAlpha = 0.85;
      for (const y of [0, hh / 2]) c.fillRect(w / 2 - 0.09 * m, y, 0.18 * m, hh * 0.22);
    }, true);
    const surface = (map, extra) => {
      const mat = new T.MeshStandardMaterial({ map, roughness: 0.62, metalness: 0.05,
        polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, ...extra });
      if (theme.rain) mat.onBeforeCompile = (sh) => {
        // Wet: dark and glossy, with patches of standing water. How wet each spot is goes
        // into the alpha channel (1 = dry), where the reflection pass picks it up.
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
            float wetHash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
            float wetNoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
              return mix(mix(wetHash(i), wetHash(i+vec2(1,0)), f.x), mix(wetHash(i+vec2(0,1)), wetHash(i+vec2(1,1)), f.x), f.y); }`)
          .replace('#include <map_fragment>', `#include <map_fragment>
            float pool = smoothstep(.45, .7, wetNoise(vMapUv * vec2(5., 6.)) * .65 + wetNoise(vMapUv * vec2(13., 17.)) * .35);
            diffuseColor.rgb *= mix(.55, .4, pool);`)
          .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = mix(.3, .07, pool);')
          .replace('#include <dithering_fragment>', `#include <dithering_fragment>\n gl_FragColor.rgb *= ${theme.lamps ? '.35' : '.7'} / (gl_FragColor.rgb + ${theme.lamps ? '.35' : '.7'}); // no blinding glare from the sun or moon\n gl_FragColor.a = 1. - mix(.45, 1., pool);`);
      };
      return mat;
    };
    // Whole number of texture repeats per lap, so there is no seam at the line.
    const tile = track.length * U / Math.round(track.length * U / 24);
    add(strip(0, N, across, 0.06, tile), surface(roadMap));

    const lineMap = canvasTexture(256, 32, (c) => {
      for (let i = 0; i < 32; i++) for (let j = 0; j < 4; j++) { c.fillStyle = (i + j) % 2 ? '#fff' : '#111'; c.fillRect(i * 8, j * 8, 8, 8); }
    });
    const lineGeo = strip(0, 2, across, 0.075, 1);
    const luv = lineGeo.attributes.uv; for (let i = 0; i < luv.count; i++) luv.setY(i, Math.floor(i / across.length) / 2);
    add(lineGeo, surface(lineMap, { polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));

    // Corners: kerbs on both edges, arrow boards around the outside
    const kerbMat = surface(canvasTexture(8, 64, (c) => { c.fillStyle = '#f4f4f0'; c.fillRect(0, 0, 8, 64); c.fillStyle = '#d3202f'; c.fillRect(0, 0, 8, 32); }, true));
    const arrowMap = canvasTexture(256, 128, (c) => {
      c.fillStyle = '#c8102e'; c.fillRect(0, 0, 256, 128);
      c.strokeStyle = '#fff'; c.lineWidth = 26;
      for (const x of [40, 120, 200]) { c.beginPath(); c.moveTo(x - 20, 14); c.lineTo(x + 24, 64); c.lineTo(x - 20, 114); c.stroke(); }
    });
    const boards = [];
    for (let i = 0; i < N; i++) {
      if (pts[i].radius === Infinity || pts[(i + N - 1) % N].radius === pts[i].radius) continue;
      let end = i; while (pts[end % N].radius === pts[i].radius) end++;
      for (const s of [-1, 1]) add(strip(i, end, s < 0 ? [-hw - 11, -hw] : [hw, hw + 11], 0.085, 3), kerbMat);
      const turn = Math.sign(R.wrapAngle(pts[(end - 1) % N].angle - pts[i].angle));
      for (let k = i; k < end; k += 11) boards.push([k, turn]);
    }
    const free = (x, y, gap) => !within(x, y, track.limit + gap);
    const plan = R.planStands(track, at, sides, free);
    const roadside = R.planRoadside(track, { rnd: Math.random, height: height.full, blocked: plan.blocked, few: R.lite });
    const clear = (x, y, gap) => !plan.blocked(x, y, gap) && !roadside.blocked(x, y, gap) && free(x, y, gap); // nothing may grow through a stand or a house
    const boardMat = matt({ map: arrowMap, roughness: 0.5, side: T.DoubleSide, emissive: '#ffffff', emissiveMap: arrowMap, emissiveIntensity: theme.lamps ? 0.9 : 0.12 });
    for (const way of [-1, 1]) {
      const spots = boards.filter(([, turn]) => turn === way).map(([k]) => [k, ...at(k, -way * (track.limit + 9))]).filter(([, x, y]) => free(x, y, 5));
      const geo = new T.PlaneGeometry(2.6, 1.3), uv = geo.attributes.uv, o = new T.Object3D();
      if (way < 0) for (let i = 0; i < uv.count; i++) uv.setX(i, 1 - uv.getX(i)); // arrows point the other way
      const m = new T.InstancedMesh(geo, boardMat, spots.length);
      spots.forEach(([k, x, y], i) => {
        o.position.set(x * U, h(x, y) + 1.75, y * U);
        o.rotation.y = -(pts[k % N].angle + way * 0.45) - Math.PI / 2; // face approaching drivers
        o.updateMatrix(); m.setMatrixAt(i, o.matrix);
      });
      m.castShadow = true; root.add(m);
    }

    // Barriers where the drivable ground ends
    const profile = [[0, 0], [0, 0.95], [0.35, 0.95], [0.35, -0.4]];
    const wallMap = canvasTexture(256, 64, (c) => {
      c.fillStyle = '#e9ebee'; c.fillRect(0, 0, 256, 64);
      c.fillStyle = '#c8102e'; c.fillRect(0, 0, 128, 64);
      c.fillStyle = 'rgba(10,15,30,.35)'; c.fillRect(0, 48, 256, 16);
      speckle(c, 256, 64, ['#000', '#fff'], 700, 2, 0.12, rnd);
    }, true);
    const wallMat = matt({ map: wallMap, roughness: 0.55, side: T.DoubleSide });
    for (const s of [-1, 1]) {
      const keep = []; // skip samples that fold back inside a tight bend
      for (let i = 0; i < N; i++) {
        const [x, y] = at(i, s * track.limit);
        if (!within(x, y, track.limit - 2)) keep.push({ x, y, s: pts[i].s, side: sides[i] });
      }
      const pos = [], uv = [], index = [], w = profile.length;
      let run = 0;
      for (let i = 0; i <= keep.length; i++) {
        const p = keep[i % keep.length], q = keep[(i + keep.length - 1) % keep.length], n = pos.length / 3;
        const gap = i ? Math.hypot(p.x - q.x, p.y - q.y) : 0;
        run += gap;
        for (const [out, up] of profile) {
          const x = p.x + p.side.x * s * out / U, y = p.y + p.side.y * s * out / U;
          pos.push(x * U, h(p.x, p.y) + up, y * U); uv.push(run * U / 6, up / 0.95);
        }
        if (i && gap < 90) for (let c = 0; c < w - 1; c++) index.push(n + c - w, n + c, n + c - w + 1, n + c - w + 1, n + c, n + c + 1);
      }
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
      g.setIndex(index);
      const hard = g.toNonIndexed(); hard.computeVertexNormals(); g.dispose();
      add(hard, wallMat, true);
    }

    // ---------- Scenery ----------
    const dummy = new T.Object3D(), tint = new T.Color();
    const AREA = R.lite ? 6000 : 2400;
    function scatter(all, parts) { // parts: [geometry, material, varied colour?]
      const chunks = new Map(); // split by area so whatever is behind the camera is skipped
      for (const p of all) { const k = `${Math.floor(p.x / AREA)},${Math.floor(p.y / AREA)}`; if (!chunks.has(k)) chunks.set(k, []); chunks.get(k).push(p); }
      for (const spots of chunks.values()) for (const [geo, mat, vary] of parts) {
        const m = new T.InstancedMesh(geo, mat, spots.length);
        spots.forEach((p, i) => {
          dummy.position.set(p.x * U, height.full(p.x, p.y) - 0.1, p.y * U);
          dummy.rotation.set(0, p.spin, 0); dummy.scale.set(p.size * (p.fat || 1), p.size, p.size * (p.fat || 1)); dummy.updateMatrix();
          m.setMatrixAt(i, dummy.matrix);
          if (vary) m.setColorAt(i, tint.setScalar(0.72 + p.shade * 0.5));
        });
        m.castShadow = m.receiveShadow = true; root.add(m);
      }
    }
    const spread = Math.min(2.2, (b.x1 - b.x0 + 3000) * (b.y1 - b.y0 + 3000) / 3.2e7) * (R.lite ? 0.4 : 1); // bigger maps need more scenery
    const place = (n, pad, gap, size0, size1) => {
      const out = [], count = Math.round(n * spread);
      for (let tries = 0; out.length < count && tries < count * 6; tries++) {
        const x = b.x0 - pad + rnd() * (b.x1 - b.x0 + pad * 2), y = b.y0 - pad + rnd() * (b.y1 - b.y0 + pad * 2);
        if (clear(x, y, gap)) out.push({ x, y, spin: rnd() * TAU, size: size0 + rnd() * (size1 - size0), shade: rnd() });
      }
      return out;
    };
    const solid = (color, extra) => matt({ color, roughness: 0.9, flatShading: true, ...extra });
    const lump = (geo, amount) => { // roughen a shape without splitting its faces
      const p = geo.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 1 + (noise(x * 3 + 9, y * 3 + z * 5) - 0.5) * amount;
        p.setXYZ(i, x * k, y * k, z * k);
      }
      geo.computeVertexNormals(); return geo;
    };
    const cone = (r, tall, y, n = 8) => new T.ConeGeometry(r, tall, n).translate(0, y, 0);

    const join = (...list) => { // several shapes as one, so they draw in one go
      const flat = list.map((g) => (g.index ? g.toNonIndexed() : g)), out = new T.BufferGeometry();
      for (const name of ['position', 'normal']) out.setAttribute(name, new T.Float32BufferAttribute(flat.flatMap((g) => Array.from(g.attributes[name].array)), 3));
      return out;
    };
    const leaf = theme.leaf || ['#4f8a34', '#6ea844'], stone = theme.stone || ['#a5532a'];
    const boulders = (n, big = 3.2) => stone.forEach((c) => scatter(place(n / stone.length, 1500, 40, 0.8, big), [[lump(new T.IcosahedronGeometry(1, 1), 0.9).scale(1.2, 0.9, 1), solid(c), true]]));

    if (theme.scenery === 'palm') {
      const lean = new T.CylinderGeometry(0.13, 0.24, 5.4, 6, 4).translate(0, 2.7, 0), lp = lean.attributes.position;
      for (let i = 0; i < lp.count; i++) lp.setX(i, lp.getX(i) + (lp.getY(i) / 5.4) ** 2 * 1.1); // curved trunk
      const fronds = join(...Array.from({ length: 8 }, (_, i) => new T.ConeGeometry(0.42, 2.7, 4).scale(1, 1, 0.16).rotateX(Math.PI / 2).translate(0, 0, 1.35).rotateX(0.35 + (i % 2) * 0.3).rotateY(i / 8 * TAU).translate(1.1, 5.4, 0)));
      scatter(place(420, 700, 40, 1, 1.9), [[lean, solid('#8a6a48')], [fronds, solid('#4c9a3f', { side: T.DoubleSide }), true]]);
      scatter(place(260, 700, 32, 0.6, 1.5), [[lump(new T.IcosahedronGeometry(1, 1), 0.7).scale(1.2, 0.7, 1.2), solid('#5fa34c'), true]]);
    } else if (theme.scenery === 'city') {
      for (const [wall, lit, n] of [['#7d8795', '#ffd48a', 60], ['#a39a8d', '#bfe0ff', 60], ['#4d5a70', '#ff9be0', 40]]) {
        const panes = (night) => canvasTexture(128, 256, (c) => {
          c.fillStyle = night ? '#000' : wall; c.fillRect(0, 0, 128, 256);
          for (let y = 0; y < 20; y++) for (let x = 0; x < 8; x++) { const on = rnd() < 0.42; c.fillStyle = night ? (on ? lit : '#000') : '#2b3644'; c.fillRect(x * 16 + 3, y * 12.8 + 3, 10, 7); }
        });
        const spots = place(n * (R.lite ? 2 : 1) * (track.length > 45000 ? 2.4 : 1), 1200, 170, 14, 60);
        spots.forEach((p) => { p.fat = (11 + p.shade * 9) / p.size; p.spin = Math.floor(p.spin) * Math.PI / 2; });
        const tower = new T.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), uv = tower.attributes.uv;
        for (let i = 8; i < 12; i++) uv.setXY(i, 0.01, 0.995); // plain roof
        scatter(spots, [[tower, matt({ map: panes(false), roughness: 0.6, ...(theme.lamps && { emissive: '#ffffff', emissiveMap: panes(true), emissiveIntensity: 1.1 }) }), true]]);
      }
      scatter(place(200, 500, 26, 0.9, 1.5), [[new T.CylinderGeometry(0.1, 0.16, 2, 6).translate(0, 1, 0), solid('#4a3a30')], [lump(new T.IcosahedronGeometry(1.2, 1), 0.5).translate(0, 2.8, 0), solid('#567f3f'), true]]);
    } else if (theme.scenery === 'acacia') {
      const crown = (r, x, y) => lump(new T.IcosahedronGeometry(r, 2), 0.5).scale(1, 0.26, 1).translate(x, y, 0);
      scatter(place(300, 1500, 45, 1, 2), [[join(new T.CylinderGeometry(0.12, 0.22, 3.4, 6).translate(0, 1.7, 0), new T.CylinderGeometry(0.07, 0.12, 2, 5).rotateZ(-0.7).translate(0.7, 3, 0)), solid('#5e4a35')],
        [join(crown(2.6, 0, 3.9), crown(1.7, 1.5, 4.5)), solid('#7f8f3a'), true]]);
      scatter(place(500, 1300, 30, 0.7, 1.6), [[lump(new T.IcosahedronGeometry(0.8, 1), 0.8).scale(1.1, 0.7, 1.1), solid('#a78f3f'), true]]);
      boulders(80, 2.2);
    } else if (theme.scenery === 'lava') {
      boulders(420, 4);
      scatter(place(150, 1300, 60, 2, 6), [[new T.CylinderGeometry(1, 1, 0.06, 14).scale(1.3, 1, 0.8).translate(0, 0.11, 0), new T.MeshBasicMaterial({ color: theme.lamps ? new T.Color(3.2, 0.7, 0.1) : new T.Color(2, 0.45, 0.08) })]]);
      const spires = place(60, 3000, 220, 9, 26); spires.forEach((m) => { m.fat = 0.5 + m.shade * 0.5; });
      scatter(spires, [[lump(new T.ConeGeometry(0.6, 1.1, 9, 4), 0.6).translate(0, 0.45, 0), solid('#2a2523'), true]]);
      scatter(place(110, 1200, 34, 0.9, 1.7), [[join(new T.CylinderGeometry(0.06, 0.17, 3, 5).translate(0, 1.5, 0), new T.CylinderGeometry(0.03, 0.07, 1.4, 4).rotateZ(0.8).translate(-0.45, 2.2, 0), new T.CylinderGeometry(0.03, 0.07, 1.2, 4).rotateZ(-0.9).translate(0.45, 1.7, 0)), solid('#17130f')]]);
    } else if (theme.scenery === 'tree') {
      const trunk = new T.CylinderGeometry(0.16, 0.26, 2.4, 6).translate(0, 1.2, 0);
      scatter(place(520, 1500, 45, 1.0, 2.1), [[trunk, solid('#5b4030')],
        [lump(new T.IcosahedronGeometry(1.7, 2), 0.55).translate(0, 3.3, 0), solid(leaf[0]), true],
        [lump(new T.IcosahedronGeometry(1.15, 2), 0.55).translate(0.7, 4.5, 0.3), solid(leaf[1]), true]]);
      scatter(place(160, 1200, 35, 1.2, 2), [[new T.SphereGeometry(1, 8, 8).scale(0.75, 3.2, 0.75).translate(0, 3.2, 0), solid(theme.hedge || '#2f5f33'), true]]);
    } else if (theme.scenery === 'rock') {
      boulders(theme.sparse ? 60 : 300);
      const mesas = place(theme.sparse ? 14 : 46, 4200, 330, 14, 34); // tall buttes standing back from the road
      mesas.forEach((m) => { m.fat = 0.7 + m.shade * 0.7; });
      const layer = (r0, r1, tall, y) => lump(new T.CylinderGeometry(r0, r1, tall, 14, 3), 0.35).translate(0, y, 0);
      scatter(mesas, [[layer(0.62, 0.78, 0.75, 0.55), solid(stone[1] || '#b5562a'), true], [layer(0.56, 0.6, 0.3, 1.02), solid(stone[0] === '#a5532a' ? '#d47a43' : stone[0]), true],
        [layer(0.85, 1.25, 0.4, 0.1), solid(stone[2] || '#94431f'), true]]);
      const arm = (x, s) => new T.CapsuleGeometry(0.17, 0.9, 4, 8).translate(x, 2 + s, 0);
      if (!theme.stone) scatter(place(150, 900, 30, 0.9, 1.7), [[new T.CapsuleGeometry(0.27, 2.8, 4, 10).translate(0, 1.6, 0), solid('#56743b'), true],
        [arm(0.55, 0.1), solid('#56743b'), true], [arm(-0.5, 0.5), solid('#56743b'), true]]);
    } else {
      const snowy = theme.snowy !== false, spots = place(640, 1500, 40, 1, 2.3);
      scatter(spots, [[new T.CylinderGeometry(0.15, 0.22, 1.2, 6).translate(0, 0.6, 0), solid('#40322d')],
        ...[[1.6, 2.4, 2], [1.25, 2.1, 3.3], [0.85, 1.8, 4.5]].flatMap(([r, t, y]) => [
          [cone(r, t, y), solid(snowy ? '#24505a' : leaf[0]), true], ...(snowy ? [[cone(r * 0.72, t * 0.7, y + t * 0.18), solid('#eef5ff')]] : [])])]);
      scatter(place(120, 1200, 30, 0.6, 2), [[lump(new T.IcosahedronGeometry(1, 1), 0.8).scale(1.3, 0.8, 1), solid(snowy ? '#b9c9de' : '#77736a'), true]]);
    }
    // Tufts on the shoulder give a strong sense of speed
    const tufts = [];
    for (let i = 0; i < track.length / (R.lite ? 18 : 6); i++) {
      const s = rnd() < 0.5 ? -1 : 1, [x, y] = at(Math.floor(rnd() * N), s * (hw + 16 + rnd() * (track.limit - hw - 20)));
      if (!within(x, y, hw + 14)) tufts.push({ x, y, spin: rnd() * TAU, size: 0.5 + rnd() * 0.8, shade: rnd() });
    }
    scatter(tufts, [[cone(0.16, 0.42, 0.25, 4), solid(theme.tuft ? theme.tuft : theme.scenery === 'tree' ? '#5f9438' : theme.scenery === 'rock' ? '#9c5a30' : '#eaf2fc'), true]]);

    // Street lamps on the night track, and the start gantry everywhere
    if (theme.lamps) {
      const poles = [];
      for (let i = 0; i < N; i += 32) {
        const [x, y] = at(i, track.limit + 12);
        if (clear(x, y, 8)) poles.push({ x, y, spin: -Math.atan2(sides[i].y, sides[i].x), size: 1, shade: 0 });
      }
      scatter(poles, [[new T.CylinderGeometry(0.07, 0.11, 7, 8).translate(0, 3.5, 0), solid('#28303f')],
        [new T.BoxGeometry(2.6, 0.1, 0.1).translate(-1.2, 7, 0), solid('#28303f')],
        [new T.BoxGeometry(0.9, 0.08, 0.3).translate(-2.3, 6.92, 0), new T.MeshBasicMaterial({ color: new T.Color(6, 3.6, 1.6) })]]);
      // Painted pools of light: far cheaper than dozens of real lights
      const pool = canvasTexture(128, 128, (c) => {
        const g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
        g.addColorStop(0, 'rgba(255,190,110,.26)'); g.addColorStop(1, 'rgba(255,190,110,0)');
        c.fillStyle = g; c.fillRect(0, 0, 128, 128);
      });
      const glow = new T.MeshBasicMaterial({ map: pool, transparent: true, blending: T.AdditiveBlending, depthWrite: false,
        polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 });
      for (const p of poles) {
        const near = R.nearest(track, p.x, p.y), g = new T.PlaneGeometry(19, 19, 8, 8).rotateX(-Math.PI / 2), q = g.attributes.position;
        const cx = p.x + (near.x - p.x) * 0.5, cy = p.y + (near.y - p.y) * 0.5;
        for (let i = 0; i < q.count; i++) q.setXYZ(i, q.getX(i) + cx * U, h(q.getX(i) / U + cx, q.getZ(i) / U + cy) + 0.1, q.getZ(i) + cy * U);
        const m = new T.Mesh(g, glow); m.renderOrder = 1; root.add(m);
      }
    }
    const span = (track.limit * 2 + 30) * U, start = pts[0], gantry = new T.Group(), steel = solid('#1c2538', { metalness: 0.5, roughness: 0.4 });
    const bannerMap = canvasTexture(2048, 160, (c, w, hh) => {
      c.fillStyle = '#101216'; c.fillRect(0, 0, w, hh);
      c.strokeStyle = '#ffcb1f'; c.lineWidth = 8; c.strokeRect(12, 12, w - 24, hh - 24);
      c.fillStyle = '#fff'; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.font = '700 104px Bahnschrift, "Arial Narrow", sans-serif';
      c.fillText('RushIT', w / 2, hh / 2 + 6);
      c.fillStyle = '#ffcb1f'; c.font = '700 60px Bahnschrift, "Arial Narrow", sans-serif';
      c.fillText(track.def.name, w * 0.2, hh / 2 + 5); c.fillText(track.def.name, w * 0.8, hh / 2 + 5);
    });
    for (const s of [-1, 1]) {
      const leg = new T.Mesh(new T.BoxGeometry(0.6, 12, 0.6), steel); leg.position.set(0, 1, s * span / 2); leg.castShadow = true; gantry.add(leg);
    }
    const banner = new T.Mesh(new T.BoxGeometry(0.4, 1.7, span), [0, 1, 2, 3, 4, 5].map((i) => i < 2
      ? new T.MeshStandardMaterial({ map: bannerMap, roughness: 0.5, emissive: '#fff', emissiveMap: bannerMap, emissiveIntensity: 0.35 }) : steel));
    banner.position.y = 6.4; banner.castShadow = true; gantry.add(banner);
    gantry.position.set(start.x * U, h(start.x, start.y), start.y * U); gantry.rotation.y = -start.angle;
    root.add(gantry);

    root.add(R.buildStands(plan, h));
    mergeStill(root);
    root.add(R.buildRoadside(roadside, height.full, theme, Math.random, matt));
    const sky = createSky(theme);
    root.add(sky.dome);
    return { root, sky, stands: plan.stands, height: h, fullHeight: height.full, theme, track };
  }

  // Everything still that shares a material becomes one mesh: hundreds of small draws turn into a few.
  function mergeStill(root) {
    root.updateMatrixWorld(true);
    const piles = new Map();
    root.traverse((o) => {
      if (!o.isMesh || o.isInstancedMesh || Array.isArray(o.material) || !o.geometry.attributes.uv || o.geometry.attributes.color) return;
      const key = [o.material.uuid, o.castShadow, o.receiveShadow, o.renderOrder].join(); if (!piles.has(key)) piles.set(key, []); piles.get(key).push(o);
    });
    for (const list of piles.values()) {
      if (list.length < 2) continue;
      const count = list.reduce((n, o) => n + o.geometry.attributes.position.count, 0), size = { position: 3, normal: 3, uv: 2 }, out = {}, index = [];
      for (const k in size) out[k] = new Float32Array(count * size[k]);
      let at = 0;
      for (const o of list) {
        const g = o.geometry.applyMatrix4(o.matrixWorld), n = g.attributes.position.count;
        for (const k in size) out[k].set(g.attributes[k].array, at * size[k]);
        if (g.index) for (const i of g.index.array) index.push(at + i); else for (let i = 0; i < n; i++) index.push(at + i);
        at += n; g.dispose(); o.removeFromParent();
      }
      const g = new T.BufferGeometry(), first = list[0]; for (const k in size) g.setAttribute(k, new T.BufferAttribute(out[k], size[k])); g.setIndex(index);
      const m = new T.Mesh(g, first.material); m.castShadow = first.castShadow; m.receiveShadow = first.receiveShadow; m.renderOrder = first.renderOrder; root.add(m);
    }
    root.traverse((o) => { o.matrixAutoUpdate = false; });
  }

  function disposeTree(root) {
    root.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      for (const m of [].concat(o.material || [])) {
        for (const k of ['map', 'emissiveMap']) if (m[k]) m[k].dispose();
        m.dispose();
      }
      if (o.isInstancedMesh) o.dispose();
    });
  }

  Object.assign(R, { createWorld, createSky, disposeTree });
})(globalThis.RushIT = globalThis.RushIT || {});
