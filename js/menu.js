// The garage screen: car carousel, track and conditions, paint, records, airflow view.
(function (R) {
  const $ = (id) => document.getElementById(id);
  const el = (tag, props, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
  const STATS = [
    ['Speed', (c) => c.topSpeed, 520, 780], ['Acceleration', (c) => c.accel, 230, 470], ['Braking', (c) => c.brake, 400, 800],
    ['Handling', (c) => c.turn * c.grip, 6, 27.5], ['Off road', (c) => -c.offroad, -2.2, -0.3],
  ];
  const bar = (label, share, note) => {
    const i = el('i'); i.style.setProperty('--v', `${Math.round(Math.max(0.03, Math.min(1, share)) * 100)}%`);
    return el('div', { className: 'stat' }, el('span', { textContent: label }), i, ...(note ? [el('b', { textContent: note })] : []));
  };
  const radio = (group, value, checked, onPick, ...content) => {
    const input = el('input', { type: 'radio', name: group, value, checked });
    input.addEventListener('change', onPick);
    return el('label', {}, input, ...content);
  };

  function createMenu({ records, game, prefs, savePrefs, view, board, trackFor, paintFor, env, recordKey, describe, driver, room, onRace, onTab }) {
    const thumbs = {}, cards = {};
    let tab = 'cars', aero = false;

    // ---------- Sections ----------
    const tabs = [...document.querySelectorAll('[data-tab]')];
    function open(name) {
      if (name !== tab) view.resetZoom();
      tab = name; document.body.dataset.tab = name;
      tabs.forEach((t) => { t.setAttribute('aria-selected', t.dataset.tab === name); t.tabIndex = t.dataset.tab === name ? 0 : -1; });
      document.querySelectorAll('.panel').forEach((p) => { p.hidden = p.id !== `panel-${name}`; });
      if (name !== 'cars' && aero) setAero(false);
      if (name === 'records') showRecords();
      onTab(name);
    }
    tabs.forEach((t, i) => {
      t.onclick = () => open(t.dataset.tab);
      t.onkeydown = (e) => {
        const move = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (!move) return;
        const to = tabs[(i + move + tabs.length) % tabs.length]; to.focus(); open(to.dataset.tab); e.preventDefault();
      };
    });

    // ---------- Cars ----------
    // Pictures are drawn when their card scrolls into view, one at a time, so the garage opens quickly.
    const waiting = new Map(), queue = []; let busy = false;
    const seen = new IntersectionObserver((list) => {
      for (const { isIntersecting, target } of list) if (isIntersecting) { seen.unobserve(target); queue.push(target); }
      if (!busy) drawNext();
    }, { root: $('cars'), rootMargin: '0px 300px' });
    function drawNext() {
      const pic = queue.shift(); busy = !!pic; if (!pic) return;
      if (game.screen === 'menu') { const c = waiting.get(pic); view.thumbnail(c, pic, paintFor(c)); } else queue.unshift(pic);
      setTimeout(drawNext, game.screen === 'menu' ? 30 : 1000);
    }
    $('cars').append(...R.CARS.map((c) => {
      const pic = thumbs[c.id] = el('canvas', { width: 360, height: 180 });
      waiting.set(pic, c); seen.observe(pic);
      return cards[c.id] = radio('car', c.id, c === game.spec, () => pickCar(c), pic, el('span', { textContent: c.name }));
    }));
    const step = (by) => { const i = (R.CARS.indexOf(game.spec) + by + R.CARS.length) % R.CARS.length; pickCar(R.CARS[i]); };
    $('car-previous').onclick = () => step(-1);
    $('car-next').onclick = () => step(1);

    function pickCar(c) {
      game.spec = c; prefs.car = c.id; savePrefs();
      showCar();
    }
    function centreCard(behavior) {
      const box = $('cars'), card = cards[game.spec.id];
      box.scrollTo({ left: card.offsetLeft - (box.clientWidth - card.offsetWidth) / 2, behavior });
    }
    addEventListener('resize', () => centreCard('auto'));
    function showCar() {
      const c = game.spec, paint = paintFor(c), card = cards[c.id];
      card.querySelector('input').checked = true;
      centreCard(matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth');
      $('car-name').textContent = c.name; $('car-blurb').textContent = c.blurb;
      $('car-stats').replaceChildren(...STATS.map(([label, get, min, max]) => bar(label, (get(c) - min) / (max - min))));
      const hero = $('hero'); hero.classList.remove('arrive'); void hero.offsetWidth; hero.classList.add('arrive'); // replay the entrance
      for (const [part] of R.PARTS) $(`paint-${part}`).value = paint[part];
      view.setCar(c, paint);
      if (aero) { showAir(); view.setAero(true, showAir); }
    }

    // ---------- Airflow ----------
    // Bars compare the cars with each other, from the simulated figures in airdata.js. They are not
    // coefficients, and the text on screen says so.
    const airRange = (k) => { const v = Object.values(R.AIR).map((a) => a[k]); return [Math.min(...v), Math.max(...v)]; };
    function showAir(progress = 0) {
      const a = R.AIR[game.spec.id];
      $('air-state').textContent = !progress ? 'Starting the fan…' : progress < 1 ? `Air settling, ${Math.round(progress * 100)}%` : 'Airflow settled';
      $('air-bars').replaceChildren(...[['Drag', 'drag'], ['Wake', 'wake']].map(([label, k]) => {
        const [lo, hi] = airRange(k), v = (a[k] - lo) / (hi - lo); return bar(label, 0.08 + v * 0.92, v < 0.25 ? 'Low' : v < 0.55 ? 'Medium' : 'High');
      }), bar('Front', a.area / airRange('area')[1], `${a.area.toFixed(1)} m²`));
    }
    function setAero(on) {
      aero = on; document.body.classList.toggle('aero', on);
      $('aero').setAttribute('aria-pressed', on); $('aero').textContent = on ? 'Back to car view' : 'Aerodynamics view';
      if (on) showAir();
      view.setAero(on, showAir);
    }
    $('aero').onclick = () => setAero(!aero);

    // ---------- Track and conditions ----------
    const rows = R.TRACKS.map((t) => {
      const map = el('canvas', { width: 180, height: 130 }), course = trackFor(t);
      R.drawMap(map.getContext('2d'), course, { line: 6, color: '#fff' });
      const record = el('small', { className: 'holder' });
      const row = radio('track', t.id, t === game.track, () => { game.track = t; prefs.track = t.id; changed(); }, map,
        el('div', {}, el('b', { textContent: t.name }), el('span', { textContent: `${t.difficulty}, ${(course.length / 10000).toFixed(1)} km` }), el('p', { textContent: t.blurb }), record));
      return { row, record, def: t, difficulty: t.difficulty, length: R.lengthClass(course) };
    }).sort((a, b) => R.DIFFICULTIES.indexOf(a.difficulty) - R.DIFFICULTIES.indexOf(b.difficulty));
    $('tracks').append(...rows.map((r) => r.row));
    const want = { difficulty: 'All', length: 'All', ...prefs.filter };
    for (const [id, key, list] of [['difficulties', 'difficulty', R.DIFFICULTIES], ['lengths', 'length', R.LENGTHS]]) {
      $(id).append(...['All', ...list].map((v) => radio(`filter-${key}`, v, want[key] === v, () => { want[key] = v; prefs.filter = want; savePrefs(); filter(); }, el('span', { textContent: v }))));
    }
    function filter() {
      let shown = 0;
      for (const r of rows) { const hide = (want.difficulty !== 'All' && r.difficulty !== want.difficulty) || (want.length !== 'All' && r.length !== want.length); r.row.hidden = hide; if (!hide) shown++; }
      $('tracks-shown').textContent = shown === rows.length ? `${shown} tracks` : shown ? `${shown} of ${rows.length} tracks` : 'No track matches. Try another length or difficulty.';
    }
    filter();
    for (const [id, key, list] of [['times', 'time', R.TIMES], ['weathers', 'weather', R.WEATHERS]]) {
      $(id).append(...list.map(([value, label]) => radio(key, value, env()[key] === value, () => { prefs[key] = value; changed(); }, el('span', { textContent: label }))));
    }
    const holder = (r) => `${R.formatTime(r.ms)} by ${r.name}`;
    function showHolders() { // the shared record on every track card, for the chosen weather
      for (const { record, def } of rows) { const r = records.best(R.recordKey(def, env())); record.hidden = !records.shared || !records.ready(); record.classList.toggle('none', !r); record.textContent = r ? `Record ${holder(r)}` : 'No record yet'; }
    }
    function changed() {
      savePrefs(); showHolders();
      $('race-track').textContent = game.track.name; const r = room(); // null when not in one
      $('race-conditions').textContent = r ? `${describe()}. ${r.status}` : describe(); $('race').textContent = r ? r.label : 'Race'; $('race').disabled = !!r?.busy;
      $('rain-note').hidden = env().weather !== 'rain';
      if (tab === 'records') showRecords();
    }
    function sync() { // a room was joined, changed or left: show its track and conditions, which only the host may change
      const guest = !!room()?.guest, chosen = { track: game.track.id, ...env() };
      for (const i of document.querySelectorAll('#panel-tracks input')) { if (!(i.name in chosen)) continue; i.checked = i.value === chosen[i.name]; i.disabled = guest; }
      $('host-note').hidden = !guest;
      changed();
    }

    // ---------- Records ----------
    function showRecords() {
      const rows = board.list(recordKey()), top = records.best(recordKey());
      $('holder').hidden = !records.shared; $('holder-time').textContent = top ? R.formatTime(top.ms) : '–';
      $('holder-name').textContent = top ? `${top.name}, ${(R.CARS.find((c) => c.id === top.car) || R.CARS[0]).name}` : records.ready() ? 'No record yet. It could be yours.' : 'Waiting for the record server…';
      $('board-title').textContent = game.track.name;
      $('board-note').textContent = env().weather === 'rain' ? 'Wet laps, standing start' : 'Dry laps, standing start';
      $('board-empty').hidden = rows.length > 0;
      $('board').replaceChildren(...rows.map((r, i) => el('li', {}, el('span', { textContent: i + 1 }),
        el('span', {}, r.name, el('small', { textContent: r.car })), el('b', { textContent: R.formatTime(r.ms) }))));
    }
    $('driver').value = prefs.name || '';
    $('driver').oninput = () => { prefs.name = $('driver').value.trim(); savePrefs(); };

    // ---------- Paint ----------
    const redraw = () => view.thumbnail(game.spec, thumbs[game.spec.id], paintFor(game.spec));
    $('paint').append(...R.PARTS.map(([part, label]) => {
      const input = el('input', { type: 'color', id: `paint-${part}` });
      input.addEventListener('input', () => {
        prefs.paint[game.spec.id] = { ...prefs.paint[game.spec.id], [part]: input.value };
        view.setPaint(part, input.value);
      });
      input.addEventListener('change', () => { savePrefs(); redraw(); });
      return el('label', {}, label, input);
    }));
    $('paint-reset').onclick = () => { delete prefs.paint[game.spec.id]; savePrefs(); redraw(); showCar(); };

    $('menu').addEventListener('submit', (e) => { e.preventDefault(); onRace(); });

    return {
      show(name) { open(name || tab); changed(); showCar(); }, sync,
      hide() { if (aero) setAero(false); document.activeElement?.blur(); },
    };
  }

  // One set of music controls, shared by the garage, the race and the pause window.
  R.bindMusicControls = function (music) {
    const box = $('music'), list = $('music-list');
    list.append(...music.songs.map((s, i) => el('li', {}, el('button', { type: 'button', textContent: s.title, onclick: () => music.choose(i) }))));
    $('music-play').onclick = music.toggle; $('music-next').onclick = music.next; $('music-previous').onclick = music.previous;
    $('music-mute').onclick = () => music.setMuted(!music.muted);
    $('music-volume').oninput = (e) => music.setVolume(+e.target.value);
    $('music-follow').onchange = (e) => music.setFollow(e.target.checked);
    const expand = (on) => { box.classList.toggle('open', on); $('music-title').setAttribute('aria-expanded', on); };
    $('music-title').onclick = () => expand(!box.classList.contains('open'));
    addEventListener('pointerdown', (e) => { if (!box.contains(e.target)) expand(false); });
    // Hand the keyboard back to the car after a click during a race.
    for (const type of ['click', 'change']) box.addEventListener(type, () => { if (document.body.dataset.screen === 'race' && !$('pause').open) document.activeElement?.blur(); });
    music.onChange(() => {
      const title = music.songs[music.current]?.title;
      $('music-title').textContent = music.problem || title || 'No songs found';
      box.classList.toggle('playing', music.playing);
      $('music-play').setAttribute('aria-label', music.playing ? 'Pause' : 'Play');
      $('music-mute').setAttribute('aria-pressed', music.muted); $('music-mute').textContent = music.muted ? 'Unmute' : 'Mute';
      $('music-follow').checked = music.follow;
      if (+$('music-volume').value !== music.volume) $('music-volume').value = music.volume;
      [...list.children].forEach((li, i) => li.firstChild.setAttribute('aria-current', i === music.current));
    });
  };

  R.createMenu = createMenu;
})(globalThis.RushIT = globalThis.RushIT || {});
