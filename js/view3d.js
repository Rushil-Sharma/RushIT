// Draws the game in 3D: renderer, cameras, effects. Reads the simulation, never changes it.
(function (R) {
  const T = THREE;
  const U = R.UNIT;
  const FINISH = '\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n'; // does nothing until the effects chain is skipped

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

  // Wet-road reflections, traced through the finished picture. Road pixels carry their
  // wetness in the alpha channel (1 = dry). What is off screen falls back to the sky.
  const WetShader = {
    uniforms: { tDiffuse: { value: null }, tDepth: { value: null }, proj: { value: new T.Matrix4() }, unproj: { value: new T.Matrix4() },
      toWorld: { value: new T.Matrix4() }, up: { value: new T.Vector3() }, time: { value: 0 } },
    vertexShader: 'varying vec2 u; void main(){ u = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `varying vec2 u; uniform sampler2D tDiffuse, tDepth; uniform mat4 proj, unproj, toWorld; uniform vec3 up; uniform float time;
      vec3 seen(vec2 q){ vec4 p = unproj * vec4(vec3(q, texture2D(tDepth, q).r) * 2. - 1., 1.); return p.xyz / p.w; }
      float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      vec2 rings(vec2 p){ // ripples where drops land
        vec2 id = floor(p), f = fract(p) - .5; float n = hash(id), t = fract(time * 1.7 + n * 9.); f -= (vec2(hash(id + 3.), hash(id + 7.)) - .5) * .5;
        float d = length(f), w = sin((d - t * .5) * 55.) * smoothstep(.09, 0., abs(d - t * .5)) * (1. - t); return f / (d + .01) * w; }
      void main(){
        vec4 c = texture2D(tDiffuse, u); float wet = clamp(1. - c.a, 0., 1.);
        if (wet < .03) { gl_FragColor = vec4(c.rgb, 1.); return; }
        vec3 P = seen(u), V = normalize(P); vec3 W = (toWorld * vec4(P, 1.)).xyz;
        float near = smoothstep(45., 4., -P.z);
        vec2 r = (rings(W.xz * 2.3) + rings(W.xz * 3.1 + 5.)) * .1 * near + (vec2(hash(floor(W.xz * 26.)), hash(floor(W.zx * 26.))) - .5) * .012 * (1. - wet * .75);
        vec3 G = normalize(cross(dFdx(P), dFdy(P))); if (dot(G, up) < .85) G = up; // slope of the road
        vec3 N = normalize(G + transpose(mat3(toWorld)) * vec3(r.x, 0., r.y));
        vec3 D = reflect(V, N); float t = .12 + .1 * hash(gl_FragCoord.xy + time), hit = 0.; vec3 got = vec3(0.);
        for (int i = 0; i < 30; i++) {
          vec3 q = P + D * t; vec4 s = proj * vec4(q, 1.); vec2 at = s.xy / s.w * .5 + .5;
          if (q.z > -.1 || at.x < 0. || at.x > 1. || at.y < 0. || at.y > 1.) break;
          float gap = seen(at).z - q.z;
          if (gap > .03 && gap < t * .3 + .35) { vec2 e = smoothstep(vec2(0.), vec2(.08), at) * smoothstep(vec2(1.), vec2(.92), at); hit = e.x * e.y; for (int k = 0; k < 6; k++) { float o = (float(k) + hash(gl_FragCoord.xy + float(k))) / 6. - .5; got += min(texture2D(tDiffuse, at + vec2(o * .012, o * .05) * min(t * .15, 1.)).rgb, vec3(6.)) / 6.; } break; }
          t *= 1.23;
        }
        float f = mix(.1, 1., pow(1. - max(dot(-V, N), 0.), 4.)) * wet;
        gl_FragColor = vec4(mix(c.rgb, got, clamp(f * 1.15, 0., .85) * hit), 1.);
      }`,
  };
  class WetPass extends T.ShaderPass { // hands the shader the depth of the picture it is given
    render(renderer, write, read, ...rest) { this.uniforms.tDepth.value = read.depthTexture; super.render(renderer, write, read, ...rest); }
  }

  // Phones and weak graphics chips start with simple materials and no effects.
  R.weakDevice = function () {
    if (/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Mac/.test(navigator.userAgent))) return true; // iPads call themselves Macs
    if (navigator.hardwareConcurrency <= 2 || navigator.deviceMemory <= 2) return true;
    const gl = document.createElement('canvas').getContext('webgl'), info = gl?.getExtension('WEBGL_debug_renderer_info'), chip = info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : '';
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|Basic Render|Mali|Adreno|PowerVR/i.test(chip);
  };

  // onSlow: called once if the effects had to be dropped to keep the game smooth.
  // R.lite (set before this runs) builds everything in its cheap form.
  function createView(canvas, { onSlow } = {}) {
    const renderer = new T.WebGLRenderer({ canvas, antialias: !!R.lite, powerPreference: 'high-performance' });
    renderer.toneMapping = T.ACESFilmicToneMapping;
    renderer.shadowMap.enabled = !R.lite;
    renderer.shadowMap.type = T.PCFShadowMap;

    const scene = new T.Scene(), camera = new T.PerspectiveCamera(60, 1, 0.15, 2400);
    const sun = new T.DirectionalLight(), sky = new T.HemisphereLight();
    sun.castShadow = !R.lite;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -45, right: 45, top: 45, bottom: -45, near: 1, far: 260 });
    sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.05;
    const beam = new T.SpotLight('#dfe9ff', 0, 90, 0.5, 0.7, 1.2); // headlights, night track only
    scene.add(sun, sun.target, sky, beam, beam.target);

    const target = new T.WebGLRenderTarget(4, 4, { type: T.HalfFloatType, samples: 4, depthTexture: new T.DepthTexture(4, 4) });
    const composer = new T.EffectComposer(renderer, target);
    const bloom = new T.UnrealBloomPass(new T.Vector2(4, 4), 0.26, 0.5, 1.1);
    const speedPass = new T.ShaderPass(SpeedShader);
    const wetPass = new WetPass(WetShader), renderPass = new T.RenderPass(scene, camera);
    for (const p of [speedPass, wetPass]) p.material.depthTest = p.material.depthWrite = false; // their targets still hold scene depth
    composer.addPass(renderPass); composer.addPass(wetPass);
    composer.addPass(bloom); composer.addPass(speedPass); composer.addPass(new T.OutputPass());

    // ---------- Quality: steps down by itself on slow machines ----------
    // plain: no effects and no shadows, drawn straight to the screen.
    const LEVELS = [{ ratio: 1.5, bloom: true, wet: true }, { ratio: 1, bloom: true, wet: true }, { ratio: 0.8 },
      { ratio: 1.25, plain: true }, { ratio: 0.85, plain: true }, { ratio: 0.6, plain: true }, { ratio: 0.45, plain: true }];
    const PLAIN = 3;
    let level = R.lite ? PLAIN : 0, slow = 0, seen = 0, size = '';
    function resize() {
      const q = LEVELS[level], ratio = Math.min(devicePixelRatio || 1, q.ratio), key = [innerWidth, innerHeight, ratio].join();
      if (key === size) return;
      size = key;
      renderer.setPixelRatio(ratio); renderer.setSize(innerWidth, innerHeight, false);
      if (q.plain) { composer.setSize(4, 4); sun.castShadow = false; garage.key.castShadow = false; } // give the memory back
      else { composer.setPixelRatio(ratio); composer.setSize(innerWidth, innerHeight); }
      bloom.enabled = !!q.bloom;
    }
    function watchSpeed(dt) {
      if (dt > 0.25) return; // a stall or hidden tab, not a slow machine
      seen++; if (dt > 0.024) slow++;
      if (seen < 90) return;
      if (slow > 60 && level < LEVELS.length - 1) { level++; if (level === PLAIN && onSlow) onSlow(); }
      seen = slow = 0;
    }

    function draw(live) {
      if (LEVELS[level].plain) { renderer.setRenderTarget(null); renderer.render(renderPass.scene, camera); } else composer.render(live);
    }

    // ---------- World and car ----------
    let world = null, car = null, envTarget = null;
    const pmrem = new T.PMREMGenerator(renderer);
    const garage = R.createGarage(pmrem), aero = R.createAero(garage);
    // env: { time, weather }
    function setTrack(track, env) {
      const key = [track.def.id, env.time, env.weather].join();
      if (world && world.key === key) return;
      if (world) { scene.remove(world.root); R.disposeTree(world.root); }
      world = R.createWorld(track, R.lookFor(track.def.theme, env)); world.key = key;
      scene.add(world.root);
      const t = world.theme;
      sun.color.set(t.sun); sun.intensity = t.light;
      sky.color.set(t.skyTop).lerp(new T.Color(t.horizon), 0.5); sky.groundColor.set(t.ground); sky.intensity = t.ambient * (R.lite ? 2.6 : 1); // simple materials get no light from the sky picture
      scene.fog = new T.Fog(new T.Color(t.horizon).lerp(new T.Color(t.skyTop), 0.18), ...t.fog);
      beam.intensity = t.lamps ? 900 : t.rain ? 40 : 0;
      const lit = t.lamps ? 0.3 : t.rain ? 0.6 : 1; // smoke, dust and rain are not lit by the scene, so dim them here
      smoke.material.uniforms.lit.value = speckLook.lit.value = lit;
      specks.visible = !t.rain; rain.visible = t.rain; rainLook.tone.value.setScalar(t.lamps ? 0.5 : 0.85);
      dustColor.set(t.runoff);
      speckLook.tone.value.set(t.scenery === 'rock' ? '#ffd9a8' : t.scenery === 'lava' ? '#ff9a5c' : '#ffffff');
      const snowing = t.scenery === 'pine' && t.snowy !== false;
      speckLook.size.value = snowing ? 0.055 : 0.028; speckLook.fall.value = snowing ? 1.6 : 0.12;

      const skyScene = new T.Scene(), copy = R.createSky(t);
      skyScene.add(copy.dome);
      const floor = new T.Mesh(new T.CircleGeometry(800, 24).rotateX(-Math.PI / 2).translate(0, -30, 0), new T.MeshBasicMaterial({ color: new T.Color(t.road).multiplyScalar(t.lamps ? 0.8 : 1.4) }));
      skyScene.add(floor);
      if (envTarget) envTarget.dispose();
      envTarget = pmrem.fromScene(skyScene, 0, 1, 3000);
      R.disposeTree(skyScene);
      scene.environment = envTarget.texture; scene.environmentIntensity = t.lamps ? 0.9 : t.rain ? 0.8 : 0.65;
      reset();
    }
    function setCar(spec, paint) {
      if (car) { aero.set(false); car.root.removeFromParent(); R.disposeTree(car.root); }
      car = R.buildCar3d(spec, paint);
      if (inGarage) garage.place(car); else scene.add(car.root);
    }
    let inGarage = false;
    function enter(where) { inGarage = where === 'garage'; renderPass.scene = inGarage ? garage.scene : scene; cam.ready = false; cam.orbitYaw = cam.orbitPitch = 0; }
    const setAero = (on, onStats) => aero.set(on, car, onStats);
    const setPaint = (part, color) => { car.parts[part].color.set(color); };

    let ghost = null;
    function setGhost(spec, paint) { // no arguments: no ghost
      if (ghost) { scene.remove(ghost.root); R.disposeTree(ghost.root); ghost = null; }
      if (!spec) return;
      ghost = R.buildGhost3d(spec, paint);
      ghost.root.visible = false; scene.add(ghost.root);
    }

    // ---------- Other players ----------
    const rivals = new Map();
    function setRivals(list = []) { // [{ id, spec, paint, name }]
      for (const r of rivals.values()) { scene.remove(r.root); R.disposeTree(r.root); }
      rivals.clear();
      for (const p of list) { const r = R.buildRival(p.spec, p.paint, p.name); r.root.visible = false; rivals.set(p.id, r); scene.add(r.root); }
    }
    function poseRivals(list, dt) { // [{ id, x, y, angle, speed, steer, braking, gone }]
      for (const p of list) {
        const r = rivals.get(p.id); if (!r) continue;
        settle(r, p);
        for (const wheel of r.wheels) { wheel.spin.rotation.z -= wheel.turn * p.speed * U / r.wheelRadius * dt; if (wheel.front) wheel.hub.rotation.y = -p.steer * 0.42; }
        if (r.tail) r.tail.emissiveIntensity = p.braking ? 6 : world.theme.lightsOn ? 3 : 1.6;
        if (r.head) r.head.emissiveIntensity = world.theme.lamps ? 5 : 1.4;
        const apart = r.root.position.distanceTo(car.root.position);
        const view = Math.min(0.3 + 0.7 * T.MathUtils.smoothstep(apart, 1.5, 5), T.MathUtils.smoothstep(r.root.position.distanceTo(camera.position), 3, 8));
        r.fade(p.gone ? 0 : view, dt); // cars pass through each other, so do not hide the player's own, or block the camera
        r.tag.visible = apart > 4 && apart < 350;
      }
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
            gl_FragColor = vec4(c * 1.15, a * .8);${FINISH}
          }` }));
      guide.frustumCulled = false; guide.renderOrder = 1; scene.add(guide);
    }

    // ---------- Specks in the air: pollen, dust or snow, wrapped around the camera ----------
    const SPECKS = R.lite ? 90 : 260, BOX = 34;
    const speckLook = { time: { value: 0 }, eye: { value: new T.Vector3() }, tone: { value: new T.Color() }, size: { value: 1 }, fall: { value: 0 }, h: { value: 700 }, lit: { value: 1 } };
    const speckGeo = new T.BufferGeometry();
    speckGeo.setAttribute('position', new T.Float32BufferAttribute(Array.from({ length: SPECKS * 3 }, () => Math.random() * BOX), 3));
    const specks = new T.Points(speckGeo, new T.ShaderMaterial({ uniforms: speckLook, transparent: true, depthWrite: false,
      vertexShader: `uniform float time, size, fall, h; uniform vec3 eye; varying float a;
        void main(){ vec3 p = position + vec3(time * .9 + sin(time * .7 + position.y) * .5, -time * fall + sin(time + position.x) * .2, sin(time * .5 + position.z) * .6);
          p = mod(p - eye, ${BOX}.) - ${BOX / 2}. ; float d = length(p); a = smoothstep(${BOX / 2}., 9., d) * smoothstep(1.2, 3., d);
          vec4 m = viewMatrix * vec4(p + eye, 1.); gl_Position = projectionMatrix * m; gl_PointSize = clamp(size * h / max(-m.z, .5), 1., 9.); }`,
      fragmentShader: `uniform vec3 tone; uniform float lit; varying float a; void main(){ gl_FragColor = vec4(tone * lit, a * .5 * smoothstep(1., .3, length(gl_PointCoord - .5) * 2.));${FINISH} }` }));
    specks.frustumCulled = false; specks.renderOrder = 3; scene.add(specks);

    // ---------- Rain ----------
    // Drops keep almost level with the camera and fall straight, so none of them fly at the player.
    const DROPS = R.lite ? 700 : 2200, rainLook = { time: speckLook.time, eye: speckLook.eye, tone: { value: new T.Color() } };
    const dropPos = new Float32Array(DROPS * 6), dropEnd = new Float32Array(DROPS * 2);
    for (let i = 0; i < DROPS; i++) { const p = [Math.random() * 30, Math.random() * 30, Math.random() * 30]; dropPos.set([...p, ...p], i * 6); dropEnd[i * 2 + 1] = 1; }
    const rainGeo = new T.BufferGeometry();
    rainGeo.setAttribute('position', new T.BufferAttribute(dropPos, 3)); rainGeo.setAttribute('tail', new T.BufferAttribute(dropEnd, 1));
    const rain = new T.LineSegments(rainGeo, new T.ShaderMaterial({ uniforms: rainLook, transparent: true, depthWrite: false,
      vertexShader: `attribute float tail; uniform float time; uniform vec3 eye; varying float a;
        void main(){ vec3 fall = vec3(.5, -13. - fract(position.x * 7.) * 4., .3); vec3 p = mod(position + fall * time - eye * vec3(.06, 1., .06), 30.) - 15.;
          float d = length(p); a = smoothstep(15., 9., d) * smoothstep(3.5, 7.5, d) * (1. - tail);
          gl_Position = projectionMatrix * viewMatrix * vec4(p + eye - fall * .024 * tail, 1.); }`,
      fragmentShader: `uniform vec3 tone; varying float a; void main(){ gl_FragColor = vec4(tone, a * .3);${FINISH} }` }));
    rain.frustumCulled = false; rain.renderOrder = 8; rain.visible = false; scene.add(rain);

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
    const PUFFS = R.lite ? 90 : 320, puffs = Array.from({ length: PUFFS }, () => ({ life: 0 }));
    const puffGeo = new T.BufferGeometry();
    const pPos = new T.BufferAttribute(new Float32Array(PUFFS * 3), 3), pLook = new T.BufferAttribute(new Float32Array(PUFFS * 2), 2), pCol = new T.BufferAttribute(new Float32Array(PUFFS * 3), 3);
    puffGeo.setAttribute('position', pPos); puffGeo.setAttribute('look', pLook); puffGeo.setAttribute('tone', pCol);
    const smoke = new T.Points(puffGeo, new T.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { h: { value: 700 }, lit: { value: 1 } },
      vertexShader: 'attribute vec2 look; attribute vec3 tone; varying float a; varying vec3 c; uniform float h; void main(){ a = look.y; c = tone; vec4 p = modelViewMatrix * vec4(position, 1.); gl_Position = projectionMatrix * p; gl_PointSize = min(look.x * h / max(-p.z, .3), 420.); }',
      fragmentShader: `uniform float lit; varying float a; varying vec3 c; void main(){ float r = length(gl_PointCoord - .5) * 2.; gl_FragColor = vec4(c * lit, a * pow(max(1. - r, 0.), 1.4));${FINISH} }` }));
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
      const spray = state.racing && world.theme.rain && state.speed > 90; // water thrown up by the tyres
      const haze = state.racing && !spray && !dusty && !marking && state.speed > 260; // faint road dust at speed
      puffDebt = marking || dusty || spray ? puffDebt + dt * (R.lite ? 34 : 120) : haze ? puffDebt + dt * (R.lite ? 7 : 22) : 0;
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
          const p = puffs[puffAt], tone = marking || spray ? smokeColor : dustColor;
          p.life = p.span = 0.7 + Math.random() * 0.6; p.size = 0.9; p.grow = dusty ? 3 : 2.4; p.strength = spray ? 0.04 + 0.07 * Math.min(1, state.speed / 600) : dusty ? 0.3 : marking ? 0.15 : 0.07;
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
      car.tail.emissiveIntensity = state.braking ? 6 : world.theme.lightsOn ? 3 : 1.6;
      car.head.emissiveIntensity = world.theme.lamps ? 5 : world.theme.lightsOn ? 3 : 1.4;
      for (const flame of car.flames) {
        flame.visible = state.boosting;
        flame.scale.set(1, 1.0 + Math.random() * 0.7, 1);
      }
    }

    // ---------- Cameras ----------
    const cam = { ready: false, yaw: 0, fov: 60, orbitYaw: 0, orbitPitch: 0, released: 0, spin: 0.9, zoom: 1, zoomed: 1 };
    const eye = new T.Vector3(), look = new T.Vector3();
    function drag(dx, dy) {
      cam.orbitYaw -= dx * 0.006;
      cam.orbitPitch = Math.max(-0.5, Math.min(1.1, cam.orbitPitch + dy * 0.005));
      cam.released = 0;
    }

    // Garage zoom: by > 1 moves away from the car, by < 1 moves closer.
    function zoom(by) { cam.zoom = Math.max(0.55, Math.min(2.6, cam.zoom * by)); }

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

    // The garage: circle the car inside whatever part of the screen the menu leaves free.
    const stage = { x: 0, y: 0, d: 8 };
    function renderGarage({ slot, calm, dragging }, dt) {
      const live = Math.min(dt, 0.1), show = garage.update(live, aero.on, calm), H = innerHeight;
      watchSpeed(dt); resize();
      if (!calm && !dragging) cam.spin += live * (aero.on ? 0.1 : 0.2);
      const fov = 34, focal = 0.5 / Math.tan(fov * Math.PI / 360), width = car.length * 1.24 + (aero.on ? 1.2 : 0);
      const goal = { x: slot.left + slot.width / 2, y: slot.top + slot.height * 0.54, d: Math.max(5.5, focal * H * Math.max(width / slot.width, 2.35 / slot.height)) };
      cam.zoomed += (cam.zoom - cam.zoomed) * (calm ? 1 : 1 - Math.exp(-12 * live));
      const k = cam.ready && !calm ? 1 - Math.exp(-5 * live) : 1; cam.ready = true;
      for (const n of ['x', 'y', 'd']) stage[n] += (goal[n] - stage[n]) * k;
      const a = cam.spin + cam.orbitYaw - (1 - show.arrive) * 0.35, p = Math.max(0.03, 0.17 + cam.orbitPitch), d = Math.max(3.9, stage.d * cam.zoomed) * (1.12 - 0.12 * show.arrive);
      garage.surround(d);
      eye.set(Math.cos(a) * Math.cos(p) * d, 0.55 + Math.sin(p) * d, Math.sin(a) * Math.cos(p) * d); look.set(0, 0.58, 0);
      camera.up.set(0, 1, 0); camera.position.copy(eye); camera.lookAt(look); camera.fov = fov; camera.aspect = innerWidth / H;
      camera.setViewOffset(innerWidth, H, innerWidth / 2 - stage.x, H / 2 - stage.y, innerWidth, H); camera.updateProjectionMatrix();
      car.root.visible = true; car.flames.forEach((f) => { f.visible = false; });
      car.tail.emissiveIntensity = 1.8; car.head.emissiveIntensity = 0.4 + 1.6 * show.arrive;
      aero.update(live, renderer.domElement.height * focal);
      wetPass.enabled = false; speedPass.uniforms.amount.value = 0;
      bloom.strength = 0.07; // white paint would glow under the studio lights
      draw(live);
    }

    // state: car position and motion, plus { racing, paused, camera, countdown, lookBack, dragging, calm }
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
      if (state.rivals) poseRivals(state.rivals, live);
      if (guide) guide.visible = state.racing && !state.finished && state.showLine;
      lineLook.carS.value = state.s; lineLook.speed.value = Math.max(state.speed, 0);
      speckLook.time.value += live; speckLook.eye.value.copy(camera.position);
      bloom.strength = 0.26;
      wetPass.enabled = world.theme.rain && !!LEVELS[level].wet;
      if (wetPass.enabled) {
        camera.updateMatrixWorld(); const w = wetPass.uniforms;
        w.proj.value.copy(camera.projectionMatrix); w.unproj.value.copy(camera.projectionMatrixInverse); w.toWorld.value.copy(camera.matrixWorld);
        w.up.value.set(0, 1, 0).transformDirection(camera.matrixWorldInverse); w.time.value = speckLook.time.value % 100;
      }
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
      draw(live);
    }

    // Still picture of a car for its menu card.
    function thumbnail(spec, out, paint) {
      const room = new T.Scene(), model = R.buildCar3d(spec, paint), cam2 = new T.PerspectiveCamera(13, out.width / out.height, 0.1, 50);
      const key = new T.DirectionalLight('#fff', 3); key.position.set(3, 6, 4);
      room.add(model.root, key, new T.HemisphereLight('#fff', '#8893a8', 1.6)); room.environment = garage.env;
      cam2.position.set(7.4, 3.1, 7.4); cam2.lookAt(0, 0.55, 0);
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

    return { setTrack, setCar, setPaint, setGhost, setRivals, setLine, setAero, enter, render, renderGarage, reset, drag, zoom, resetZoom: () => { cam.zoom = 1; }, thumbnail, info: () => ({ level, world, garage, wet: wetPass.enabled, calls: renderer.info.render.calls, camera }) };
  }

  R.createView = createView;
})(globalThis.RushIT = globalThis.RushIT || {});
