// Every sound is synthesised, so there are no audio files to load.
(function (R) {
  const GEARS = [0.17, 0.31, 0.47, 0.64, 0.82, 1.3]; // share of top speed where each gear runs out

  function createAudio() {
    let ctx = null, out, master, meter, n = {};
    let volume = 0.7, muted = false, awake = false;
    let gear = 0, rpm = 0.2, load = 0, shift = 0, popWait = 0, lastBoost = false;

    const set = (param, v, t = 0.05) => param.setTargetAtTime(v, ctx.currentTime, t);

    function start() { // browsers only allow sound after a click or key press
      if (ctx) { ctx.resume(); return; }
      const Ctx = globalThis.AudioContext || globalThis.webkitAudioContext;
      if (!Ctx) return;
      ctx = new Ctx();
      const squash = ctx.createDynamicsCompressor(); squash.threshold.value = -16; squash.ratio.value = 5;
      master = ctx.createGain(); master.gain.value = 0; meter = ctx.createAnalyser(); meter.fftSize = 2048;
      out = ctx.createGain(); out.connect(squash).connect(master).connect(meter).connect(ctx.destination);

      const buf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate), d = buf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      n.noise = buf;
      const hiss = (type, freq, q) => { // endless filtered noise with its own volume
        const src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
        src.buffer = buf; src.loop = true; src.playbackRate.value = 0.9 + Math.random() * 0.2;
        f.type = type; f.frequency.value = freq; f.Q.value = q; g.gain.value = 0;
        src.connect(f).connect(g).connect(out); src.start(0, Math.random() * 2);
        return { f, g };
      };
      n.wind = hiss('bandpass', 700, 0.4); n.roll = hiss('lowpass', 220, 0.5);
      n.gravel = hiss('bandpass', 420, 0.7); n.grit = hiss('highpass', 2600, 0.5);
      n.tyre = hiss('bandpass', 950, 7); n.tyre2 = hiss('bandpass', 1430, 9);
      n.brake = hiss('bandpass', 2300, 3); n.boost = hiss('bandpass', 1100, 0.8);
      n.rain = hiss('highpass', 1400, 0.3); n.drum = hiss('lowpass', 480, 0.4); n.spray = hiss('bandpass', 3400, 0.6);

      // Engine: two slightly detuned rich tones and a sub, roughened, then filtered by throttle
      const wave = ctx.createPeriodicWave(new Float32Array(10), new Float32Array([0, 1, 0.75, 0.5, 0.55, 0.3, 0.32, 0.16, 0.18, 0.1]));
      const shape = ctx.createWaveShaper(), curve = new Float32Array(1024);
      for (let i = 0; i < 1024; i++) curve[i] = Math.tanh((i / 512 - 1) * 2.6);
      shape.curve = curve;
      const mix = ctx.createGain(); mix.gain.value = 0.45;
      n.tones = [1, 1.007, 0.5].map((ratio) => {
        const o = ctx.createOscillator(), g = ctx.createGain();
        if (ratio === 0.5) o.type = 'sawtooth'; else o.setPeriodicWave(wave);
        g.gain.value = ratio === 0.5 ? 0.5 : 0.6; o.connect(g).connect(mix); o.start(); return { o, ratio, g };
      });
      n.muffle = ctx.createBiquadFilter(); n.muffle.type = 'lowpass'; n.muffle.Q.value = 1.1;
      n.engine = ctx.createGain(); n.engine.gain.value = 0;
      mix.connect(shape).connect(n.muffle).connect(n.engine).connect(out);
    }

    function burst({ freq = 500, to = freq, q = 1, gain = 0.5, time = 0.2, type = 'bandpass' }) {
      const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(), t = ctx.currentTime;
      s.buffer = n.noise; f.type = type; f.Q.value = q; f.frequency.setValueAtTime(freq, t); f.frequency.exponentialRampToValueAtTime(to, t + time);
      g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + time);
      s.connect(f).connect(g).connect(out); s.start(t, Math.random() * 1.5, time + 0.05);
    }
    function note(freq, wait, time, gain = 0.22, type = 'triangle') {
      const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + wait;
      o.type = type; o.frequency.value = freq; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.001, t + time); o.connect(g).connect(out); o.start(t); o.stop(t + time + 0.05);
    }
    const EVENTS = {
      light: () => note(440, 0, 0.25), go: () => note(880, 0, 0.6, 0.28),
      lap: () => { note(660, 0, 0.25); note(880, 0.12, 0.4); },
      record: () => [523, 659, 784, 1047].forEach((f, i) => note(f, i * 0.11, 0.5)),
      cut: () => { note(220, 0, 0.3, 0.2, 'square'); note(165, 0.16, 0.4, 0.2, 'square'); },
      hit: (force) => { const v = Math.min(1, 0.25 + force / 350); burst({ freq: 900, to: 90, gain: v, time: 0.3, q: 0.6 }); burst({ freq: 3200, to: 1500, gain: v * 0.35, time: 0.18, q: 4 }); },
    };
    const play = (name, value) => { if (ctx && awake) EVENTS[name](value); };

    // s: { active, speed, slip, throttle, brake, offRoad, boosting, countdown, impact, rain, spec }
    function update(s, dt) {
      if (!ctx) return;
      awake = s.active && !muted;
      set(master.gain, awake ? volume * 0.7 : 0, 0.06); // sits under the music
      if (!s.active) return;
      const v = Math.abs(s.speed), share = v / s.spec.topSpeed, waiting = s.countdown > 0;

      // Gears: change up when one runs out, down with some slack so it does not hunt
      if (gear < GEARS.length - 1 && share > GEARS[gear]) { gear++; shift = 0.13; if (s.throttle) burst({ freq: 260, to: 120, gain: 0.16 * s.spec.engine.growl, time: 0.12 }); }
      else if (gear > 0 && share < GEARS[gear - 1] * 0.86) { gear--; shift = 0.07; }
      shift = Math.max(0, shift - dt);
      const low = gear ? GEARS[gear - 1] * 0.62 : 0;
      let want = waiting ? (s.throttle ? 0.72 : 0.16) : 0.2 + 0.8 * Math.min(1.05, (share - low) / (Math.min(GEARS[gear], 1.05) - low));
      if (s.boosting) want += 0.08;
      rpm += (want - rpm) * (1 - Math.exp(-(waiting ? 5 : 16) * dt));
      load += ((s.throttle || s.boosting ? 1 : 0) - load) * (1 - Math.exp(-10 * dt));
      const { pitch, growl } = s.spec.engine, freq = pitch * (34 + rpm * 128);
      for (const t of n.tones) set(t.o.frequency, freq * t.ratio * (1 + (Math.random() - 0.5) * 0.02 * growl), 0.02);
      set(n.tones[2].g.gain, 0.25 + growl * 0.5);
      set(n.muffle.frequency, 260 + rpm * 900 + load * (900 + rpm * 2600), 0.04);
      set(n.engine.gain, (0.08 + 0.07 * rpm + 0.1 * load) * (shift > 0 ? 0.45 : 1), 0.03);

      // Lifting off at high revs crackles
      popWait -= dt;
      if (!s.throttle && !waiting && rpm > 0.5 && v > 150 && popWait < 0) { popWait = 0.06 + Math.random() * 0.22; burst({ freq: 240 + Math.random() * 300, to: 90, gain: 0.1 + growl * 0.22, time: 0.07, q: 1.5 }); }

      const slide = s.offRoad ? 0 : (s.rain ? 0.45 : 1) * Math.min(1, Math.max(0, Math.abs(s.slip) - 70) / 220);
      const stop = s.brake && s.speed > 40 && !s.offRoad ? Math.min(1, v / 500) : 0, wobble = Math.random();
      set(n.tyre.g.gain, slide * 0.75 + stop * 0.14); set(n.tyre2.g.gain, slide * 0.42);
      set(n.tyre.f.frequency, 830 + slide * 260 + wobble * 50); set(n.tyre2.f.frequency, 1300 + slide * 300 + wobble * 80);
      set(n.brake.g.gain, stop * 0.11); set(n.brake.f.frequency, 1700 + v * 1.2);
      set(n.wind.g.gain, 0.17 * Math.min(1.3, v / 700) ** 2); set(n.wind.f.frequency, 400 + v * 0.9);
      set(n.roll.g.gain, s.offRoad ? 0 : 0.2 * Math.min(1, v / 600));
      const loose = s.offRoad ? Math.min(1, v / 260) : 0;
      set(n.gravel.g.gain, loose * (0.55 + Math.random() * 0.5), 0.02); set(n.grit.g.gain, loose * Math.random() ** 3 * 0.4, 0.01);

      if (s.boosting && !lastBoost) burst({ freq: 300, to: 3200, gain: 0.5, time: 0.45, q: 0.8 });
      if (!s.boosting && lastBoost) burst({ freq: 2600, to: 400, gain: 0.25, time: 0.35, q: 1 });
      lastBoost = s.boosting;
      set(n.boost.g.gain, s.boosting ? 0.4 : 0, 0.08); set(n.boost.f.frequency, 900 + v);
      set(n.rain.g.gain, s.rain ? 0.05 : 0, 0.3); set(n.drum.g.gain, s.rain ? 0.16 + Math.random() * 0.05 : 0, 0.2);
      set(n.spray.g.gain, s.rain ? 0.16 * Math.min(1, v / 500) : 0); // tyres clearing water
      if (s.impact > 50) EVENTS.hit(s.impact);
    }

    function level() { // loudness right now, for checks
      if (!ctx) return 0;
      const d = new Float32Array(meter.fftSize); meter.getFloatTimeDomainData(d);
      return Math.sqrt(d.reduce((a, b) => a + b * b, 0) / d.length);
    }
    return { start, update, play, level, reset() { gear = 0; rpm = 0.2; }, setVolume(v) { volume = v; }, setMuted(m) { muted = m; } };
  }

  R.createAudio = createAudio;
})(globalThis.RushIT = globalThis.RushIT || {});
