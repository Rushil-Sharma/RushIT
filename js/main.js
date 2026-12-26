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
  prefs = { ghost: true, line: true, sound: true, volume: 70, time: 'day', weather: 'clear', ...prefs, paint: prefs.paint || {} };
  const env = () => ({ time: prefs.time, weather: prefs.weather });
  const recordKey = () => R.recordKey(game.track, env());
  const savePrefs = () => { try { storage.setItem(PREFS, JSON.stringify(prefs)); } catch { /* ignore */ } };

  const board = R.createLeaderboard(storage), ghosts = R.createGhostStore(storage), audio = R.createAudio();
  const music = R.createMusic(R.SONGS, prefs.music, (m) => { prefs.music = m; savePrefs(); });
  const tracks = {}, lines = {};
  const trackFor = (def) => tracks[def.id] || (tracks[def.id] = R.buildTrack(def));
  const lineFor = (def) => lines[def.id] || (lines[def.id] = R.buildLine(trackFor(def)));
  const paintFor = (spec) => ({ ...spec.paint, ...prefs.paint[spec.id] });
  const driver = () => prefs.name || 'Player';
  prefs.graphics = prefs.graphics || 'auto';
  R.lite = prefs.graphics === 'low' || (prefs.graphics === 'auto' && (prefs.slow || R.weakDevice()));
  let view;
  try { view = R.createView($('view'), { onSlow() { if (prefs.graphics === 'auto') { prefs.slow = true; savePrefs(); } } }); } catch (err) {
    console.error(err);
    document.body.textContent = 'RushIT needs WebGL for its 3D graphics. Turn on hardware acceleration in your browser settings, then reload.';
    return;
  }
  const mini = $('minimap').getContext('2d');
  const calm = matchMedia('(prefers-reduced-motion: reduce)');

  const game = R.game = {
    screen: 'menu', paused: false, finished: false,
    track: R.TRACKS.find((t) => t.id === prefs.track) || R.TRACKS[0],
    camera: Math.max(0, R.CAMERAS.findIndex((c) => c.id === prefs.camera)),
    spec: R.CARS.find((c) => c.id === prefs.car) || R.CARS[0],
  };
  let moving = false; // between screens
  const driving = () => game.screen === 'race' && !game.paused && !game.finished && !moving;

  // ---------- Input ----------
  const KEYS = {
    ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down',
    ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
    Space: 'nitro', KeyX: 'drift', KeyK: 'drift', KeyB: 'back',
  };
  const ACTIONS = {
    KeyR: () => gridStart(), KeyC: () => nextCamera(), KeyE: () => finish(), Escape: () => pause(),
    KeyG: () => toggle('ghost', 'Ghost'), KeyL: () => toggle('line', 'Fastest line'), KeyM: () => toggle('sound', 'Game sound'),
    KeyP: () => { music.toggle(); toast(music.playing ? `Playing ${music.songs[music.current]?.title}` : 'Music paused', 1.5); },
    KeyN: () => { music.next(); toast(music.songs[music.current]?.title || 'No songs', 1.5); },
  };
  const held = new Set();
  const pressed = (action) => [...held, ...pads.values()].some((code) => KEYS[code] === action);
  const playerInput = () => ({
    throttle: pressed('up') ? 1 : 0, brake: pressed('down') ? 1 : 0,
    steer: (pressed('right') ? 1 : 0) - (pressed('left') ? 1 : 0) || touch.steer(),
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
  addEventListener('blur', () => { letGo(); if (driving()) pause(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden && driving()) pause(); });

  // Drag anywhere outside the panels to look around the car.
  // In the garage, two fingers on a touchpad or screen (or a mouse wheel) zoom.
  const fingers = new Map();
  const spread = () => { const [a, b] = [...fingers.values()]; return Math.hypot(a[0] - b[0], a[1] - b[1]); };
  $('view').addEventListener('pointerdown', (e) => { fingers.set(e.pointerId, [e.clientX, e.clientY]); $('view').setPointerCapture(e.pointerId); });
  $('view').addEventListener('pointermove', (e) => {
    const from = fingers.get(e.pointerId); if (!from) return;
    const before = fingers.size === 2 ? spread() : 0;
    fingers.set(e.pointerId, [e.clientX, e.clientY]);
    if (fingers.size === 1) view.drag(e.clientX - from[0], e.clientY - from[1]);
    else if (before && game.screen === 'menu') view.zoom(before / Math.max(spread(), 1));
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) $('view').addEventListener(type, (e) => { fingers.delete(e.pointerId); });
  $('view').addEventListener('wheel', (e) => {
    e.preventDefault(); // a touchpad pinch arrives as ctrl + wheel, and would zoom the page
    if (game.screen !== 'menu') return;
    const step = e.deltaY * (e.deltaMode === 1 ? 30 : 1); // some browsers count in lines
    view.zoom(Math.exp(Math.max(-60, Math.min(60, step)) * (e.ctrlKey ? 0.012 : 0.0035)));
  }, { passive: false });

  // Pedals and steering on phones and tablets. Each finger holds whatever button it is on.
  const touch = R.createTouch({ mode: prefs.steering, onMode(mode) { prefs.steering = mode; savePrefs(); }, say: (text) => toast(text, 5) });
  const pads = new Map();
  const hold = (id, code) => {
    pads.set(id, code); if (!code) pads.delete(id);
    document.querySelectorAll('[data-hold]').forEach((b) => b.classList.toggle('on', [...pads.values()].includes(b.dataset.hold)));
  };
  $('touch').addEventListener('pointerdown', (e) => { const b = e.target.closest('[data-hold]'); if (!b) return; e.preventDefault(); b.releasePointerCapture?.(e.pointerId); hold(e.pointerId, b.dataset.hold); });
  addEventListener('pointermove', (e) => { if (pads.has(e.pointerId)) { const b = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('[data-hold]'); if (b) hold(e.pointerId, b.dataset.hold); } });
  for (const type of ['pointerup', 'pointercancel']) addEventListener(type, (e) => hold(e.pointerId, null));
  $('touch').addEventListener('contextmenu', (e) => e.preventDefault());
  const letGo = () => { held.clear(); pads.clear(); hold(-1, null); touch.release(); };
  $('stop').onclick = () => { $('stop').blur(); if (driving()) pause(); };

  function nextCamera() {
    game.camera = (game.camera + 1) % R.CAMERAS.length;
    prefs.camera = R.CAMERAS[game.camera].id; savePrefs();
    showCamera();
  }
  const showCamera = () => { $('camera').textContent = `${R.CAMERAS[game.camera].name} camera${touch.on ? '' : ' (C)'}`; };
  if (touch.on) $('finish').textContent = 'Finish';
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
  $('opt-graphics').value = prefs.graphics;
  $('opt-graphics').onchange = (e) => { prefs.graphics = e.target.value; prefs.slow = false; savePrefs(); $('graphics-note').hidden = false; };
  $('opt-volume').oninput = (e) => { prefs.volume = +e.target.value; savePrefs(); applyOptions(); };

  // ---------- Moving between the garage and the track ----------
  async function curtain(title, note, change) { // fade to black, do the slow part, fade back
    if (moving) return;
    moving = true;
    $('curtain-title').textContent = title; $('curtain-note').textContent = note;
    $('curtain').classList.add('down');
    await new Promise((done) => setTimeout(done, calm.matches ? 30 : 420));
    try { change(); } finally {
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      $('curtain').classList.remove('down');
      moving = false;
    }
  }
  function showMenu() {
    if (!$('graphics-note').hidden) { location.reload(); return; } // everything is rebuilt for the new graphics setting
    game.screen = document.body.dataset.screen = 'menu';
    game.paused = game.finished = false;
    view.setGhost();
    view.enter('garage');
    menu.show();
  }
  function toMenu() { curtain('RushIT', 'Garage', showMenu); $('results').close(); $('pause').close(); } // open dialogs would cover the curtain
  const describe = () => `${R.TIMES.find((t) => t[0] === prefs.time)[1]}, ${R.WEATHERS.find((w) => w[0] === prefs.weather)[1].toLowerCase()}`;
  const toRace = () => { touch.enterRace(); return curtain(game.track.name, `${game.spec.name}. ${describe()}`, () => { menu.hide(); startRace(); }); };

  // ---------- Race ----------
  let toastUntil = 0;
  const toast = (text, seconds = 3) => { $('toast').textContent = text; toastUntil = performance.now() + seconds * 1000; };

  function resetCar() {
    game.course = trackFor(game.track);
    view.reset();
    game.car = R.createCar(game.driven, game.course);
    game.prev = { x: game.car.x, y: game.car.y, angle: game.car.angle };
    game.braking = false;
    game.countdown = 0;
  }

  function loadGhost() {
    game.ghost = ghosts.load(recordKey(), driver());
    if (game.ghost) view.setGhost(R.CARS.find((c) => c.id === game.ghost.car), game.ghost.paint); else view.setGhost();
  }

  // A drive lasts from the menu until finishing; restarting from the grid keeps its laps and stats.
  function startRace() {
    const course = trackFor(game.track), line = lineFor(game.track), profile = R.speedProfile(line, game.driven = R.specFor(game.spec, env())); // the car as the weather leaves it
    game.session = R.createSession(course, profile);
    game.recorder = R.createRecorder();
    view.setTrack(course, env());
    view.enter('track');
    view.setCar(game.spec, paintFor(game.spec));
    view.setLine(course, line, profile.limit, game.driven);
    loadGhost();
    audio.start();
    gridStart();
  }

  // keep: a lap just ended, so the driver's fingers stay on the controls and its time stays on screen.
  function gridStart(keep = false) {
    resetCar();
    game.screen = document.body.dataset.screen = 'race';
    game.paused = game.finished = false;
    scrollTo(0, 0);
    game.timer = R.createLapTimer(game.course.length, game.car.near.s, true);
    game.recorder.restart();
    R.breakSession(game.session);
    game.clock = 0;          // ms since the lights went green
    game.countdown = 2.7;    // seconds left before green
    game.lit = 0;
    game.returning = 0;      // seconds left before the car is put back on the grid
    $('dip').className = '';
    game.wrongWay = 0;
    if (!keep) { letGo(); $('toast').textContent = ''; }
    audio.reset();
    updateLapInfo();
  }
  function updateLapInfo() {
    const laps = game.session.laps, time = (ms) => (ms === undefined ? '–' : R.formatTime(ms));
    $('lap-no').textContent = laps.length + 1;
    $('lap-last').textContent = time(laps.at(-1));
    $('lap-best').textContent = time(laps.length ? Math.min(...laps) : undefined);
    $('lap-record').textContent = time(board.list(recordKey())[0]?.ms);
  }
  function pause() {
    if (game.paused) return;
    game.paused = true;
    letGo();
    $('pause-music').append($('music'));
    $('pause').showModal();
  }
  // Closing by button or Esc both end up here.
  $('pause').addEventListener('close', () => { game.paused = false; });
  $('resume').onclick = () => $('pause').close();
  $('restart').onclick = () => { $('pause').close(); gridStart(); };
  $('end').onclick = () => { $('pause').close(); game.paused = false; finish(); }; // the close event arrives too late for finish()
  $('quit').onclick = toMenu;
  // The music controls sit in the pause window while it is open; playback is not touched.
  $('pause').addEventListener('close', () => $('music-home').append($('music')));

  function onLapEvent(event) {
    if (event.type === 'start') return;
    game.returning = 0.6; // every lap starts from rest, so none gains from the speed of the one before
    $('dip').className = 'down';
    if (event.type === 'cut') { toast('Lap not counted: you missed part of the track', 4); audio.play('cut'); }
    if (event.type === 'lap') {
      game.session.laps.push(event.ms);
      const place = board.add(recordKey(), {
        name: driver(), car: game.spec.name, ms: event.ms, date: new Date().toISOString(),
      });
      const lap = game.finishedLap;
      const best = ghosts.save(recordKey(), driver(), { ...lap, ms: event.ms });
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
    game.returning = 0; $('dip').className = '';
    letGo();
    const sum = R.summarise(game.session), n = sum.laps.length;
    const count = (k, one, many = `${one}s`) => `${k} ${k === 1 ? one : many}`;
    const times = (k) => ['', 'once', 'twice'][k] || `${k} times`;
    $('results-title').textContent = `${game.track.name}`;
    $('results-lead').textContent = `${game.spec.name}. ${describe()}. ` + (n ? `${count(n, 'lap')} finished. Best lap ${R.formatTime(sum.best)}.`
      : 'No full lap this time. Drive a whole lap, and your times will show here.');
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
    R.drawMap($('results-map').getContext('2d'), game.course, { line: 9, color: '#fff', edge: '#0b0c0f', marks: sum.tricky });
    $('results').showModal();
  }
  $('again').onclick = () => { $('results').close(); startRace(); };
  $('leave').onclick = toMenu;
  $('results').addEventListener('cancel', (e) => { e.preventDefault(); $('leave').click(); });

  function step() {
    const car = game.car, track = game.course;
    game.prev = { x: car.x, y: car.y, angle: car.angle };
    if (game.countdown > 0) {
      game.countdown -= STEP;
      const lit = 3 - Math.ceil(game.countdown); // Ready, then Set
      if (game.countdown <= 0) audio.play('go'); else if (lit > game.lit) audio.play('light');
      game.lit = lit;
      return;
    }

    const input = game.finished || game.returning > 0 ? parkingInput(car) : playerInput();
    game.braking = input.brake > 0;
    R.stepCar(car, input, track, STEP);
    game.impact = Math.max(game.impact || 0, car.impact);
    if (game.finished) return;
    if (game.returning > 0) { if ((game.returning -= STEP) <= 0) gridStart(true); return; }

    const t0 = game.clock;
    game.clock += STEP * 1000;
    const event = R.updateLap(game.timer, car.near.s, t0, game.clock);
    if (event && event.type === 'lap') game.finishedLap = game.recorder.finish(event.ms, game.spec.id, paintFor(game.spec));
    if (event) onLapEvent(event);
    if (game.returning > 0) { game.clock = event.ms ?? game.clock; return; }
    game.recorder.add(game.clock, car, R.lapProgress(game.timer, car.near.s));
    R.stepSession(game.session, car, STEP);

    const along = car.vx * Math.cos(car.near.angle) + car.vy * Math.sin(car.near.angle);
    game.wrongWay = along < -60 && car.speed > 60 ? game.wrongWay + STEP : 0;
    if (game.wrongWay > 1) { toast('Wrong way. Turn around', 1); game.wrongWay = 0; }
  }

  // ---------- Drawing ----------
  const ghostPose = (ms) => (prefs.ghost && game.ghost && game.clock > 0 && !game.finished ? R.ghostAt(game.ghost, ms) : null);

  function drawHud(now, ghost, lapMs) {
    $('lap-time').textContent = R.formatTime(lapMs);
    $('speed').textContent = Math.round(Math.abs(game.car.speed) * R.KMH);
    const showDelta = prefs.ghost && game.ghost && lapMs > 500 && !(game.returning > 0);
    if (showDelta) {
      const d = (lapMs - R.ghostTimeAt(game.ghost, R.lapProgress(game.timer, game.car.near.s))) / 1000;
      $('delta').textContent = `${Math.abs(d).toFixed(2)} s ${d <= 0 ? 'ahead of' : 'behind'} your best`;
      $('delta').className = d <= 0 ? 'ahead' : 'behind';
    } else { $('delta').textContent = ''; }
    const go = game.countdown <= 0;
    $('lights').hidden = game.clock > 1100;
    $('hud').classList.toggle('starting', !$('lights').hidden); // makes room for the lights
    document.querySelectorAll('#lights i').forEach((lamp, i) => { lamp.className = go ? 'green' : i < game.lit ? 'red' : ''; });
    $('lights-word').textContent = go ? 'Go' : ['', 'Ready', 'Set'][game.lit];
    if (now > toastUntil) $('toast').textContent = '';
    $('nitro').style.setProperty('--v', `${game.car.nitro * 100}%`);
    $('nitro').className = game.car.boosting ? 'on' : game.car.drifting ? 'charging' : '';
    R.drawMap(mini, game.course, { line: 10, edge: '#0b0c0f', ghost, car: { x: game.car.x, y: game.car.y, color: paintFor(game.spec).body } });
  }

  let last = performance.now(), debt = 0;
  function frame(now) {
    const elapsed = Math.max((now - last) / 1000, 0), dt = Math.min(elapsed, 0.1), racing = game.screen === 'race';
    last = now;
    game.impact = 0;
    if (!game.paused && racing && !moving) {
      debt += dt;
      while (debt >= STEP) { step(); debt -= STEP; }
    }
    const f = debt / STEP, car = game.car, p = game.prev;
    const lapMs = racing ? game.clock : 0; // from the green light
    const ghost = racing ? ghostPose(lapMs) : null, slot = $('map-slot');
    if (!racing) {
      view.renderGarage({ slot: slot.getBoundingClientRect(), calm: calm.matches, dragging: fingers.size > 0 }, elapsed);
      music.drive(null, dt);
      audio.update({ active: false });
      requestAnimationFrame(frame);
      return;
    }
    view.render({
      x: p.x + (car.x - p.x) * f, y: p.y + (car.y - p.y) * f, angle: p.angle + (car.angle - p.angle) * f,
      vx: car.vx, vy: car.vy, speed: car.speed, slip: car.slip, steer: car.steer, offRoad: car.offRoad, s: car.near.s,
      boosting: car.boosting, braking: game.braking, countdown: game.countdown, ghost, showLine: prefs.line,
      racing, finished: game.finished, paused: game.paused, camera: game.camera, lookBack: pressed('back'),
      dragging: fingers.size > 0, calm: calm.matches,
    }, elapsed);
    audio.update({ active: !game.paused && !moving, spec: game.driven, speed: car.speed, slip: car.slip, offRoad: car.offRoad,
      throttle: pressed('up'), brake: game.braking, boosting: car.boosting, countdown: game.countdown, impact: game.impact, rain: prefs.weather === 'rain' }, dt);
    music.drive(game.paused || game.finished ? null : Math.abs(car.speed) / (game.driven.topSpeed * 0.9), dt);
    $('hud').hidden = game.finished;
    if (racing && !game.finished) drawHud(now, ghost, lapMs);
    requestAnimationFrame(frame);
  }
  R.audio = audio; R.view = view; // handy from the browser console

  R.music = music;

  // Browsers hold sound back until the first click or key press.
  for (const type of ['pointerdown', 'keydown']) addEventListener(type, (e) => { if (!e.composedPath().includes($('music'))) music.resume(); }, { once: true, capture: true });
  R.bindMusicControls(music);
  const menu = R.createMenu({ game, prefs, savePrefs, view, board, trackFor, paintFor, env, recordKey, describe, driver, onRace: toRace });
  showMenu();
  showCamera();
  applyOptions();
  requestAnimationFrame(frame);
})(globalThis.RushIT);
