// Draws the game in 3D: renderer, cameras, effects. Reads the simulation, never changes it.
(function (R) {
  const T = THREE;
  const U = R.UNIT;

  // dist/up: camera position behind and above. look/aim: point ahead it looks at, and its height.
  const CAMERAS = R.CAMERAS = [
    { id: 'chase', name: 'Chase', dist: 5.9, up: 1.95, look: 5, aim: 1.0, fov: 62 },
    { id: 'far', name: 'Far chase', dist: 9.5, up: 3.8, look: 7, aim: 0.8, fov: 60 },
    { id: 'bonnet', name: 'Bonnet', fixed: true, fov: 72 },
    { id: 'bumper', name: 'Bumper', fixed: true, fov: 80 },
    { id: 'heli', name: 'Helicopter', dist: 17, up: 21, look: 10, aim: 0, fov: 55 },
  ];

  const SpeedShader = { // radial blur away from the centre, plus a vignette
    uniforms: { tDiffuse: { value: null }, amount: { value: 0 }, vignette: { value: 0.32 } },
    vertexShader: 'varying vec2 u; void main(){ u = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `varying vec2 u; uniform sampler2D tDiffuse; uniform float amount, vignette;
      void main(){
        vec2 d = u - vec2(.5, .47); float r = length(d), k = amount * smoothstep(.16, .75, r);
        vec3 c = vec3(0.);
        float j = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) * .125;
        for (int i = 0; i < 8; i++) c += texture2D(tDiffuse, u - d * k * (float(i) / 8. + j)).rgb;
        gl_FragColor = vec4(c / 8. * (1. - vignette * smoothstep(.35, .95, r)), 1.);
      }`,
  };

  function createView(canvas) {
    const renderer = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    renderer.toneMapping = T.ACESFilmicToneMapping;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = T.PCFShadowMap;

    const scene = new T.Scene(), camera = new T.PerspectiveCamera(60, 1, 0.15, 2400);
    const sun = new T.DirectionalLight(), sky = new T.HemisphereLight();
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -45, right: 45, top: 45, bottom: -45, near: 1, far: 260 });
    sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.05;
    const beam = new T.SpotLight('#dfe9ff', 0, 90, 0.5, 0.7, 1.2); // headlights, night track only
    scene.add(sun, sun.target, sky, beam, beam.target);

    const target = new T.WebGLRenderTarget(4, 4, { type: T.HalfFloatType, samples: 4 });
    const composer = new T.EffectComposer(renderer, target);
    const bloom = new T.UnrealBloomPass(new T.Vector2(4, 4), 0.26, 0.5, 1.1);
    const speedPass = new T.ShaderPass(SpeedShader);
    composer.addPass(new T.RenderPass(scene, camera));
    composer.addPass(bloom); composer.addPass(speedPass); composer.addPass(new T.OutputPass());

    // ---------- Quality: steps down by itself on slow machines ----------
    const LEVELS = [{ ratio: 1.5, bloom: true }, { ratio: 1, bloom: true }, { ratio: 0.8, bloom: false }, { ratio: 0.6, bloom: false }];
    let level = 0, slow = 0, seen = 0, size = '';
    function resize() {
      const q = LEVELS[level], ratio = Math.min(devicePixelRatio || 1, q.ratio), key = [innerWidth, innerHeight, ratio].join();
      if (key === size) return;
      size = key;
      renderer.setPixelRatio(ratio); renderer.setSize(innerWidth, innerHeight, false);
      composer.setPixelRatio(ratio); composer.setSize(innerWidth, innerHeight);
      bloom.enabled = q.bloom;
    }
    function watchSpeed(dt) {
      if (dt > 0.25) return; // a stall or hidden tab, not a slow machine
      seen++; if (dt > 0.024) slow++;
      if (seen < 90) return;
      if (slow > 60 && level < LEVELS.length - 1) level++;
      seen = slow = 0;
    }

    // ---------- World and car ----------
    let world = null, car = null, envTarget = null;
    const pmrem = new T.PMREMGenerator(renderer);
    function setTrack(track) {
      if (world && world.track === track) return;
      if (world) { scene.remove(world.root); R.disposeTree(world.root); }
      world = R.createWorld(track);
      scene.add(world.root);
      const t = world.theme;
      sun.color.set(t.sun); sun.intensity = t.light;
      sky.color.set(t.skyTop).lerp(new T.Color(t.horizon), 0.5); sky.groundColor.set(t.ground); sky.intensity = t.ambient;
      scene.fog = new T.Fog(new T.Color(t.horizon).lerp(new T.Color(t.skyTop), 0.18), ...t.fog);
      beam.intensity = t.lamps ? 160 : 0;
      dustColor.set(t.runoff);
      speckLook.tone.value.set(t.scenery === 'rock' ? '#ffd9a8' : '#ffffff');
      speckLook.size.value = t.scenery === 'pine' ? 0.055 : 0.028; speckLook.fall.value = t.scenery === 'pine' ? 1.6 : 0.12;

      const skyScene = new T.Scene(), copy = R.createSky(t);
      skyScene.add(copy.dome);
      const floor = new T.Mesh(new T.CircleGeometry(800, 24).rotateX(-Math.PI / 2).translate(0, -30, 0), new T.MeshBasicMaterial({ color: new T.Color(t.road).multiplyScalar(t.lamps ? 0.8 : 1.4) }));
      skyScene.add(floor);
      if (envTarget) envTarget.dispose();
      envTarget = pmrem.fromScene(skyScene, 0, 1, 3000);
      R.disposeTree(skyScene);
      scene.environment = envTarget.texture; scene.environmentIntensity = t.lamps ? 0.9 : 0.65;
      reset();
    }
    function setCar(spec, paint) {
      if (car) { scene.remove(car.root); R.disposeTree(car.root); }
      car = R.buildCar3d(spec, paint);
      scene.add(car.root);
    }
    const setPaint = (part, color) => { car.parts[part].color.set(color); };

    let ghost = null;
    function setGhost(spec, paint) { // no arguments: no ghost
      if (ghost) { scene.remove(ghost.root); R.disposeTree(ghost.root); ghost = null; }
      if (!spec) return;
      ghost = R.buildGhost3d(spec, paint);
      ghost.root.visible = false; scene.add(ghost.root);
    }

    // ---------- Fastest line ----------
    // Coloured by whether the car, at its current speed, could still slow down enough.
    const lineLook = { carS: { value: 0 }, speed: { value: 0 }, brake: { value: 1 }, lap: { value: 1 } };
    let guide = null;
    function setLine(track, line, limit, spec) {
      if (guide) { scene.remove(guide); R.disposeTree(guide); }
      const pos = [], info = [], index = [], n = line.length;
      for (let i = 0; i <= n; i++) {
        const p = line[i % n], q = line[(i + n - 1) % n], a = p.angle + R.wrapAngle(q.angle - p.angle) / 2;
        for (const side of [-1, 0, 1]) {
          const x = p.x - Math.sin(a) * side * 8, y = p.y + Math.cos(a) * side * 8;
          pos.push(x * U, world.height(x, y) + 0.1, y * U); info.push(i === n ? track.length : p.s, limit[i % n], side);
        }
        if (i < n) for (const c of [0, 1]) { const k = i * 3 + c; index.push(k, k + 1, k + 3, k + 1, k + 4, k + 3); }
      }
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('info', new T.Float32BufferAttribute(info, 3)); g.setIndex(index);
      lineLook.lap.value = track.length; lineLook.brake.value = spec.brake * 0.62;
      guide = new T.Mesh(g, new T.ShaderMaterial({ uniforms: lineLook, transparent: true, depthWrite: false, side: T.DoubleSide,
        polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5,
        vertexShader: `attribute vec3 info; uniform float carS, speed, brake, lap; varying float s, far, side, hot;
          void main(){ s = info.x; side = info.z; far = mod(info.x - carS + 60., lap) - 60.;
            float left = sqrt(max(speed * speed - 2. * brake * max(far, 0.), 0.));
            hot = left / max(info.y, 1.);
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
        fragmentShader: `varying float s, far, side, hot;
          void main(){
            float mark = step(fract((s + abs(side) * 9.) / 36.), .55); // arrows pointing forward
            float a = mark * smoothstep(15., 90., far) * (1. - smoothstep(900., 1500., far)) * (1. - smoothstep(.8, 1., abs(side)));
            vec3 c = mix(vec3(.05, .9, .35), vec3(1., .75, .05), smoothstep(.9, 1., hot));
            c = mix(c, vec3(1., .06, .05), smoothstep(1., 1.1, hot));
            gl_FragColor = vec4(c * 1.15, a * .8);
          }` }));
      guide.frustumCulled = false; guide.renderOrder = 1; scene.add(guide);
    }

    // ---------- Specks in the air: pollen, dust or snow, wrapped around the camera ----------
    const SPECKS = 260, BOX = 34;
    const speckLook = { time: { value: 0 }, eye: { value: new T.Vector3() }, tone: { value: new T.Color() }, size: { value: 1 }, fall: { value: 0 }, h: { value: 700 } };
    const speckGeo = new T.BufferGeometry();
    speckGeo.setAttribute('position', new T.Float32BufferAttribute(Array.from({ length: SPECKS * 3 }, () => Math.random() * BOX), 3));
    const specks = new T.Points(speckGeo, new T.ShaderMaterial({ uniforms: speckLook, transparent: true, depthWrite: false,
      vertexShader: `uniform float time, size, fall, h; uniform vec3 eye; varying float a;
        void main(){ vec3 p = position + vec3(time * .9 + sin(time * .7 + position.y) * .5, -time * fall + sin(time + position.x) * .2, sin(time * .5 + position.z) * .6);
          p = mod(p - eye, ${BOX}.) - ${BOX / 2}. ; float d = length(p); a = smoothstep(${BOX / 2}., 9., d) * smoothstep(1.2, 3., d);
          vec4 m = viewMatrix * vec4(p + eye, 1.); gl_Position = projectionMatrix * m; gl_PointSize = clamp(size * h / max(-m.z, .5), 1., 9.); }`,
      fragmentShader: 'uniform vec3 tone; varying float a; void main(){ gl_FragColor = vec4(tone, a * .5 * smoothstep(1., .3, length(gl_PointCoord - .5) * 2.)); }' }));
    specks.frustumCulled = false; specks.renderOrder = 3; scene.add(specks);

    // ---------- Skid marks ----------
    const SKIDS = 1400;
    const skidGeo = new T.BufferGeometry(), skidPos = new T.BufferAttribute(new Float32Array(SKIDS * 12), 3);
    const skidIndex = [];
    for (let i = 0; i < SKIDS; i++) { const k = i * 4; skidIndex.push(k, k + 1, k + 2, k + 2, k + 1, k + 3); }
    skidGeo.setAttribute('position', skidPos); skidGeo.setIndex(skidIndex);
    const skids = new T.Mesh(skidGeo, new T.MeshBasicMaterial({ color: '#060608', transparent: true, opacity: 0.5, depthWrite: false,
      side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: -8, polygonOffsetUnits: -8 }));
    skids.frustumCulled = false; skids.renderOrder = 1; scene.add(skids);
    let skidAt = 0, skidLast = [null, null];

    // ---------- Smoke and dust ----------
    const PUFFS = 320, puffs = Array.from({ length: PUFFS }, () => ({ life: 0 }));
    const puffGeo = new T.BufferGeometry();
    const pPos = new T.BufferAttribute(new Float32Array(PUFFS * 3), 3), pLook = new T.BufferAttribute(new Float32Array(PUFFS * 2), 2), pCol = new T.BufferAttribute(new Float32Array(PUFFS * 3), 3);
    puffGeo.setAttribute('position', pPos); puffGeo.setAttribute('look', pLook); puffGeo.setAttribute('tone', pCol);
    const smoke = new T.Points(puffGeo, new T.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { h: { value: 700 } },
      vertexShader: 'attribute vec2 look; attribute vec3 tone; varying float a; varying vec3 c; uniform float h; void main(){ a = look.y; c = tone; vec4 p = modelViewMatrix * vec4(position, 1.); gl_Position = projectionMatrix * p; gl_PointSize = min(look.x * h / max(-p.z, .3), 420.); }',
      fragmentShader: 'varying float a; varying vec3 c; void main(){ float r = length(gl_PointCoord - .5) * 2.; gl_FragColor = vec4(c, a * pow(max(1. - r, 0.), 1.4)); }' }));
    smoke.frustumCulled = false; smoke.renderOrder = 3; scene.add(smoke);
    const dustColor = new T.Color(), smokeColor = new T.Color('#d5d8de');
    let puffAt = 0, puffDebt = 0;

    function reset() {
      skidPos.array.fill(0); skidPos.needsUpdate = true; skidLast = [null, null];
      puffs.forEach((p) => { p.life = 0; });
      cam.ready = false;
    }

    function effects(state, dt) {
      const c = Math.cos(state.angle), s = Math.sin(state.angle);
      const marking = state.racing && !state.offRoad && Math.abs(state.slip) > 95;
      const dusty = state.racing && state.offRoad && Math.abs(state.speed) > 90;
      const haze = state.racing && !dusty && !marking && state.speed > 260; // faint road dust at speed
      puffDebt = marking || dusty ? puffDebt + dt * 120 : haze ? puffDebt + dt * 22 : 0;
      [-1, 1].forEach((side, i) => {
        const wx = state.x * U + c * car.axleR - s * side * (car.half - 0.15), wz = state.y * U + s * car.axleR + c * side * (car.half - 0.15);
        const edge = (o) => { const x = wx - s * o, z = wz + c * o; return [x, world.height(x / U, z / U) + 0.09, z]; };
        const now = [...edge(-0.13), ...edge(0.13)], before = skidLast[i];
        if (!marking) skidLast[i] = null;
        else if (!before) skidLast[i] = now;
        else if (Math.hypot(now[0] - before[0], now[2] - before[2]) > 0.35) {
          skidPos.array.set([...before, ...now], skidAt * 12); skidPos.needsUpdate = true;
          skidAt = (skidAt + 1) % SKIDS; skidLast[i] = now;
        }
        for (let k = 0; k < Math.floor(puffDebt); k++) {
          const p = puffs[puffAt], tone = marking ? smokeColor : dustColor;
          p.life = p.span = 0.7 + Math.random() * 0.6; p.size = 0.9; p.grow = dusty ? 3 : 2.4; p.strength = dusty ? 0.3 : marking ? 0.15 : 0.07;
          p.x = wx + (Math.random() - 0.5) * 0.9; p.z = wz + (Math.random() - 0.5) * 0.9; p.y = world.height(wx / U, wz / U) + 0.2;
          p.vx = state.vx * U * 0.18 + (Math.random() - 0.5) * 2; p.vz = state.vy * U * 0.18 + (Math.random() - 0.5) * 2; p.vy = 0.6 + Math.random();
          pCol.setXYZ(puffAt, tone.r, tone.g, tone.b); puffAt = (puffAt + 1) % PUFFS;
        }
      });
      puffDebt %= 1;
      puffs.forEach((p, i) => {
        if (p.life > 0) {
          p.life -= dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.size += p.grow * dt;
          pPos.setXYZ(i, p.x, p.y, p.z);
        }
        pLook.setXY(i, p.size || 0, p.life > 0 ? p.strength * p.life / p.span : 0);
      });
      pPos.needsUpdate = pLook.needsUpdate = pCol.needsUpdate = true;
    }

    // ---------- Car pose ----------
    const lean = { roll: 0, pitch: 0, speed: 0 };
    function settle(car, state) { // stand a car on the ground, tilted with the slope
      const h = (f, r) => world.height(state.x + (Math.cos(state.angle) * f - Math.sin(state.angle) * r) / U,
        state.y + (Math.sin(state.angle) * f + Math.cos(state.angle) * r) / U);
      const f = car.axleF, w = car.half, front = h(f, 0), rear = h(-f, 0), right = h(0, w), left = h(0, -w);
      car.root.position.set(state.x * U, (front + rear) / 2 + 0.07, state.y * U);
      car.root.rotation.set(Math.atan2(left - right, w * 2), -state.angle, Math.atan2(front - rear, f * 2), 'YZX');
    }
    function poseCar(state, dt) {
      settle(car, state);
      if (dt > 0) { // body leans on its suspension
        const accel = (state.speed - lean.speed) * U / dt; lean.speed = state.speed;
        const ease = 1 - Math.exp(-8 * dt), limit = (v, m) => Math.max(-m, Math.min(m, v));
        lean.pitch += (limit(accel * 0.0011, 0.035) - lean.pitch) * ease;
        lean.roll += (limit(-state.steer * state.speed * 0.00009 , 0.06) - lean.roll) * ease;
        for (const wheel of car.wheels) {
          wheel.spin.rotation.z -= wheel.turn * state.speed * U / car.wheelRadius * dt;
          if (wheel.front) wheel.hub.rotation.y = -state.steer * 0.42;
        }
      }
      car.body.rotation.set(lean.roll, 0, lean.pitch);
      car.tail.emissiveIntensity = state.braking ? 6 : world.theme.lamps ? 3 : 1.6;
      for (const flame of car.flames) {
        flame.visible = state.boosting;
        flame.scale.set(1, 1.0 + Math.random() * 0.7, 1);
      }
    }

    // ---------- Cameras ----------
    const cam = { ready: false, yaw: 0, fov: 60, orbitYaw: 0, orbitPitch: 0, released: 0, spin: 0.9 };
    const eye = new T.Vector3(), look = new T.Vector3();
    function drag(dx, dy) {
      cam.orbitYaw -= dx * 0.006;
      cam.orbitPitch = Math.max(-0.5, Math.min(1.1, cam.orbitPitch + dy * 0.005));
      cam.released = 0;
    }

    function aimCamera(state, dt) {
      const mode = CAMERAS[state.camera] || CAMERAS[0], base = car.root.position;
      camera.up.set(0, 1, 0);
      if (state.finished) { // after the flag: drift round the car while the results show
        if (!state.calm && !state.dragging) cam.spin += dt * 0.18;
        const a = cam.spin + cam.orbitYaw, p = 0.24 + Math.max(-0.14, cam.orbitPitch), d = 9;
        eye.set(base.x + Math.cos(a) * Math.cos(p) * d, base.y + 0.5 + Math.sin(p) * d, base.z + Math.sin(a) * Math.cos(p) * d);
        eye.y = Math.max(eye.y, world.fullHeight(eye.x / U, eye.z / U) + 0.7);
        look.set(base.x, base.y + 0.8, base.z);
        cam.fov = 50; cam.ready = false; camera.clearViewOffset();
      } else if (!state.racing) { // showroom: circle the car inside the free part of the menu
        if (!state.calm && !state.dragging) cam.spin += dt * 0.22;
        const a = cam.spin + cam.orbitYaw, p = 0.2 + Math.max(-0.14, cam.orbitPitch), r = state.slot;
        const tight = Math.min(r.width, r.height * 1.9), d = 7.2 * Math.max(1, innerHeight / tight * 0.95);
        eye.set(base.x + Math.cos(a) * Math.cos(p) * d, base.y + 0.5 + Math.sin(p) * d, base.z + Math.sin(a) * Math.cos(p) * d);
        look.set(base.x, base.y + 0.65, base.z);
        cam.fov = 42; cam.ready = false;
        camera.setViewOffset(innerWidth, innerHeight, innerWidth / 2 - (r.left + r.width / 2), innerHeight / 2 - (r.top + r.height / 2), innerWidth, innerHeight);
      } else {
        camera.clearViewOffset();
        const rate = Math.max(0, state.speed) * U, fast = Math.min(rate / 78, 1.25);
        if (!state.dragging) { // free look drifts back behind the car
          cam.released += dt;
          if (cam.released > 1) { const k = Math.exp(-4 * dt); cam.orbitYaw = R.wrapAngle(cam.orbitYaw) * k; cam.orbitPitch *= k; }
        }
        // Follow part of the slide direction so drifts show the side of the car.
        const travel = rate > 6 ? R.wrapAngle(Math.atan2(state.vy, state.vx) - state.angle) * 0.45 : 0;
        const want = state.angle + travel;
        if (!cam.ready) { cam.yaw = want; cam.fov = mode.fov; }
        cam.yaw += R.wrapAngle(want - cam.yaw) * (1 - Math.exp(-9 * dt));
        const fov = mode.fov + (state.calm ? 0 : fast * 14 + (state.boosting ? 9 : 0));
        cam.fov += (fov - cam.fov) * (1 - Math.exp(-4 * dt));
        cam.ready = true;

        if (mode.fixed && !state.lookBack) {
          const local = mode.id === 'bonnet' ? [car.bonnet[0], car.bonnet[1], 0] : [car.length * 0.53, 0.55, 0];
          eye.set(...local); car.root.localToWorld(eye);
          look.set(Math.cos(cam.orbitYaw) * 20, Math.sin(-cam.orbitPitch) * 20 - 0.6, Math.sin(cam.orbitYaw) * 20).add(new T.Vector3(...local));
          car.root.localToWorld(look);
        } else {
          const m = mode.fixed ? CAMERAS[0] : mode;
          const intro = state.calm ? 0 : Math.max(0, state.countdown) / 3;
          const a = cam.yaw + cam.orbitYaw + (state.lookBack ? Math.PI : 0) + intro * intro * 2.4;
          const pitch = Math.max(0.05, Math.min(1.5, Math.atan2(m.up, m.dist) + cam.orbitPitch));
          const d = Math.hypot(m.up, m.dist) * (1 + (state.calm ? 0 : fast * 0.1 + (state.boosting ? 0.1 : 0)));
          eye.set(base.x - Math.cos(a) * Math.cos(pitch) * d, base.y + Math.sin(pitch) * d, base.z - Math.sin(a) * Math.cos(pitch) * d);
          const ahead = m.look * (1 - Math.min(1, Math.abs(R.wrapAngle(a - cam.yaw)) / 1.2));
          look.set(base.x + Math.cos(a) * ahead, base.y + m.aim, base.z + Math.sin(a) * ahead);
          eye.y = Math.max(eye.y, world.fullHeight(eye.x / U, eye.z / U) + 0.7);
        }
        if (!state.calm && !state.paused && mode.id !== 'heli') { // road rumble
          const k = 0.012 * fast * fast + (state.boosting ? 0.018 : 0) + (state.offRoad ? 0.045 * fast : 0);
          eye.x += (Math.random() - 0.5) * k; eye.y += (Math.random() - 0.5) * k; eye.z += (Math.random() - 0.5) * k;
        }
      }
      camera.position.copy(eye); camera.lookAt(look);
      camera.fov = cam.fov; camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
      const inside = state.racing && !state.finished && mode.fixed && !state.lookBack;
      car.root.visible = !(inside && mode.id === 'bumper');
    }

    // state: car position and motion, plus { racing, paused, camera, countdown, lookBack, dragging, calm, slot }
    function render(state, dt) {
      watchSpeed(dt); resize();
      const live = state.paused ? 0 : Math.min(dt, 0.1);
      poseCar(state, live); if (live) effects(state, live); aimCamera(state, live);

      const at = car.root.position;
      if (ghost) {
        ghost.root.visible = !!state.ghost;
        if (state.ghost) {
          settle(ghost, state.ghost);
          const roll = at.distanceTo(ghost.root.position); // fade out when it would hide your own car
          ghost.shell.opacity = 0.12 + 0.46 * T.MathUtils.smoothstep(roll, 1.5, 7);
        }
      }
      if (guide) guide.visible = state.racing && !state.finished && state.showLine;
      lineLook.carS.value = state.s; lineLook.speed.value = Math.max(state.speed, 0);
      world.crowd.time.value += live; world.crowd.cheer.value = state.calm ? 0 : state.cheer;
      speckLook.time.value += live; speckLook.eye.value.copy(camera.position);
      world.sky.dome.position.copy(camera.position);
      const step = 90 / 2048 * 8; // move the shadow in whole texels so it does not shimmer
      sun.target.position.set(Math.round(at.x / step) * step, at.y, Math.round(at.z / step) * step);
      sun.position.copy(sun.target.position).addScaledVector(world.sky.sunDir, 120);
      const c = Math.cos(state.angle), s = Math.sin(state.angle);
      beam.position.set(at.x + c * 2.4, at.y + 0.7, at.z + s * 2.4);
      beam.target.position.set(at.x + c * 25, at.y - 0.4, at.z + s * 25);
      speckLook.h.value = smoke.material.uniforms.h.value = renderer.domElement.height / (2 * Math.tan(camera.fov * Math.PI / 360));

      const rush = Math.max(0, state.speed / 780 - 0.35);
      speedPass.uniforms.amount.value = state.racing && !state.finished && !state.calm && !state.paused && CAMERAS[state.camera].id !== 'heli'
        ? rush * 0.16 + (state.boosting ? 0.1 : 0) : 0;
      composer.render(live);
    }

    // Still picture of a car for its menu card.
    function thumbnail(spec, out, paint) {
      const room = new T.Scene(), model = R.buildCar3d(spec, paint), cam2 = new T.PerspectiveCamera(11.5, out.width / out.height, 0.1, 50);
      const key = new T.DirectionalLight('#fff', 3); key.position.set(3, 6, 4);
      room.add(model.root, key, new T.HemisphereLight('#fff', '#8893a8', 1.6)); room.environment = scene.environment;
      cam2.position.set(7.4, 3.1, 7.4); cam2.lookAt(0, 0.42, 0);
      const small = new T.WebGLRenderTarget(out.width, out.height, { samples: 4 });
      small.texture.colorSpace = T.SRGBColorSpace;
      renderer.setRenderTarget(small); renderer.setClearColor(0, 0); renderer.clear(); renderer.render(room, cam2);
      const px = new Uint8Array(out.width * out.height * 4), w = out.width * 4;
      renderer.readRenderTargetPixels(small, 0, 0, out.width, out.height, px);
      renderer.setRenderTarget(null);
      const g = out.getContext('2d'), image = g.createImageData(out.width, out.height);
      for (let y = 0; y < out.height; y++) image.data.set(px.subarray(y * w, (y + 1) * w), (out.height - 1 - y) * w);
      g.putImageData(image, 0, 0);
      small.dispose(); R.disposeTree(model.root);
    }

    // 0..1: how close the nearest grandstand is.
    const crowdNear = (x, y) => Math.max(0, ...world.stands.map((s) => 1 - Math.hypot(s.x - x, s.y - y) / 1300));

    return { setTrack, setCar, setPaint, setGhost, setLine, crowdNear, stands: () => world.stands, render, reset, drag, thumbnail, info: () => ({ level, calls: renderer.info.render.calls, camera }) };
  }

  R.createView = createView;
})(globalThis.RushIT = globalThis.RushIT || {});
