// Screens, input and the game loop.
(function (R) {
  const $ = (id) => document.getElementById(id);
  const el = (tag, props, ...kids) => {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...kids);
    return node;
  };
  const STEP = 1 / 120;
  const PREFS = 'rushit.prefs.v1';

  // Browsers can block storage; the game still runs, it just forgets.
  let storage;
  try { storage = window.localStorage; } catch { /* blocked */ }
  storage = storage || { getItem: () => null, setItem() {} };
  let prefs = {};
  try { prefs = JSON.parse(storage.getItem(PREFS)) || {}; } catch { /* use defaults */ }
  prefs = { ghost: true, line: true, sound: true, volume: 70, ...prefs, paint: prefs.paint || {} };
  const savePrefs = () => { try { storage.setItem(PREFS, JSON.stringify(prefs)); } catch { /* ignore */ } };

  const board = R.createLeaderboard(storage), ghosts = R.createGhostStore(storage), audio = R.createAudio();
  const tracks = {}, lines = {};
  const trackFor = (def) => tracks[def.id] || (tracks[def.id] = R.buildTrack(def));
  const lineFor = (def) => lines[def.id] || (lines[def.id] = R.buildLine(trackFor(def)));
  const paintFor = (spec) => ({ ...spec.paint, ...prefs.paint[spec.id] });
  const driver = () => prefs.name || 'Player';
  let view;
  try { view = R.createView($('view')); } catch (err) {
    console.error(err);
    document.body.textContent = 'RushIT needs WebGL for its 3D graphics. Turn on hardware acceleration in your browser settings, then reload.';
    return;
  }
  const mini = $('minimap').getContext('2d');
  const calm = matchMedia('(prefers-reduced-motion: reduce)');

  const game = R.game = {
    screen: 'menu', paused: false, finished: false, cheer: 0.3,
    track: R.TRACKS.find((t) => t.id === prefs.track) || R.TRACKS[0],
    camera: Math.max(0, R.CAMERAS.findIndex((c) => c.id === prefs.camera)),
    spec: R.CARS.find((c) => c.id === prefs.car) || R.CARS[0],
  };
  const driving = () => game.screen === 'race' && !game.paused && !game.finished;

  // ---------- Input ----------
  const KEYS = {
    ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down',
    ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
    Space: 'nitro', KeyX: 'drift', KeyK: 'drift', KeyB: 'back',
  };
  const ACTIONS = {
    KeyR: () => gridStart(), KeyC: () => nextCamera(), KeyE: () => finish(), Escape: () => pause(),
    KeyG: () => toggle('ghost', 'Ghost'), KeyL: () => toggle('line', 'Fastest line'), KeyM: () => toggle('sound', 'Sound'),
  };
  const held = new Set();
  const pressed = (action) => [...held].some((code) => KEYS[code] === action);
  const playerInput = () => ({
    throttle: pressed('up') ? 1 : 0, brake: pressed('down') ? 1 : 0,
    steer: (pressed('right') ? 1 : 0) - (pressed('left') ? 1 : 0),
    handbrake: pressed('drift'), nitro: pressed('nitro'),
  });
  // After finishing, the car follows the road and rolls to a stop by itself.
  const parkingInput = (car) => ({ throttle: 0, brake: car.speed > 12 ? 0.55 : 0, steer: R.steerAlong(car, lineFor(game.track)), handbrake: false, nitro: false });

  addEventListener('keydown', (e) => {
    if (!driving()) return;
    if (KEYS[e.code]) { held.add(e.code); e.preventDefault(); }
    else if (ACTIONS[e.code] && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); ACTIONS[e.code](); }
  });
  addEventListener('keyup', (e) => held.delete(e.code));
  addEventListener('blur', () => { held.clear(); if (driving()) pause(); });

  // Drag anywhere outside the panels to look around the car.
  let dragFrom = null;
  $('view').addEventListener('pointerdown', (e) => { dragFrom = [e.clientX, e.clientY]; $('view').setPointerCapture(e.pointerId); });
  $('view').addEventListener('pointermove', (e) => {
    if (!dragFrom) return;
    view.drag(e.clientX - dragFrom[0], e.clientY - dragFrom[1]);
    dragFrom = [e.clientX, e.clientY];
  });
  for (const type of ['pointerup', 'pointercancel']) $('view').addEventListener(type, () => { dragFrom = null; });

  function nextCamera() {
    game.camera = (game.camera + 1) % R.CAMERAS.length;
    prefs.camera = R.CAMERAS[game.camera].id; savePrefs();
    showCamera();
  }
  const showCamera = () => { $('camera').textContent = `${R.CAMERAS[game.camera].name} camera (C)`; };
  $('camera').onclick = () => { nextCamera(); $('camera').blur(); };
  $('finish').onclick = () => { $('finish').blur(); finish(); };

  // ---------- Options ----------
  const OPTIONS = ['ghost', 'line', 'sound'];
  function applyOptions() {
    audio.setMuted(!prefs.sound); audio.setVolume(prefs.volume / 100);
    for (const o of OPTIONS) $(`opt-${o}`).checked = prefs[o];
    $('opt-volume').value = prefs.volume;
  }
  function toggle(name, label) { prefs[name] = !prefs[name]; savePrefs(); applyOptions(); toast(`${label} ${prefs[name] ? 'on' : 'off'}`, 1.2); }
  for (const o of OPTIONS) $(`opt-${o}`).onchange = (e) => { prefs[o] = e.target.checked; savePrefs(); applyOptions(); };
  $('opt-volume').oninput = (e) => { prefs.volume = +e.target.value; savePrefs(); applyOptions(); };

  // ---------- Menu ----------
  const STATS = [
    ['Top speed', (c) => c.topSpeed, 520, 780],
    ['Acceleration', (c) => c.accel, 230, 470],
    ['Braking', (c) => c.brake, 400, 800],
    ['Handling', (c) => c.turn * c.grip, 6, 27.5],
    ['Off road', (c) => -c.offroad, -2.2, -0.3],
  ];
  const thumbs = {};
  const option = (group, item, selected, onPick, ...content) => {
    const input = el('input', { type: 'radio', name: group, value: item.id, checked: item === selected });
    input.addEventListener('change', () => onPick(item));
    return el('label', {}, input, ...content);
  };

  function buildMenu() {
    $('tracks').append(...R.TRACKS.map((t) => {
      const map = el('canvas', { width: 150, height: 108 });
      R.drawMap(map.getContext('2d'), trackFor(t), { line: 5, color: '#fff', edge: '#14213d' });
      const km = (trackFor(t).length / 10000).toFixed(1);
      return option('track', t, game.track, pickTrack, map,
        el('div', {}, el('b', {}, t.name, el('span', { textContent: t.difficulty })), `${t.blurb} ${km} km.`));
    }));
    $('cars').append(...R.CARS.map((c) => {
      const pic = thumbs[c.id] = el('canvas', { width: 360, height: 150 });
      view.thumbnail(c, pic, paintFor(c));
      return option('car', c, game.spec, pickCar, pic, el('b', { textContent: c.name }));
    }));
    $('paint').append(...R.PARTS.map(([part, label]) => {
      const input = el('input', { type: 'color', id: `paint-${part}` });
      input.addEventListener('input', () => {
        prefs.paint[game.spec.id] = { ...prefs.paint[game.spec.id], [part]: input.value };
        view.setPaint(part, input.value);
      });
      input.addEventListener('change', () => { savePrefs(); view.thumbnail(game.spec, thumbs[game.spec.id], paintFor(game.spec)); });
      return el('label', {}, label, input);
    }));
    $('paint-reset').onclick = () => {
      delete prefs.paint[game.spec.id]; savePrefs();
      view.thumbnail(game.spec, thumbs[game.spec.id], paintFor(game.spec));
      showCar();
    };
    $('driver').value = prefs.name || '';
    $('menu').addEventListener('submit', (e) => {
      e.preventDefault();
      prefs.name = $('driver').value.trim();
      savePrefs();
      document.activeElement.blur();
      startRace();
    });
  }
  function pickTrack(t) { game.track = t; prefs.track = t.id; savePrefs(); showMenu(); }
  function pickCar(c) { game.spec = c; prefs.car = c.id; savePrefs(); showMenu(); }

  function showCar() {
    const c = game.spec, paint = paintFor(c);
    $('car-name').textContent = c.name;
    $('car-blurb').textContent = c.blurb;
    $('car-stats').replaceChildren(...STATS.map(([label, get, min, max]) => {
      const bar = el('i');
      bar.style.setProperty('--v', `${Math.round((get(c) - min) / (max - min) * 100)}%`);
      return el('div', { className: 'stat' }, label, bar);
    }));
    for (const [part] of R.PARTS) $(`paint-${part}`).value = paint[part];
    view.setCar(c, paint);
  }

  function showMenu() {
    game.screen = document.body.dataset.screen = 'menu';
    game.paused = game.finished = false;
    document.body.style.background = game.track.theme.ground;
    const rows = board.list(R.trackKey(game.track));
    $('board-title').textContent = `Best laps on ${game.track.name}`;
    $('board-empty').hidden = rows.length > 0;
    $('board').replaceChildren(...rows.map((r, i) => el('li', {}, el('span', { textContent: i + 1 }),
      el('span', {}, r.name, el('small', { textContent: r.car })), el('b', { textContent: R.formatTime(r.ms) }))));
    view.setGhost();
    showCar();
    resetCar();
  }

  // ---------- Race ----------
  let toastUntil = 0;
  const toast = (text, seconds = 3) => { $('toast').textContent = text; toastUntil = performance.now() + seconds * 1000; };

  function resetCar() {
    game.course = trackFor(game.track);
    view.setTrack(game.course);
    view.reset();
    game.car = R.createCar(game.spec, game.course);
    game.prev = { x: game.car.x, y: game.car.y, angle: game.car.angle };
    game.braking = false;
    game.countdown = 0;
  }

  function loadGhost() {
    game.ghost = ghosts.load(R.trackKey(game.track), driver());
    if (game.ghost) view.setGhost(R.CARS.find((c) => c.id === game.ghost.car), game.ghost.paint); else view.setGhost();
  }

  // A drive lasts from the menu until finishing; restarting from the grid keeps its laps and stats.
  function startRace() {
    const course = trackFor(game.track), line = lineFor(game.track), profile = R.speedProfile(line, game.spec);
    game.session = R.createSession(course, profile);
    game.recorder = R.createRecorder();
    view.setTrack(course);
    view.setLine(course, line, profile.limit, game.spec);
    loadGhost();
    audio.start();
    gridStart();
  }

  function gridStart() {
    resetCar();
    game.screen = document.body.dataset.screen = 'race';
    game.paused = game.finished = false;
    scrollTo(0, 0);
    game.timer = R.createLapTimer(game.course.length, game.car.near.s);
    R.breakSession(game.session);
    game.clock = 0;          // ms since the lights went green
    game.countdown = 3;      // seconds left before green
    game.lit = 0;
    game.wrongWay = 0;
    held.clear(); audio.reset();
    $('toast').textContent = '';
    updateLapInfo();
  }
  function updateLapInfo() {
    const laps = game.session.laps, time = (ms) => (ms === undefined ? '–' : R.formatTime(ms));
    $('lap-no').textContent = laps.length + 1;
    $('lap-last').textContent = time(laps.at(-1));
    $('lap-best').textContent = time(laps.length ? Math.min(...laps) : undefined);
    $('lap-record').textContent = time(board.list(R.trackKey(game.track))[0]?.ms);
  }
  function pause() {
    if (game.paused) return;
    game.paused = true;
    held.clear();
    $('pause').showModal();
  }
  // Closing by button or Esc both end up here.
  $('pause').addEventListener('close', () => { game.paused = false; });
  $('resume').onclick = () => $('pause').close();
  $('restart').onclick = () => { $('pause').close(); gridStart(); };
  $('end').onclick = () => { $('pause').close(); game.paused = false; finish(); }; // the close event arrives too late for finish()
  $('quit').onclick = () => { $('pause').close(); showMenu(); };

  function onLapEvent(event) {
    game.recorder.restart();
    if (event.type === 'cut') { toast('Lap not counted: you missed part of the track'); audio.play('cut'); }
    if (event.type === 'lap') {
      game.session.laps.push(event.ms);
      game.cheer = 1;
      const place = board.add(R.trackKey(game.track), {
        name: driver(), car: game.spec.name, ms: event.ms, date: new Date().toISOString(),
      });
      const lap = game.finishedLap;
      const best = ghosts.save(R.trackKey(game.track), driver(), { ...lap, ms: event.ms });
      if (best) loadGhost();
      const note = place === 1 ? ', new track record' : best ? ', your best yet' : place ? `, number ${place} on the leaderboard` : '';
      toast(R.formatTime(event.ms) + note, 4);
      audio.play(place === 1 || best ? 'record' : 'lap');
    }
    updateLapInfo();
  }

  // ---------- Results ----------
  function finish() {
    if (!driving()) return;
    game.finished = true;
    held.clear();
    const sum = R.summarise(game.session), n = sum.laps.length;
    const count = (k, one, many = `${one}s`) => `${k} ${k === 1 ? one : many}`;
    const times = (k) => ['', 'once', 'twice'][k] || `${k} times`;
    $('results-title').textContent = `${game.track.name} in the ${game.spec.name}`;
    $('results-lead').textContent = n ? `${count(n, 'lap')} finished. Best lap ${R.formatTime(sum.best)}.`
      : 'No full lap this time. Cross the line, drive a whole lap, and your times will show here.';
    const rows = [
      n && ['Average lap', R.formatTime(sum.average)],
      sum.spread !== null && ['Best to worst lap', `${(sum.spread / 1000).toFixed(2)} s apart`],
      ['Top speed', `${Math.round(sum.top * R.KMH)} km/h`],
      ['Distance', `${(sum.distance / 10000).toFixed(1)} km`],
      ['Left the road', sum.offs ? `${times(sum.offs)}, ${sum.offTime.toFixed(1)} s` : 'Never'],
      ['Barrier hits', sum.hits || 'None'],
      ['Drifting', `${sum.driftTime.toFixed(1)} s`],
    ].filter(Boolean);
    $('results-stats').replaceChildren(...rows.map(([k, v]) => el('div', {}, el('dt', { textContent: k }), el('dd', { textContent: v }))));
    const first = Math.max(0, n - 12); // the latest dozen laps
    $('results-laps').replaceChildren(...sum.laps.slice(first).map((ms, i) => el('li', { className: ms === sum.best ? 'best' : '' },
      el('span', { textContent: `Lap ${first + i + 1}` }), el('b', { textContent: R.formatTime(ms) }))));
    const drove = game.session.zones.some((z) => z.passes);
    $('results-corners').replaceChildren(...(sum.tricky.length ? sum.tricky.map((c) => {
      const why = [c.lost >= 0.05 && `${c.lost.toFixed(1)} s slower than the ideal line${c.passes > 1 ? ' on average' : ''}`,
        c.offs && `left the road ${times(c.offs)}`, c.hits && `hit the barrier ${times(c.hits)}`].filter(Boolean).join(', ');
      return el('li', {}, el('b', { textContent: `Turn ${c.number}, ${c.label}` }), el('span', { textContent: why }));
    }) : [el('li', { textContent: drove ? 'None. You stayed close to the ideal pace everywhere.' : 'Drive through a few corners to find out.' })]));
    R.drawMap($('results-map').getContext('2d'), game.course, { line: 9, color: '#fff', edge: '#14213d', marks: sum.tricky });
    $('results').showModal();
  }
  $('again').onclick = () => { $('results').close(); startRace(); };
  $('leave').onclick = () => { $('results').close(); showMenu(); };
  $('results').addEventListener('cancel', (e) => { e.preventDefault(); $('leave').click(); });

  function step() {
    const car = game.car, track = game.course;
    game.prev = { x: car.x, y: car.y, angle: car.angle };
    if (game.countdown > 0) {
      game.countdown -= STEP;
      const lit = Math.min(3, 3 - Math.floor(game.countdown));
      if (game.countdown <= 0) audio.play('go'); else if (lit > game.lit) audio.play('light');
      game.lit = lit;
      return;
    }

    const input = game.finished ? parkingInput(car) : playerInput();
    game.braking = input.brake > 0;
    R.stepCar(car, input, track, STEP);
    game.impact = Math.max(game.impact || 0, car.impact);
    if (game.finished) return;

    const t0 = game.clock;
    game.clock += STEP * 1000;
    const event = R.updateLap(game.timer, car.near.s, t0, game.clock);
    if (event && event.type === 'lap') game.finishedLap = game.recorder.finish(event.ms, game.spec.id, paintFor(game.spec));
    if (event) onLapEvent(event);
    if (game.timer.startedAt !== null) game.recorder.add(game.clock - game.timer.startedAt, car);
    R.stepSession(game.session, car, STEP);

    const along = car.vx * Math.cos(car.near.angle) + car.vy * Math.sin(car.near.angle);
    game.wrongWay = along < -60 && car.speed > 60 ? game.wrongWay + STEP : 0;
    if (game.wrongWay > 1) { toast('Wrong way. Turn around', 1); game.wrongWay = 0; }
  }

  // ---------- Drawing ----------
  const ghostPose = (ms) => (prefs.ghost && game.ghost && game.timer?.startedAt !== null && !game.finished ? R.ghostAt(game.ghost, ms) : null);

  function drawHud(now, ghost, lapMs) {
    $('lap-time').textContent = R.formatTime(lapMs);
    $('speed').textContent = Math.round(Math.abs(game.car.speed) * R.KMH);
    const showDelta = prefs.ghost && game.ghost && game.timer.startedAt !== null && lapMs > 500;
    if (showDelta) {
      const d = (lapMs - R.ghostTimeAt(game.ghost, game.car.near.s)) / 1000;
      $('delta').textContent = `${Math.abs(d).toFixed(2)} s ${d <= 0 ? 'ahead of' : 'behind'} your best`;
      $('delta').className = d <= 0 ? 'ahead' : 'behind';
    } else { $('delta').textContent = ''; }
    const go = game.countdown <= 0;
    $('lights').hidden = game.clock > 900;
    [...$('lights').children].forEach((lamp, i) => { lamp.className = go ? 'green' : i < game.lit ? 'red' : ''; });
    if (now > toastUntil) $('toast').textContent = '';
    $('nitro').style.setProperty('--v', `${game.car.nitro * 100}%`);
    $('nitro').className = game.car.boosting ? 'on' : game.car.drifting ? 'charging' : '';
    R.drawMap(mini, game.course, { line: 10, edge: '#14213d', ghost, car: { x: game.car.x, y: game.car.y, color: paintFor(game.spec).body } });
  }

  let last = performance.now(), debt = 0;
  function frame(now) {
    const elapsed = Math.max((now - last) / 1000, 0), dt = Math.min(elapsed, 0.1), racing = game.screen === 'race';
    last = now;
    game.impact = 0;
    if (!game.paused && racing) {
      debt += dt;
      while (debt >= STEP) { step(); debt -= STEP; }
    }
    const f = debt / STEP, car = game.car, p = game.prev;
    const lapMs = racing ? R.currentLapMs(game.timer, game.clock) : 0;
    const ghost = racing ? ghostPose(lapMs) : null, near = view.crowdNear(car.x, car.y);
    game.cheer += ((near > 0.3 ? 0.55 : 0.3) - game.cheer) * (1 - Math.exp(-0.5 * dt));
    view.render({
      x: p.x + (car.x - p.x) * f, y: p.y + (car.y - p.y) * f, angle: p.angle + (car.angle - p.angle) * f,
      vx: car.vx, vy: car.vy, speed: car.speed, slip: car.slip, steer: car.steer, offRoad: car.offRoad, s: car.near.s,
      boosting: car.boosting, braking: game.braking, countdown: game.countdown, ghost, showLine: prefs.line, cheer: game.cheer,
      racing, finished: game.finished, paused: game.paused, camera: game.camera, lookBack: pressed('back'),
      dragging: !!dragFrom, calm: calm.matches, slot: $('map-slot').getBoundingClientRect(),
    }, elapsed);
    audio.update({ active: racing && !game.paused, spec: game.spec, speed: car.speed, slip: car.slip, offRoad: car.offRoad,
      throttle: pressed('up'), brake: game.braking, boosting: car.boosting, countdown: game.countdown, impact: game.impact, crowd: near, cheer: game.cheer }, dt);
    $('hud').hidden = game.finished;
    if (racing && !game.finished) drawHud(now, ghost, lapMs);
    requestAnimationFrame(frame);
  }
  R.audio = audio; R.view = view; // handy from the browser console

  view.setTrack(trackFor(game.track)); // thumbnails reflect its sky
  buildMenu();
  showMenu();
  showCamera();
  applyOptions();
  requestAnimationFrame(frame);
})(globalThis.RushIT);
