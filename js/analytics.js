// Anonymous play counts through GoatCounter (the script at the end of index.html). No names, codes or lap times are
// sent and nobody gets an ID: "first race ever" and "first race today" are notes kept in the player's own browser.
// GoatCounter ignores localhost and home networks. To leave out your own device, open the site once with
// #toggle-goatcounter at the end of the address.
(function (R) {
  const KEY = 'rushit.played.v1', GAP = 500; // ms between messages, to be gentle on a free service

  function createAnalytics({ storage, script = document.querySelector('script[data-goatcounter]'), counter = () => globalThis.goatcounter, today = () => new Date().toDateString(), later = setTimeout }) {
    const sent = new Set(), queue = []; let busy = false, blocked = !script;
    script?.addEventListener('error', () => { blocked = true; queue.length = 0; }); // an ad blocker, usually
    script?.addEventListener('load', next);
    function next() {
      if (busy || !queue.length || !counter()?.count) return; // not loaded yet: 'load' calls again
      const e = queue.shift(); busy = true;
      try { if (!counter().filter()) counter().count({ path: e.path, title: e.title, event: true }); } catch { /* never disturbs the game */ }
      later(() => { busy = false; next(); }, GAP);
    }
    function tell(path, title) { if (blocked || sent.has(path)) return; sent.add(path); queue.push({ path, title }); next(); } // once per visit each
    return {
      race({ track, car, multi, phone }) {
        let last = null; try { last = storage.getItem(KEY); storage.setItem(KEY, today()); } catch { last = today(); /* no storage: we cannot tell, so do not guess */ }
        if (!last) tell('first-race', 'First race ever');
        if (last !== today()) tell('race-today', 'First race of the day');
        if (multi) tell('multiplayer-race', 'Multiplayer race started');
        tell(`track-${track.id}`, `Track: ${track.name}`); tell(`car-${car.id}`, `Car: ${car.name}`);
        tell(phone ? 'on-phone' : 'on-computer', phone ? 'Raced on a phone or tablet' : 'Raced on a computer');
      },
      lap() { tell('lap', 'Finished a lap'); },
    };
  }
  R.createAnalytics = createAnalytics;
})(globalThis.RushIT = globalThis.RushIT || {});
