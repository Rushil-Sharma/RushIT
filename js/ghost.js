// Records laps and plays back the driver's best one as a ghost car.
(function (R) {
  const EVERY = 50; // ms between samples
  const PREFIX = 'rushit.ghost.v1.';

  // Samples are stored flat as whole numbers: x*10, y*10, angle*1000, progress.
  function createRecorder() {
    let data = [], next = 0, far = -Infinity;
    return {
      restart() { data = []; next = 0; far = -Infinity; },
      add(ms, car, progress = car.near.s) {
        if (ms < next) return;
        next = (data.length / 4 + 1) * EVERY;
        far = Math.max(far, progress); // reversing must not make progress run backwards
        data.push(Math.round(car.x * 10), Math.round(car.y * 10), Math.round(car.angle * 1000), Math.round(far));
      },
      finish: (ms, car, paint) => ({ ms, car, paint, data }),
    };
  }

  function createGhostStore(storage) {
    const memory = {};
    const key = (track, name) => `${PREFIX}${track}.${name}`;
    return {
      load(track, name) {
        const k = key(track, name);
        if (memory[k]) return memory[k];
        try {
          const g = JSON.parse(storage.getItem(k));
          if (g && Number.isFinite(g.ms) && Array.isArray(g.data) && g.data.length >= 8 && R.CARS.some((c) => c.id === g.car)) return g;
        } catch { /* damaged or blocked: no ghost */ }
        return null;
      },
      // Keeps the lap only if it beats the stored one.
      save(track, name, ghost) {
        const old = this.load(track, name);
        if (old && old.ms <= ghost.ms) return false;
        const k = key(track, name);
        memory[k] = ghost;
        try { storage.setItem(k, JSON.stringify(ghost)); } catch { /* storage full: lasts until the page closes */ }
        return true;
      },
    };
  }

  // Where the ghost is at a time into the lap, or null once its lap is over.
  function ghostAt(ghost, ms) {
    const d = ghost.data, u = ms / EVERY, i = Math.floor(u), f = u - i;
    if (ms < 0 || (i + 1) * 4 >= d.length) return null;
    const mix = (k) => d[i * 4 + k] + (d[i * 4 + 4 + k] - d[i * 4 + k]) * f;
    return { x: mix(0) / 10, y: mix(1) / 10, angle: mix(2) / 1000 };
  }

  // How long into its lap the ghost reached this progress.
  function ghostTimeAt(ghost, s) {
    const d = ghost.data;
    let lo = 0, hi = d.length / 4 - 1;
    if (s >= d[hi * 4 + 3]) return Math.min(ghost.ms, hi * EVERY);
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (d[m * 4 + 3] <= s) lo = m; else hi = m; }
    const a = d[lo * 4 + 3], b = d[hi * 4 + 3];
    return (lo + Math.max(0, Math.min(1, (s - a) / (b - a || 1)))) * EVERY;
  }

  Object.assign(R, { createRecorder, createGhostStore, ghostAt, ghostTimeAt });
})(globalThis.RushIT = globalThis.RushIT || {});
