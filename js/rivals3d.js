// Other players' cars: simpler builds of the same models, with a name above each.
(function (R) {
  const T = THREE;

  function nameTag(name, color) {
    const c = document.createElement('canvas'), x = c.getContext('2d'), font = '700 40px Bahnschrift, "Arial Narrow", sans-serif';
    x.font = font; const w = Math.ceil(x.measureText(name).width) + 62; c.width = w; c.height = 60;
    x.fillStyle = '#0b0c0fd0'; x.beginPath(); x.roundRect(0, 0, w, 60, 14); x.fill();
    x.fillStyle = color; x.beginPath(); x.arc(28, 30, 11, 0, 7); x.fill(); x.lineWidth = 3; x.strokeStyle = '#ffffff90'; x.stroke();
    x.font = font; x.fillStyle = '#d8dade'; x.textBaseline = 'middle'; x.fillText(name, 48, 32);
    const map = new T.CanvasTexture(c); map.colorSpace = T.SRGBColorSpace;
    const tag = new T.Sprite(new T.SpriteMaterial({ map, sizeAttenuation: false, depthTest: false, transparent: true, fog: false, toneMapped: false }));
    const h = 0.036; tag.scale.set(h * w / 60, h, 1); tag.position.y = 2.1; tag.renderOrder = 9;
    return tag;
  }

  // Joins meshes into at most two, shiny and dull, with their colours in the corners: many small draws become few.
  // Positions are kept relative to the frame object.
  function join(meshes, frame, colorOf) {
    const back = frame.matrixWorld.clone().invert(), piles = [[], []];
    for (const o of meshes) {
      const g = (o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone()).applyMatrix4(back.clone().multiply(o.matrixWorld)), m = o.material;
      piles[m.metalness > 0.4 || m.roughness < 0.45 ? 0 : 1].push([g, colorOf(m)]);
    }
    return piles.map((list, dull) => {
      const n = list.reduce((t, [g]) => t + g.attributes.position.count, 0), pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3); let at = 0;
      for (const [g, c] of list) { const k = g.attributes.position.count; pos.set(g.attributes.position.array, at * 3); nor.set(g.attributes.normal.array, at * 3); for (let j = 0; j < k; j++) col.set([c.r, c.g, c.b], (at + j) * 3); at += k; g.dispose(); }
      const g = new T.BufferGeometry(); for (const [name, a] of [['position', pos], ['normal', nor], ['color', col]]) g.setAttribute(name, new T.BufferAttribute(a, 3));
      const look = { vertexColors: true, side: T.DoubleSide };
      const m = new T.Mesh(g, dull ? (R.lite ? new T.MeshLambertMaterial(look) : new T.MeshStandardMaterial({ ...look, roughness: 0.8 })) : new T.MeshStandardMaterial({ ...look, metalness: 0.45, roughness: 0.3 }));
      m.castShadow = true; return m;
    }).filter((m) => m.geometry.attributes.position.count);
  }

  // The player's headlights are strong enough to turn a car just ahead pure white. Bright light is eased off instead.
  function softLight(m) {
    m.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `float top = max(outgoingLight.r, max(outgoingLight.g, outgoingLight.b));
        if (top > 0.5) outgoingLight *= (0.5 + 0.4 * (1.0 - exp(-(top - 0.5) * 0.4))) / top;
        #include <opaque_fragment>`);
    };
  }

  function buildRival(spec, paint, name) {
    const lite = R.lite; let car;
    R.lite = true; try { car = R.buildCar3d(spec, paint); } finally { R.lite = lite; } // 5 more cars at full detail would be too many
    const root = new T.Group(), old = car.root, lights = [], spinning = new Set(), all = [], solids = [], wheels = [];
    car.flames.forEach((f) => { f.removeFromParent(); f.geometry.dispose(); });
    old.updateMatrixWorld(true);
    const colorOf = (m) => (m === car.tail ? new T.Color('#c01018') : m === car.head ? new T.Color('#eef4ff') : m.color);
    if (!lite) { // wheels turn and lamps shine; phones leave both in the one shape
      for (const w of car.wheels) {
        const own = []; w.spin.traverse((o) => { if (o.isMesh) { own.push(o); spinning.add(o); } });
        const hub = new T.Group(), spin = new T.Group(); old.matrixWorld.clone().invert().multiply(w.hub.matrixWorld).decompose(hub.position, hub.quaternion, hub.scale);
        w.hub.updateWorldMatrix(true, false); spin.position.copy(w.spin.position); spin.quaternion.copy(w.spin.quaternion); spin.scale.copy(w.spin.scale);
        spin.add(...join(own, w.spin, colorOf)); hub.add(spin); root.add(hub); wheels.push({ ...w, hub, spin });
      }
    }
    old.traverse((o) => {
      if (!o.isMesh || o === car.shade || spinning.has(o)) return;
      if (!lite && (o.material === car.tail || o.material === car.head)) { const m = new T.Mesh(o.geometry.clone().applyMatrix4(o.matrixWorld), o.material.clone()); m.userData.lamp = o.material === car.tail ? 'tail' : 'head'; lights.push(m); } else all.push(o);
    });
    root.add(...join(all, old, colorOf), ...lights);
    const lamp = (which) => lights.find((l) => l.userData.lamp === which)?.material || null;
    // forceSinglePass: otherwise two-sided see-through materials are prepared again, twice, every frame
    root.traverse((o) => { if (o.isMesh) { o.material.transparent = true; o.material.forceSinglePass = true; solids.push(o.material); if (!lights.includes(o)) softLight(o.material); } });
    car.shade.removeFromParent(); R.disposeTree(old); root.add(car.shade);
    car = { ...car, root, wheels, tail: lamp('tail'), head: lamp('head') };
    const tag = nameTag(name, paint.body || spec.paint.body); car.root.add(tag);
    let shown = 1;
    return { ...car, tag,
      fade(to, dt) { // 1 solid, 0 gone
        shown += (to - shown) * (1 - Math.exp(-7 * dt)); if (Math.abs(to - shown) < 0.01) shown = to;
        for (const m of solids) m.opacity = shown;
        car.root.visible = shown > 0.02;
      } };
  }

  R.buildRival = buildRival;
})(globalThis.RushIT = globalThis.RushIT || {});
