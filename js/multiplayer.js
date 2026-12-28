// The Multiplayer section of the garage: making and joining rooms, and who is in them.
(function (R) {
  const $ = (id) => document.getElementById(id);
  const el = (tag, props, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };

  // me(): { name, car, paint }; setup(): { track, time, weather, laps }; race: { load, go, pos, out, standings, lost }
  function createMultiplayer({ me, setup, setLaps, open, setOpen, onRoom, race }) {
    const server = R.roomServer(location), possible = !!server;
    if (server?.remote) fetch(server.wake, { mode: 'no-cors' }).catch(() => {}); // free servers sleep: wake it before anyone opens this section
    let room = null, busy = false, sentMe = '', sentSetup = '', timer, looking = false, away = false, retry, rooms = null, shown = '';
    const net = R.createNet({ url: server?.url, on: {
      room(m) { const first = !room; busy = false; room = m; say(''); if (first) { sentMe = JSON.stringify(me()); sentSetup = JSON.stringify(m.setup); } draw(); onRoom(room); changed(); },
      list(m) { rooms = m.rooms; if (away) say(''); away = false; drawList(); },
      error(m) { busy = false; say(m.text); draw(); },
      lost(how) {
        busy = false; const was = room; room = null; rooms = null; away = !was; draw(); drawList();
        say(was ? 'The connection was lost. Join again with the same code.' : server.remote ? 'Waiting for the game server. It can take a minute to wake up.' : 'Could not reach the game server. Trying again…');
        clearTimeout(retry); if (looking) retry = setTimeout(browse, 4000);
        if (was) { $('room-code').value = was.code; onRoom(null); race.lost(); }
      },
      load: race.load, go: (m) => race.go(m, net.toLocal(m.at)), pos: race.pos, out: race.out, standings: race.standings,
    } });
    const say = (text) => { $('room-say').textContent = text; };
    const hosting = () => !!room && room.host === room.you;
    const mine = () => room.players.find((p) => p.id === room.you);

    // The list of public rooms, kept up to date while the Multiplayer section is open.
    function browse() { if (looking && possible && !room) net.open({ t: 'look', on: true }); }
    function look(on) {
      if (on === looking) return;
      looking = on; clearTimeout(retry);
      if (on) browse(); else if (!room && !busy) { net.close(); rooms = null; drawList(); }
    }

    const usable = () => { for (const id of ['room-create', 'room-join']) $(id).disabled = busy || !rooms; }; // until the server answers
    function drawList() {
      usable();
      const now = JSON.stringify(rooms); if (now === shown) return; shown = now;
      const focused = document.activeElement?.dataset.code;
      $('rooms-none').hidden = !!rooms?.length; $('rooms-none').textContent = rooms ? 'No public rooms right now. Create one and other players will see it here.' : 'Looking for rooms…';
      $('rooms').replaceChildren(...(rooms || []).map((r) => {
        const full = r.players >= r.max, track = R.TRACKS.find((t) => t.id === r.setup.track) || R.TRACKS[0];
        const button = el('button', { type: 'button', className: 'quiet', textContent: full ? 'Full' : 'Join', disabled: full, onclick: () => enter({ t: 'join', code: r.code, me: me() }) });
        button.dataset.code = r.code; button.setAttribute('aria-label', full ? `${r.host}'s room is full` : `Join ${r.host}'s room`);
        return el('li', {}, el('span', {}, r.host, el('small', { textContent: `${track.name}, ${r.setup.time}, ${r.setup.weather}, ${r.setup.laps} ${r.setup.laps === 1 ? 'lap' : 'laps'}` }),
          el('small', { textContent: `${r.players} of ${r.max} players${r.racing ? ', racing now' : ''}` })), button);
      }));
      if (focused) $('rooms').querySelector(`[data-code="${focused}"]`)?.focus();
    }

    // Called whenever a choice in the garage changes: tells the room, at most a few times a second.
    function changed() {
      if (!room) return;
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (!room) return;
        const a = JSON.stringify(me()), b = JSON.stringify(setup());
        if (a !== sentMe) { sentMe = a; net.send({ t: 'me', me: me() }); }
        if (hosting() && room.state === 'lobby' && b !== JSON.stringify(room.setup) && b !== sentSetup) { sentSetup = b; net.send({ t: 'setup', setup: setup() }); } else if (b === JSON.stringify(room.setup)) sentSetup = b;
      }, 150);
    }

    function draw() {
      $('room-off').hidden = possible; $('room-out').hidden = !possible || !!room; $('room-in').hidden = !room;
      usable();
      if (!room) return;
      $('room-name').textContent = room.code;
      const local = /^(localhost|127\.)/.test(location.hostname), here = local ? room.addresses : [location.origin + location.pathname.replace(/(index\.html)?$/, '').replace(/\/$/, '')];
      $('room-how').replaceChildren(...(here.length ? [room.addresses.length ? 'On the same Wi-Fi, others open ' : 'Others open ', ...here.flatMap((a, i) => [i ? ' or ' : '', el('b', { textContent: a.replace(/^https?:\/\//, '') })]), room.open ? ' and pick your room from the list, or type this code.' : ' and type this code.'] : ['Connect this computer to Wi-Fi so others can join.']));
      $('room-players').replaceChildren(...room.players.map((p) => {
        const spec = R.CARS.find((c) => c.id === p.car) || R.CARS[0], dot = el('i'); dot.style.background = p.paint.body || spec.paint.body;
        return el('li', {}, dot, el('span', {}, p.name + (p.id === room.you ? ' (you)' : ''), el('small', { textContent: spec.name })),
          el('b', { className: p.ready || p.id === room.host ? 'set' : '', textContent: p.racing && room.state !== 'lobby' ? 'Racing' : p.id === room.host ? 'Host' : p.ready ? 'Ready' : 'Not ready' }));
      }));
      document.querySelectorAll('#room-laps input').forEach((i) => { i.checked = +i.value === room.setup.laps; i.disabled = !hosting(); });
      document.querySelectorAll('#room-open input').forEach((i) => { i.checked = (i.value === 'public') === room.open; i.disabled = !hosting() || room.state !== 'lobby'; });
      $('room-note').textContent = room.state !== 'lobby' && !mine().racing ? 'A race is on. You can join the next one.' : hosting() ? 'You choose the track, time and weather in the Track section.' : 'The host chooses the track, time, weather and laps.';
      $('room-last').hidden = !room.results; if (room.results) $('room-results').replaceChildren(...rows(room.results));
    }
    const rows = (list, over = true) => list.map((r, i) => el('li', { className: r.id === room?.you ? 'you' : '' }, el('span', { textContent: r.ms === null ? '–' : i + 1 }), el('span', {}, r.name, el('small', { textContent: (R.CARS.find((c) => c.id === r.car) || R.CARS[0]).name })),
      el('b', { textContent: r.ms !== null ? (i === 0 ? R.formatTime(r.ms) : `+${((r.ms - list[0].ms) / 1000).toFixed(3)}`) : r.out ? 'Left' : over ? 'Did not finish' : 'Still racing' })));

    $('room-laps').append(...[1, 2, 3, 4, 5].map((n) => el('label', {}, el('input', { type: 'radio', name: 'laps', value: n, onchange: () => { setLaps(n); changed(); } }), el('span', { textContent: n }))));
    const KINDS = [['public', 'Public'], ['private', 'Private']];
    const kinds = (name, pick) => KINDS.map(([value, label]) => el('label', {}, el('input', { type: 'radio', name, value, checked: (value === 'public') === open(), onchange: () => pick(value === 'public') }), el('span', { textContent: label })));
    const hint = () => { $('room-kind-note').textContent = open() ? 'Anyone can see and join your room.' : 'Only players with your code can join.'; };
    $('room-kind').append(...kinds('room-kind', (on) => { setOpen(on); hint(); })); hint();
    $('room-open').append(...kinds('room-open', (on) => net.send({ t: 'open', on })));
    const enter = (first) => { if (busy || !rooms) return; busy = true; say('Connecting…'); draw(); net.open(first); };
    const join = () => { const code = $('room-code').value.trim().toUpperCase(); if (code.length !== 4) { say('Type the 4 letters of the room code.'); $('room-code').focus(); return; } enter({ t: 'join', code, me: me() }); };
    $('room-create').onclick = () => enter({ t: 'create', open: open(), me: me(), setup: setup() });
    $('room-join').onclick = join;
    $('room-code').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); join(); } }; // not the Race button
    $('room-leave').onclick = () => { room = null; net.close(); rooms = null; say(''); draw(); drawList(); onRoom(null); browse(); };
    draw(); drawList();

    return {
      get room() { return room; }, hosting, changed, rows, look, send: net.send, draw,
      // The big button: what it says, and what pressing it does while in a room.
      label() { return hosting() ? 'Start race' : mine().ready ? 'Undo ready' : 'Ready'; },
      status() {
        if (room.state !== 'lobby') return 'Race under way';
        const others = room.players.length - 1, wait = room.players.filter((p) => !p.ready && p.id !== room.host).length;
        return !others ? 'Waiting for players' : wait === others ? 'Nobody is ready yet' : wait ? `${wait} not ready${hosting() ? ', will sit out' : ''}` : hosting() ? 'Everyone is ready' : 'Waiting for the host';
      },
      press() { if (room.state !== 'lobby') return; if (hosting()) net.send({ t: 'start' }); else net.send({ t: 'ready', on: !mine().ready }); },
    };
  }

  R.createMultiplayer = createMultiplayer;
})(globalThis.RushIT = globalThis.RushIT || {});
