// Per-track top ten, kept in the browser. Holds each driver's best lap per car.
(function (R) {
  const KEY = 'rushit.leaderboard.v1';
  const SIZE = 10;

  function createLeaderboard(storage) {
    let boards = {};
    try {
      const saved = JSON.parse(storage.getItem(KEY));
      if (saved && typeof saved === 'object') boards = saved;
    } catch { /* unreadable or blocked storage: start empty */ }

    const list = (trackId) => {
      const rows = Array.isArray(boards[trackId]) ? boards[trackId] : [];
      return rows.filter((r) => r && Number.isFinite(r.ms));
    };

    // Returns the 1-based position this lap earned, or null if it changed nothing.
    function add(trackId, entry) {
      const same = (r) => r.name === entry.name && r.car === entry.car;
      const old = list(trackId).find(same);
      if (old && old.ms <= entry.ms) return null;
      const rows = list(trackId).filter((r) => !same(r));
      rows.push(entry);
      rows.sort((a, b) => a.ms - b.ms);
      boards[trackId] = rows.slice(0, SIZE);
      try { storage.setItem(KEY, JSON.stringify(boards)); } catch { /* keep in memory */ }
      const at = boards[trackId].indexOf(entry);
      return at < 0 ? null : at + 1;
    }
    return { list, add };
  }

  R.createLeaderboard = createLeaderboard;
})(globalThis.RushIT = globalThis.RushIT || {});
