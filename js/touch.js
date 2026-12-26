// Driving controls for phones and tablets: pedals, and steering by buttons, a wheel or tilting. Laptops never see them.
(function (R) {
  R.STEERINGS = [['buttons', 'Buttons'], ['wheel', 'Wheel'], ['tilt', 'Tilt']];
  const FULL_WHEEL = 100, FULL_TILT = 26, DEAD_TILT = 1.5; // degrees

  // nav: navigator; media: does this media query match?
  function isHandheld(nav, media) {
    if (/Android|iPhone|iPad|iPod|Mobile/i.test(nav.userAgent)) return true;
    if (nav.maxTouchPoints > 1 && /Macintosh/.test(nav.userAgent)) return true; // iPads call themselves Macs
    return nav.maxTouchPoints > 0 && media('(pointer: coarse)') && !media('(any-pointer: fine)'); // no mouse or touchpad at all
  }

  // Degrees the right side of the screen is lower than the left, from the browser's orientation angles.
  function tiltOf(beta, gamma, screenAngle) {
    const k = Math.PI / 180, x = Math.cos(beta * k) * Math.sin(gamma * k), y = -Math.sin(beta * k); // which way is down, seen by the device
    const right = x * Math.cos(screenAngle * k) - y * Math.sin(screenAngle * k);
    return Math.asin(Math.max(-1, Math.min(1, right))) / k;
  }
  const tiltSteer = (deg) => Math.sign(deg) * Math.min(1, Math.max(0, Math.abs(deg) - DEAD_TILT) / (FULL_TILT - DEAD_TILT));

  function createTouch({ mode, onMode, say }) {
    const $ = (id) => document.getElementById(id), on = isHandheld(navigator, (q) => matchMedia(q).matches);
    if (!on) return { on, steer: () => 0, release() {}, enterRace() {} };
    document.body.classList.add('touch');
    if (!R.STEERINGS.some(([id]) => id === mode)) mode = 'buttons';
    let turn = 0, tilt = 0, grip = null, listening = false, heard = false, wait;

    // ---------- Wheel ----------
    const wheel = $('wheel'), face = wheel.firstElementChild;
    const bearing = (e) => { const r = wheel.getBoundingClientRect(); return Math.atan2(e.clientY - r.y - r.height / 2, e.clientX - r.x - r.width / 2) * 180 / Math.PI; };
    const show = () => { face.style.transform = `rotate(${turn}deg)`; };
    wheel.addEventListener('pointerdown', (e) => { e.preventDefault(); if (grip) return; wheel.setPointerCapture(e.pointerId); face.style.transition = ''; grip = { id: e.pointerId, last: bearing(e), sum: 0 }; });
    wheel.addEventListener('pointermove', (e) => {
      if (grip?.id !== e.pointerId) return;
      const now = bearing(e); grip.sum += ((now - grip.last + 540) % 360) - 180; grip.last = now;
      turn = Math.max(-FULL_WHEEL, Math.min(FULL_WHEEL, grip.sum)); show();
    });
    const letGo = () => { grip = null; turn = 0; face.style.transition = 'transform .15s'; show(); }; // springs back to straight ahead
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) wheel.addEventListener(type, (e) => { if (grip?.id === e.pointerId) letGo(); });

    // ---------- Tilt ----------
    function read(e) {
      if (e.beta === null || e.gamma === null) return;
      heard = true;
      const deg = tiltOf(e.beta, e.gamma, screen.orientation?.angle ?? window.orientation ?? 0);
      tilt += (tiltSteer(deg) - tilt) * 0.5; // takes the shake out of hands
      $('tilt').firstElementChild.style.left = `${50 + tilt * 50}%`;
    }
    const noTilt = (why) => { set('buttons'); say(why); };
    async function listen() { // must be called from a tap: iPhones ask for permission
      try {
        if (typeof DeviceOrientationEvent !== 'undefined' && DeviceOrientationEvent.requestPermission && !heard && await DeviceOrientationEvent.requestPermission() !== 'granted') return noTilt('Tilt steering needs permission to use motion. Buttons are on instead.');
      } catch { return noTilt('Tilt steering needs permission to use motion. Buttons are on instead.'); }
      if (!listening) { listening = true; addEventListener('deviceorientation', read); }
      clearTimeout(wait);
      wait = setTimeout(() => { if (!heard && mode === 'tilt') noTilt(isSecureContext ? 'This device reports no tilt. Buttons are on instead.' : 'Tilt works only on the https address. Buttons are on instead.'); }, 1500);
    }

    // ---------- Choosing ----------
    const pick = $('opt-steering');
    const choices = R.STEERINGS.map(([id, label]) => {
      pick.append(new Option(label, id));
      const box = Object.assign(document.createElement('input'), { type: 'radio', name: 'steering', value: id }), row = document.createElement('label'), text = document.createElement('span');
      text.textContent = label; row.append(box, text); $('steerings').append(row);
      box.onchange = () => choose(id);
      return box;
    });
    pick.onchange = () => choose(pick.value);
    function set(next) { mode = document.body.dataset.steering = pick.value = next; choices.forEach((c) => { c.checked = c.value === next; }); letGo(); onMode(next); }
    function choose(next) { set(next); if (next === 'tilt') listen(); }
    set(mode);

    return {
      on,
      steer: () => (mode === 'wheel' ? turn / FULL_WHEEL : mode === 'tilt' ? tilt : 0),
      release: letGo,
      enterRace() { // called from the tap on Race: full screen and sideways where the browser allows it
        if (mode === 'tilt') listen();
        const page = document.documentElement;
        if (!document.fullscreenElement) try { page.requestFullscreen?.({ navigationUI: 'hide' })?.then(() => screen.orientation?.lock?.('landscape'))?.catch(() => {}); } catch { /* plays in the page instead */ }
      },
    };
  }

  Object.assign(R, { isHandheld, tiltOf, tiltSteer, createTouch });
})(globalThis.RushIT = globalThis.RushIT || {});
