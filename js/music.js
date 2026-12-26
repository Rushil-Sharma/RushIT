// Music player. The audio element lives outside the page, so playback carries on
// when screens change; the controls can be moved to wherever they are needed.
(function (R) {
  const FOLDER = 'songs/';
  const titleOf = (file) => file.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').trim();

  // saved: { song, volume, muted, playing }. save(state) is called when anything changes.
  function createMusic(files, saved, save, audio = new Audio()) {
    const songs = files.map((file) => ({ file, title: titleOf(file) }));
    const state = { song: 0, volume: 45, muted: false, playing: true, ...saved };
    const listeners = [];
    let failures = 0, problem = '';
    let at = Math.max(0, songs.findIndex((s) => s.file === state.song));
    audio.preload = 'metadata';
    const changed = () => { state.song = songs[at]?.file; save({ ...state }); listeners.forEach((f) => f()); };
    const apply = () => { audio.volume = (state.volume / 100) ** 1.5; audio.muted = state.muted; };
    const load = () => { if (songs[at]) audio.src = FOLDER + encodeURIComponent(songs[at].file); };

    function play() {
      if (!songs.length) return;
      state.playing = true;
      const p = audio.play();
      changed();
      if (p) p.catch(() => {}); // blocked until the first click, or the file failed: handled elsewhere
    }
    function pause() { state.playing = false; audio.pause(); changed(); }
    function choose(i, andPlay = true) {
      if (!songs.length) return;
      at = (i + songs.length) % songs.length; load();
      if (andPlay) play(); else changed();
    }
    audio.addEventListener('ended', () => choose(at + 1));
    audio.addEventListener('playing', () => { failures = 0; problem = ''; changed(); });
    audio.addEventListener('error', () => {
      problem = `Can't play ${songs[at]?.title}`; failures++;
      if (state.playing && failures < songs.length) choose(at + 1); else { state.playing = false; changed(); }
    });
    apply(); load();

    return {
      songs, play, pause, choose,
      next: () => choose(at + 1, state.playing), previous: () => choose(at - 1, state.playing),
      toggle: () => (audio.paused ? play() : pause()),
      resume() { if (state.playing && audio.paused) play(); }, // call on the first click or key press
      setVolume(v) { state.volume = v; if (v > 0) state.muted = false; apply(); changed(); },
      setMuted(m) { state.muted = m; apply(); changed(); },
      onChange(f) { listeners.push(f); f(); },
      get current() { return at; }, get playing() { return state.playing && !audio.paused; }, get muted() { return state.muted; },
      get volume() { return state.volume; }, get problem() { return problem; }, audio,
    };
  }

  R.createMusic = createMusic;
})(globalThis.RushIT = globalThis.RushIT || {});
