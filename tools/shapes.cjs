// Lets the car models be built outside a browser, for tools and tests.
const vm = require('node:vm'), fs = require('node:fs'), path = require('node:path');
const canvas = () => ({ getContext: () => ({ createRadialGradient: () => ({ addColorStop() {} }), fillRect() {} }) });
globalThis.document ??= { createElement: canvas, createElementNS: canvas };
vm.runInThisContext(fs.readFileSync(path.join(__dirname, '../vendor/three.js'), 'utf8'));
for (const f of ['data', 'car3d', 'aero']) require(`../js/${f}.js`);
const R = module.exports = globalThis.RushIT;
R.shapeKey = ({ length, width, shape }) => { // changes when a car's shape does
  let h = 7; for (const c of JSON.stringify([length, width, shape])) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h.toString(36);
};
