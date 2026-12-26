// Works out how much drag and wake each car makes, for the comparison bars in the wind tunnel.
// Writes js/airdata.js. Run "npm run aero" after adding a car or changing a shape; it takes a few minutes.
const { spawn } = require('node:child_process'), fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const ids = process.argv.slice(2);
if (ids.length) {
  const R = require('./shapes.cjs');
  for (const id of ids) {
    const spec = R.CARS.find((c) => c.id === id), car = R.buildCar3d(spec), flow = R.createAirflow(R.solidShape(R.airModel(car).tris), { h: 0.1, wings: car.wings });
    const steps = Math.round(13 / flow.DT); let drag = 0, n = 0;
    for (let i = 0; i < steps; i++) { flow.step(); if (i > steps * 0.45) { drag += flow.forces().cd; n++; } }
    const area = flow.forces().area;
    console.log(JSON.stringify({ id, drag: +(drag / n * area).toFixed(3), wake: +flow.wakeVolume().toFixed(2), area: +area.toFixed(2), shape: R.shapeKey(spec) }));
  }
} else {
  const cars = require('./shapes.cjs').CARS.map((c) => c.id), out = {}, jobs = Math.max(1, Math.min(8, os.cpus().length >> 1));
  const next = () => {
    const id = cars.shift(); if (!id) return;
    const p = spawn(process.execPath, [__filename, id], { stdio: ['ignore', 'pipe', 'inherit'] }); let text = '';
    p.stdout.on('data', (d) => { text += d; });
    p.on('exit', (code) => { if (code) { process.exitCode = 1; return; } const r = JSON.parse(text); out[r.id] = r; console.log(text.trim()); next(); });
  };
  for (let i = 0; i < jobs; i++) next();
  process.on('exit', (code) => {
    if (code) return;
    const rows = require('./shapes.cjs').CARS.map(({ id }) => { const { drag, wake, area, shape } = out[id]; return `  ${id}: { drag: ${drag}, wake: ${wake}, area: ${area}, shape: '${shape}' },\n`; }).join('');
    fs.writeFileSync(path.join(__dirname, '../js/airdata.js'), `// Written by "npm run aero". Simulated drag area (m2), size of the wake (m3) and frontal area (m2).
// Good for comparing the cars with each other, not as real-world figures: see the top of aero.js.
(globalThis.RushIT = globalThis.RushIT || {}).AIR = {\n${rows}};\n`);
  });
}
