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

  function createMenu({ game, prefs, savePrefs, view, board, trackFor, paintFor, env, recordKey, describe, driver, onRace }) {
    const thumbs = {}, cards = {};
    let tab = 'cars', aero = false;

    // ---------- Sections ----------
    const tabs = [...document.querySelectorAll('[data-tab]')];
    function open(name) {
      tab = name; document.body.dataset.tab = name;
      tabs.forEach((t) => { t.setAttribute('aria-selected', t.dataset.tab === name); t.tabIndex = t.dataset.tab === name ? 0 : -1; });
      document.querySelectorAll('.panel').forEach((p) => { p.hidden = p.id !== `panel-${name}`; });
      if (name !== 'cars' && aero) setAero(false);
      if (name === 'records') showRecords();
    }
    tabs.forEach((t, i) => {
      t.onclick = () => open(t.dataset.tab);
      t.onkeydown = (e) => {
        const move = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (!move) return;
        const to = tabs[(i + move + tabs.length) % tabs.length]; to.focus(); open(to.dataset.tab); e.preventDefault();
      };
    });

    // ---------- Cars ----------
    $('cars').append(...R.CARS.map((c) => {
      const pic = thumbs[c.id] = el('canvas', { width: 360, height: 180 });
      view.thumbnail(c, pic, paintFor(c));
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
      if (aero) view.setAero(true, showAir);
      if (aero) showAir(null);
    }

    // ---------- Airflow ----------
    // Bars compare the cars with each other. They are not coefficients, and say so on screen.
    function showAir(a) {
      if (!a) { $('air-state').textContent = 'Starting the fan…'; $('air-bars').replaceChildren(bar('Drag', 0), bar('Turbulence', 0)); return; }
      const size = (v) => (v < 0.34 ? 'Low' : v < 0.67 ? 'Medium' : 'High');
      const drag = (a.drag * a.area - R.AIR_SCALE.drag[0]) / (R.AIR_SCALE.drag[1] - R.AIR_SCALE.drag[0]);
      const wake = (a.wake * a.area - R.AIR_SCALE.wake[0]) / (R.AIR_SCALE.wake[1] - R.AIR_SCALE.wake[0]);
      $('air-state').textContent = a.progress < 1 ? `Air settling, ${Math.round(a.progress * 100)}%` : 'Airflow settled';
      $('air-bars').replaceChildren(bar('Drag', drag, size(drag)), bar('Turbulence', wake, size(wake)));
    }
    function setAero(on) {
      aero = on; document.body.classList.toggle('aero', on);
      $('aero').setAttribute('aria-pressed', on); $('aero').textContent = on ? 'Back to car view' : 'Aerodynamics view';
      if (on) showAir(null);
      view.setAero(on, showAir);
    }
    $('aero').onclick = () => setAero(!aero);

    // ---------- Track and conditions ----------
    $('tracks').append(...R.TRACKS.map((t) => {
      const map = el('canvas', { width: 180, height: 130 });
      R.drawMap(map.getContext('2d'), trackFor(t), { line: 6, color: '#fff' });
      return radio('track', t.id, t === game.track, () => { game.track = t; prefs.track = t.id; changed(); }, map,
        el('div', {}, el('b', { textContent: t.name }), el('span', { textContent: `${t.difficulty}, ${(trackFor(t).length / 10000).toFixed(1)} km` }), el('p', { textContent: t.blurb })));
    }));
    for (const [id, key, list] of [['times', 'time', R.TIMES], ['weathers', 'weather', R.WEATHERS]]) {
      $(id).append(...list.map(([value, label]) => radio(key, value, prefs[key] === value, () => { prefs[key] = value; changed(); }, el('span', { textContent: label }))));
    }
    function changed() {
      savePrefs();
      $('race-track').textContent = game.track.name; $('race-conditions').textContent = describe();
      $('rain-note').hidden = prefs.weather !== 'rain';
      if (tab === 'records') showRecords();
    }

    // ---------- Records ----------
    function showRecords() {
      const rows = board.list(recordKey());
      $('board-title').textContent = game.track.name;
      $('board-note').textContent = prefs.weather === 'rain' ? 'Wet laps' : 'Dry laps';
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
      show() { open(tab); changed(); showCar(); },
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
      if (+$('music-volume').value !== music.volume) $('music-volume').value = music.volume;
      [...list.children].forEach((li, i) => li.firstChild.setAttribute('aria-current', i === music.current));
    });
  };

  R.createMenu = createMenu;
})(globalThis.RushIT = globalThis.RushIT || {});
