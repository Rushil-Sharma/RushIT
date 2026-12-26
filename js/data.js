// Cars and tracks. To add one, append an entry here; menus and tests pick it up.
(function (R) {
  // Distances are in units of 10 cm, speeds in units/s. The HUD shows speed * KMH as km/h.
  R.KMH = 0.36;

  // Paintable parts, in menu order.
  R.PARTS = [['body', 'Body'], ['roof', 'Roof'], ['stripe', 'Stripe'], ['rims', 'Rims'], ['spoiler', 'Spoiler'], ['calipers', 'Brakes']];

  // turn: how fast the car rotates (rad/s). grip: how quickly sideways slide dies out.
  // offroad: how much loose ground hurts (1 = normal). engine: pitch and roughness of its sound.
  // shape: cabin start/end along the body (-0.5 rear, 0.5 front); heights in metres.
  R.CARS = [
    { id: 'pilot', name: 'Pilot', blurb: 'Even at everything. Start here.', length: 50, width: 25,
      topSpeed: 660, accel: 340, brake: 640, turn: 2.75, grip: 6.6, offroad: 1, engine: { pitch: 1, growl: 0.5 },
      paint: { body: '#e5383b', roof: '#15171c', stripe: '#ffffff', rims: '#d5d9e0', spoiler: '#15171c', calipers: '#ffcb1f' },
      shape: { cabin: [-0.30, 0.20], roof: 1.17, nose: 0.66, wing: 0.16 } },
    { id: 'jackrabbit', name: 'Jackrabbit', blurb: 'Fires out of corners. Low top end.', length: 44, width: 25,
      topSpeed: 610, accel: 470, brake: 600, turn: 2.7, grip: 6.2, offroad: 0.9, engine: { pitch: 1.15, growl: 0.35 },
      paint: { body: '#ff9f1c', roof: '#2b2d42', stripe: '#2b2d42', rims: '#2f323c', spoiler: '#2b2d42', calipers: '#e5383b' },
      shape: { cabin: [-0.46, 0.22], roof: 1.36, nose: 0.78, wing: 0 } },
    { id: 'longhaul', name: 'Longhaul', blurb: 'Huge top speed. Brake early.', length: 58, width: 27,
      topSpeed: 780, accel: 340, brake: 540, turn: 2.45, grip: 5.6, offroad: 1, engine: { pitch: 0.85, growl: 0.55 },
      paint: { body: '#5f4bb6', roof: '#5f4bb6', stripe: '#5f4bb6', rims: '#ffd23f', spoiler: '#ffd23f', calipers: '#ffd23f' },
      shape: { cabin: [-0.36, 0.10], roof: 1.2, nose: 0.74, wing: 0.05 } },
    { id: 'needle', name: 'Needle', blurb: 'Sticks to the road and stops on a coin.', length: 48, width: 23,
      topSpeed: 620, accel: 325, brake: 800, turn: 3.2, grip: 8.6, offroad: 1.1, engine: { pitch: 1.25, growl: 0.3 },
      paint: { body: '#12a594', roof: '#0d1f24', stripe: '#ffffff', rims: '#ffffff', spoiler: '#ffffff', calipers: '#ff6b35' },
      shape: { cabin: [-0.20, 0.27], roof: 1.06, nose: 0.52, wing: 0.42 } },
    { id: 'brawler', name: 'Brawler', blurb: 'Muscle car. All shove, heavy in bends.', length: 55, width: 28,
      topSpeed: 725, accel: 450, brake: 520, turn: 2.4, grip: 5.2, offroad: 0.9, engine: { pitch: 0.7, growl: 0.9 },
      paint: { body: '#1f4fa3', roof: '#1f4fa3', stripe: '#f4f4f0', rims: '#aeb4bf', spoiler: '#1f4fa3', calipers: '#e5383b' },
      shape: { cabin: [-0.38, 0.08], roof: 1.32, nose: 0.86, wing: 0.05, deck: 0.96, scoop: true, square: true } },
    { id: 'slipstream', name: 'Slipstream', blurb: 'Open-wheel racer. Hates leaving the road.', length: 56, width: 24,
      topSpeed: 705, accel: 290, brake: 760, turn: 2.95, grip: 8.2, offroad: 2, engine: { pitch: 1.7, growl: 0.2 },
      paint: { body: '#f2f3f5', roof: '#15171c', stripe: '#e5383b', rims: '#23262e', spoiler: '#e5383b', calipers: '#ffcb1f' },
      shape: { formula: true } },
    { id: 'dune', name: 'Dune', blurb: 'Rally truck. Barely slows off the road.', length: 47, width: 26,
      topSpeed: 630, accel: 385, brake: 620, turn: 2.8, grip: 6.3, offroad: 0.3, engine: { pitch: 0.8, growl: 0.7 },
      paint: { body: '#c9a227', roof: '#f4f4f0', stripe: '#1c2538', rims: '#1c2538', spoiler: '#1c2538', calipers: '#e5383b' },
      shape: { cabin: [-0.47, 0.18], roof: 1.72, nose: 1.02, wing: 0, deck: 1.14, ride: 0.17, wheel: 0.44, rally: true } },
    { id: 'heritage', name: 'Heritage', blurb: 'Sixties coupe. Loves going sideways.', length: 45, width: 23,
      topSpeed: 645, accel: 375, brake: 560, turn: 3.3, grip: 4.8, offroad: 1, engine: { pitch: 0.95, growl: 0.75 },
      paint: { body: '#2d5a3d', roof: '#2d5a3d', stripe: '#f1e3b5', rims: '#e3e5ea', spoiler: '#2d5a3d', calipers: '#8a8f99' },
      shape: { cabin: [-0.36, 0.10], roof: 1.2, nose: 0.7, wing: 0, retro: true } },
  ];

  // corners: [x, y, radius]. The road runs straight between corners and rounds
  // each one with that radius. Start line sits midway along the first straight.
  // Raise layout whenever the corners change: old lap times and ghosts no longer compare.
  R.trackKey = (def) => `${def.id}-${def.layout}`;
  R.TRACKS = [
    { id: 'meadow', layout: 2, name: 'Meadow Ring', difficulty: 'Easy',
      blurb: 'Wide road, long sweeping bends.', width: 210,
      theme: { ground: '#58913f', runoff: '#86a857', detail: '#2f5a27', road: '#3d4046', cliff: '#7d7a68',
               scenery: 'tree', hills: 3.2, mountains: 60, sunAngle: -0.9,
               day: { skyTop: '#1a66cc', horizon: '#c9e2f2', sun: '#ffdf9f', sunHeight: 0.42, light: 3.6, ambient: 0.75, fog: [160, 1100] },
               night: { skyTop: '#050c22', horizon: '#2a3b63', sun: '#b7c8f6', sunHeight: 0.5, light: 0.8, ambient: 0.32, fog: [70, 720] } },
      corners: [[700, 700, 480], [5200, 700, 520], [6200, 2100, 480], [8600, 2000, 520], [9000, 4600, 560],
                [6800, 5300, 480], [5600, 4000, 450], [3900, 4100, 450], [3000, 5600, 520], [700, 5300, 480],
                [1500, 3000, 500]] },
    { id: 'canyon', layout: 2, name: 'Canyon Run', difficulty: 'Medium',
      blurb: 'Tighter bends that reward good braking.', width: 165,
      theme: { ground: '#b4602f', runoff: '#cf8a4e', detail: '#7c3a1c', road: '#423a3c', cliff: '#99451f',
               scenery: 'rock', hills: 4.2, mountains: 95, sunAngle: 0.35,
               day: { skyTop: '#33408f', horizon: '#ff9a52', sun: '#ffab5c', sunHeight: 0.24, light: 4.2, ambient: 0.7, fog: [140, 1000] },
               night: { skyTop: '#0c0a26', horizon: '#54355a', sun: '#cbbdf0', sunHeight: 0.42, light: 0.85, ambient: 0.34, fog: [70, 720] } },
      corners: [[600, 600, 300], [4300, 600, 260], [4900, 1900, 240], [6300, 1700, 230], [6900, 500, 240],
                [9000, 700, 300], [9300, 3100, 280], [7700, 3300, 220], [7500, 4700, 230], [9200, 5300, 260],
                [8800, 6900, 300], [6100, 6800, 260], [5700, 5300, 220], [4400, 3300, 240], [3200, 3500, 220],
                [3000, 5200, 230], [4000, 6700, 240], [2000, 7000, 260], [700, 5700, 260], [1500, 3600, 260],
                [500, 2400, 280]] },
    { id: 'frost', layout: 2, name: 'Frostbite Pass', difficulty: 'Hard',
      blurb: 'Narrow, with hairpins back to back.', width: 130,
      theme: { ground: '#c3d4e8', runoff: '#dfeaf6', detail: '#93aac8', road: '#333a48', cliff: '#5b6b86',
               scenery: 'pine', hills: 3.6, mountains: 150, sunAngle: 2.3,
               day: { skyTop: '#2b6cc4', horizon: '#dbe9f7', sun: '#fff0d6', sunHeight: 0.36, light: 2.7, ambient: 0.6, fog: [140, 1000] },
               night: { skyTop: '#0b1640', horizon: '#7d8fd0', sun: '#c9d4ff', sunHeight: 0.38, light: 1.5, ambient: 0.5, fog: [90, 800] } },
      corners: [[500, 500, 220], [4200, 500, 170], [4700, 1500, 140], [3600, 1900, 135], [3700, 2800, 130],
                [5600, 2600, 140], [5900, 700, 160], [7900, 500, 200], [8300, 1700, 150], [6900, 2100, 130],
                [7000, 3100, 130], [8600, 3000, 150], [9000, 4700, 180], [7600, 5000, 140], [7300, 4100, 130],
                [6100, 4000, 130], [5900, 5300, 140], [7000, 6200, 150], [8700, 6000, 170], [8900, 7300, 180],
                [6200, 7300, 170], [4900, 6300, 150], [4700, 4200, 130], [3500, 4100, 130], [3400, 6900, 150],
                [2300, 7100, 140], [2200, 3900, 130], [1300, 3800, 130], [1400, 6900, 140], [500, 6900, 140],
                [500, 3600, 200], [900, 2600, 200], [500, 1700, 200]] },
  ];
})(globalThis.RushIT = globalThis.RushIT || {});
