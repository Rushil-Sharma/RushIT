// Lap timing. A lap counts only if every sector was visited in order.
(function (R) {
  const SECTORS = 48;

  // fromGrid: the clock runs from the green light, with the car standing just before the line.
  // Otherwise it starts when the line is first crossed.
  function createLapTimer(trackLength, startS, fromGrid = false) {
    return { trackLength, prevS: startS, startedAt: fromGrid ? 0 : null, crossed: false, nextSector: 1, laps: [] };
  }

  // Call once per step with the car's progress and the race clock (ms) at the
  // start and end of the step. Returns null or { type: 'start'|'lap'|'cut', ms }.
  function updateLap(timer, s, t0, t1) {
    const L = timer.trackLength, prev = timer.prevS;
    timer.prevS = s;

    if (prev > L * 0.75 && s < L * 0.25) {
      // Work out the moment within the step at which the line was crossed.
      const crossedAt = t0 + (t1 - t0) * ((L - prev) / (L - prev + s || 1));
      const startedAt = timer.startedAt;
      const complete = timer.nextSector === SECTORS;
      timer.nextSector = 1;
      if (!timer.crossed) { timer.crossed = true; timer.startedAt ??= crossedAt; return { type: 'start' }; }
      timer.startedAt = crossedAt;
      if (!complete) return { type: 'cut' };
      const ms = Math.round(crossedAt - startedAt);
      timer.laps.push(ms);
      return { type: 'lap', ms };
    }
    if (timer.crossed && Math.floor(s / L * SECTORS) === timer.nextSector) timer.nextSector++;
    return null;
  }

  // Distance into the lap; negative while the car is still behind the line.
  const lapProgress = (timer, s) => (timer.nextSector > 1 || s < timer.trackLength / 2 ? s : s - timer.trackLength);

  const currentLapMs = (timer, now) => timer.startedAt === null ? 0 : now - timer.startedAt;

  function formatTime(ms) {
    ms = Math.round(ms);
    const pad = (n, w) => String(n).padStart(w, '0');
    return `${Math.floor(ms / 60000)}:${pad(Math.floor(ms / 1000) % 60, 2)}.${pad(ms % 1000, 3)}`;
  }

  Object.assign(R, { createLapTimer, updateLap, lapProgress, currentLapMs, formatTime });
})(globalThis.RushIT = globalThis.RushIT || {});
