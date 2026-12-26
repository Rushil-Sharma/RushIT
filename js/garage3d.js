// The showroom: a dark studio with softbox lighting and a polished floor.
(function (R) {
  const T = THREE;

  function createGarage(pmrem) {
    const scene = new T.Scene(), dark = '#07080a';
    scene.background = new T.Color(dark); scene.fog = new T.Fog(dark, 11, 27);
    const glow = (w, h, d, x, y, z, color, power, parent) => {
      const m = new T.Mesh(new T.BoxGeometry(w, h, d), new T.MeshBasicMaterial({ color: new T.Color(color).multiplyScalar(power), fog: false }));
      m.position.set(x, y, z); parent.add(m); return m;
    };

    // What the paint reflects: long softboxes overhead and at the sides
    const room = new T.Scene(); room.background = new T.Color('#0b0d11');
    glow(9, 0.1, 1.3, 0, 5, 0, '#ffffff', 9, room); glow(9, 0.1, 0.5, 0, 4.4, 3.2, '#dfe8ff', 6, room); glow(9, 0.1, 0.5, 0, 4.4, -3.2, '#dfe8ff', 6, room);
    glow(0.1, 1.6, 7, 8, 1.8, 0, '#ffe2a0', 2.2, room); glow(10, 1.1, 0.1, 0, 1.7, 8, '#b9ccff', 1.6, room); glow(10, 1.1, 0.1, 0, 1.7, -8, '#b9ccff', 1.6, room);
    glow(40, 0.1, 40, 0, -1, 0, '#0a0b0d', 1, room);
    const env = pmrem.fromScene(room, 0.02); R.disposeTree(room);
    scene.environment = env.texture; scene.environmentIntensity = 0.85;

    const key = new T.DirectionalLight('#fff4e2', 2.2); key.position.set(3, 8, 4); key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048); if (R.lite) key.castShadow = false; key.shadow.radius = 6; key.shadow.normalBias = 0.03;
    Object.assign(key.shadow.camera, { left: -5, right: 5, top: 5, bottom: -5, near: 1, far: 16 });
    const rim = new T.DirectionalLight('#9db8ff', 0.9); rim.position.set(-6, 3, -5);
    const under = new T.DirectionalLight('#ffffff', 0.7); under.position.set(1, -5, 2); // lights the mirror image
    scene.add(key, rim, under);

    // Floor: see-through black over a mirror image of the car, which reads as polish
    const floor = new T.Mesh(new T.CircleGeometry(30, 64).rotateX(-Math.PI / 2),
      new T.MeshStandardMaterial({ color: '#0c0d10', roughness: 0.9, metalness: 0, transparent: true, opacity: 0.82, envMapIntensity: 0.35 }));
    floor.receiveShadow = true; floor.renderOrder = -1; scene.add(floor);
    const ring = (r, w, color, power) => {
      const m = new T.Mesh(new T.RingGeometry(r, r + w, 128).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ color: new T.Color(color).multiplyScalar(power) }));
      m.position.y = 0.004; scene.add(m); return m;
    };
    ring(3.75, 0.025, '#ffcb1f', 1.7); ring(3.95, 0.008, '#ffffff', 0.25);
    const fixtures = new T.Group(); scene.add(fixtures); // light tubes seen in the distance
    for (let i = 0; i < 14; i++) {
      const a = i / 14 * Math.PI * 2, m = glow(0.05, i % 2 ? 2.4 : 3.6, 0.05, Math.cos(a) * 15, i % 2 ? 1.6 : 2.2, Math.sin(a) * 15, i % 7 === 3 ? '#ffcb1f' : '#c8d4ea', i % 7 === 3 ? 1.1 : 0.4, fixtures);
      m.rotation.y = -a;
    }

    const mirror = new T.Group(); mirror.scale.y = -1; scene.add(mirror);
    let car = null, arrive = 1; const pairs = [];
    const base = { key: key.intensity, rim: rim.intensity, env: scene.environmentIntensity };

    function place(next) {
      car = next; arrive = 0; mirror.clear(); pairs.length = 0;
      car.root.position.set(0, 0, 0); car.root.rotation.set(0, 0, 0); car.body.rotation.set(0, 0, 0);
      car.wheels.forEach((w) => { if (w.front) w.hub.rotation.y = -0.32; });
      scene.add(car.root); car.root.updateMatrixWorld(true);
      car.root.traverse((o) => {
        if (!o.isMesh || o === car.shade || car.flames.includes(o)) return;
        const m = new T.Mesh(o.geometry, o.material); m.matrixAutoUpdate = false; m.matrix.copy(o.matrixWorld); mirror.add(m); pairs.push([o, m]);
      });
    }

    // Eases the lights up when a car arrives, and down for the wind tunnel.
    let tunnel = 0;
    function update(dt, aero, calm) {
      arrive = calm ? 1 : Math.min(1, arrive + dt * 1.9);
      tunnel += ((aero ? 1 : 0) - tunnel) * (1 - Math.exp(-5 * dt));
      const e = arrive * arrive * (3 - 2 * arrive), level = (0.12 + 0.88 * e) * (1 - tunnel * 0.45);
      key.intensity = base.key * level; rim.intensity = base.rim * level; scene.environmentIntensity = base.env * level;
      fixtures.visible = tunnel < 0.5;
      return { arrive: e, tunnel };
    }
    // Zooming out must not lose the car in the fog or put a light tube in front of it.
    function surround(distance) { scene.fog.near = Math.max(11, distance + 3); scene.fog.far = scene.fog.near + 16; fixtures.visible = fixtures.visible && distance < 13.5; }
    return { scene, env: env.texture, key, surround, place, update, get pairs() { return pairs; }, get car() { return car; } };
  }

  R.createGarage = createGarage;
})(globalThis.RushIT = globalThis.RushIT || {});
