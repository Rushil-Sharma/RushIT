// The airflow simulation, checked against simple shapes with published drag figures.
const test = require('node:test');
const assert = require('node:assert/strict');
const R = require('../tools/shapes.cjs');
require('../js/airdata.js');

const box = (x0, x1, y0, y1, z) => { // triangles of a box from -z to z
  const v = [x0, x1].flatMap((x) => [y0, y1].flatMap((y) => [-z, z].map((q) => [x, y, q]))), out = [];
  for (const [a, b, c, d] of [[0, 1, 3, 2], [4, 5, 7, 6], [0, 1, 5, 4], [2, 3, 7, 6], [0, 2, 6, 4], [1, 3, 7, 5]]) out.push(v[a], v[b], v[c], v[a], v[c], v[d]);
  return out.flat();
};
const flow = (tris, steps, opts) => { const a = R.createAirflow(R.solidShape(new Float32Array(tris)), opts); for (let i = 0; i < steps; i++) a.step(); return a; };

test('empty tunnel stays undisturbed', () => {
  const a = flow([], 20), v = a.velocity(0, 1, 0.5, {});
  assert.ok(Math.abs(v.x + 1) < 1e-3 && Math.abs(v.y) < 1e-3);
});

test('a block has high pressure in front, fast air over it and a slow wake; both sides match; no air is lost', () => {
  const a = flow(box(-2, 2, 0.2, 1.3, 0.9), 150), v = {};
  assert.ok(a.blocked(0, 1.29, 0) && !a.blocked(0, 1.9, 0));
  assert.ok(a.pressure(2.1, 0.8, 0) > 0.6, `front ${a.pressure(2.1, 0.8, 0)}`);
  assert.ok(a.pressure(1.8, 1.4, 0) < -0.2, `roof edge ${a.pressure(1.8, 1.4, 0)}`);
  assert.ok(-a.velocity(1, 2.2, 0, v).x > 1.05); assert.ok(-a.velocity(-2.5, 0.7, 0, v).x < 0.5);
  assert.ok(a.leak() < 0.02, `leak ${a.leak()}`);
  const left = a.velocity(0, 0.7, -1.3, {}), right = a.velocity(0, 0.7, 1.3, {});
  assert.ok(Math.abs(left.z + right.z) < 1e-6 && Math.abs(left.x - right.x) < 1e-6);
});

test('drag of a cube and an Ahmed car body is within a quarter of the published figure', (t) => {
  const measure = (shape) => {
    const a = R.createAirflow(shape, { h: 0.1 }), n = 450; let cd = 0, k = 0;
    for (let i = 0; i < n; i++) { a.step(); if (i > n / 2) { cd += a.forces().cd; k++; } }
    return cd / k;
  };
  const made = (x0, x1, y1, z1, area, solid) => ({ x0, x1, y1, z1, area, solid });
  const cube = measure(made(-0.5, 0.5, 3, 0.5, 1, (x, y, z) => Math.abs(x) < 0.5 && Math.abs(y - 2.5) < 0.5 && z < 0.5));
  // Ahmed body, four times life size, 25 degree slant
  const k = 4, L = 1.044 * k, H = 0.288 * k, W = 0.389 * k / 2, g = 0.05 * k, r = 0.1 * k, slant = 25 * Math.PI / 180, S = 0.222 * k * Math.cos(slant);
  const ahmed = measure(made(-L / 2, L / 2, g + H, W, 2 * W * H, (x, y, z) => {
    if (Math.abs(x) > L / 2 || y < g || y > g + H || z > W) return false;
    const dx = r - (L / 2 - x), dy = Math.max(0, g + r - y, y - (g + H - r)), dz = Math.max(0, z - (W - r));
    if (dx > 0 && Math.hypot(dx, dy, dz) > r && (dy > 0 || dz > 0)) return false;
    const back = x + L / 2; return !(back < S && y > g + H - (S - back) * Math.tan(slant));
  }));
  t.diagnostic(`cube ${cube.toFixed(2)} (published 1.05), Ahmed body ${ahmed.toFixed(3)} (published 0.285)`);
  assert.ok(Math.abs(cube / 1.05 - 1) < 0.25, `cube ${cube}`); assert.ok(Math.abs(ahmed / 0.285 - 1) < 0.25, `Ahmed ${ahmed}`);
});

test('the wind-tunnel job sends finite pictures of the right size and finishes', () => {
  const spec = R.CARS[0], car = R.buildCar3d(spec), m = R.airModel(car), draw = { lines: 38, points: 40, count: 60, length: 8 }, got = [];
  const work = R.airJob({ tris: m.tris, verts: m.verts, normals: m.normals, wings: car.wings, fine: false, draw }, (p) => got.push(p));
  while (work());
  const last = got.at(-1);
  assert.equal(last.progress, 1); assert.equal(last.pos.length, 38 * 40 * 6); assert.equal(last.cp.length, m.verts.length / 3); assert.equal(last.path.length, 60 * 8 * 3);
  for (const k of ['pos', 'dir', 'info', 'path', 'loss', 'cp']) assert.ok(last[k].every(Number.isFinite), k);
  assert.ok(Math.max(...last.loss) > 0.3, 'no wake found');
});

test('every car model builds in both graphics modes, and its drag figure is up to date', () => {
  for (const lite of [false, true]) {
    R.lite = lite;
    for (const spec of R.CARS) R.buildCar3d(spec).root.traverse((o) => { if (o.isMesh) assert.ok(o.geometry.attributes.position.array.every(Number.isFinite), spec.name); });
  }
  R.lite = false;
  for (const spec of R.CARS) assert.equal(R.AIR[spec.id]?.shape, R.shapeKey(spec), `${spec.name} changed shape: run npm run aero`);
});
