// Where multiplayer rooms live when the game is on a website that only serves files, such as GitHub Pages.
(function (R) {
  R.ROOM_SERVER = 'https://rushit-rooms.onrender.com'; // README: "Playing over the internet"
  R.SHARED_RECORDS = false; // on hold. README: "Track records" says what to set up before switching this on

  // The address to connect to, or null if there is none. Played through npm start, the game uses that computer.
  R.roomServer = function (page, server = R.ROOM_SERVER) {
    if (!/^https?:$/.test(page.protocol)) return null;
    const socket = (u) => `${u.protocol === 'https:' ? 'wss' : 'ws'}://${u.host}/play`;
    if (/^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(page.hostname)) return { url: socket(page), remote: false };
    if (server) { const u = new URL(server); return { url: socket(u), remote: u.host !== page.host, wake: u.origin }; }
    return /\.github\.io$/.test(page.hostname) ? null : { url: socket(page), remote: false };
  };
})(globalThis.RushIT = globalThis.RushIT || {});
