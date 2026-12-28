// Time of day and weather: what they do to the look of a track and to the car.
(function (R) {
  R.TIMES = [['day', 'Day'], ['night', 'Night']];
  R.WEATHERS = [['clear', 'Clear'], ['rain', 'Rainy']];

  const mix = (a, b, t) => { // blend two #rrggbb colours
    const p = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)), x = p(a), y = p(b);
    return '#' + x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join('');
  };

  // The track's theme with this sky, light and fog filled in.
  function lookFor(theme, { time, weather }) {
    const night = time === 'night', rain = weather === 'rain';
    const look = { ...theme, ...(night ? theme.night : theme.day), lamps: night, rain, lightsOn: night || rain };
    if (!rain) return look;
    return { ...look,
      skyTop: mix(look.skyTop, night ? '#0a0e16' : '#56616c', 0.8),
      horizon: mix(look.horizon, night ? '#1d2532' : '#8b959d', 0.75),
      sun: mix(look.sun, '#c5d0da', 0.7),
      light: look.light * (night ? 0.45 : 0.28), ambient: look.ambient * (night ? 1 : 1.35),
      fog: night ? [30, 420] : [50, 560] };
  }

  // The same car on a wet road: less grip, longer braking, slower to turn in,
  // wheels spin a little under power. Everything that reads a spec adapts.
  const inRain = (spec) => ({ ...spec, wet: true, grip: spec.grip * 0.66, brake: spec.brake * 0.66,
    turn: spec.turn * 0.9, accel: spec.accel * 0.92 });
  const specFor = (spec, { weather }) => (weather === 'rain' ? inRain(spec) : spec);

  // Laps that are not comparable are kept apart: wet and dry, and with nitro ("grid") or without ("plain").
  // Older saved laps had a flying start and stay under their old key.
  const recordKey = (def, { weather }) => `${R.trackKey(def)}-${R.NITRO_ON ? 'grid' : 'plain'}` + (weather === 'rain' ? '-wet' : '');

  Object.assign(R, { lookFor, specFor, recordKey });
})(globalThis.RushIT = globalThis.RushIT || {});
