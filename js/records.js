// The shared record for each track: the fastest lap by anyone, kept on the server. The last known ones are kept
// here too, so they show at once while a sleeping server wakes up.
(function (R) {
  const KEY = 'rushit.records.v1';

  // server: from R.roomServer, or null when playing from a file; board: this device's laps; onChange(): something new to show
  function createRecords({ storage, server, board, onChange, get = (...a) => fetch(...a), later = setTimeout }) {
    let all = null, turn = Promise.resolve(), retry = null; const refused = new Set();
    const base = server?.url.replace(/^ws/, 'http').replace(/\/play$/, '');
    if (server) try { const saved = JSON.parse(storage.getItem(KEY)); if (saved && typeof saved === 'object') all = saved; } catch { /* start empty */ }
    function keep(next) { all = next; try { storage.setItem(KEY, JSON.stringify(all)); } catch { /* shown for now */ } onChange(); }
    const best = (key) => { const r = all?.[key]; return r && Number.isFinite(r.ms) ? r : null; };

    // This device's best laps that beat the shared record, including any that could not be sent earlier.
    function waiting() {
      const out = [];
      for (const def of R.TRACKS) for (const weather of ['clear', 'rain']) {
        const key = R.recordKey(def, { weather }), lap = board.list(key)[0], car = lap && R.CARS.find((c) => c.name === lap.car);
        if (car && !refused.has(key + lap.ms) && !(best(key)?.ms <= lap.ms)) out.push({ key, track: def.id, weather, car: car.id, name: lap.name, ms: lap.ms });
      }
      return out;
    }
    // Fetches the records, then sends better laps. Resolves to the keys of records this device has just taken.
    const sync = () => (turn = turn.then(() => exchange(0))); // one after another, so a lap set meanwhile is not missed
    async function exchange(tries) {
      if (!server) return [];
      const won = [];
      try {
        const r = await get(`${base}/records`); if (!r.ok) throw new Error(r.status);
        keep(await r.json());
        for (const { key, ...lap } of waiting()) {
          const a = await get(`${base}/record`, { method: 'POST', body: JSON.stringify(lap) }); // sent as plain text: no extra round trip
          if (a.status === 422) { refused.add(key + lap.ms); continue; }
          if (!a.ok) throw new Error(a.status);
          const { won: mine, record } = await a.json(); if (mine) won.push(key);
          keep({ ...all, [key]: record });
        }
      } catch { // nothing is lost: the laps are still on the board
        if (!retry && tries < 5) retry = later(() => { retry = null; turn = turn.then(() => exchange(tries + 1)); }, 5000 * 2 ** tries);
      }
      return won;
    }
    return { best, sync, shared: !!server, ready: () => !!all };
  }
  R.createRecords = createRecords;
})(globalThis.RushIT = globalThis.RushIT || {});
