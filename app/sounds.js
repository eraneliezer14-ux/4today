'use strict';
// All sounds are synthesized live with the Web Audio API: no audio files at all.
(function () {
  let ctx = null;
  let master = null;
  let muted = false;
  const log = [];

  function audio() {
    if (!ctx) {
      ctx = new (window.AudioContext || window.webkitAudioContext)();
      master = ctx.createGain();
      master.gain.value = 0.55;
      const comp = ctx.createDynamicsCompressor();
      master.connect(comp);
      comp.connect(ctx.destination);
    }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }

  function tone(freq, start, dur, opts = {}) {
    const c = audio();
    const t0 = c.currentTime + start;
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = opts.type || 'sine';
    osc.frequency.setValueAtTime(freq, t0);
    if (opts.to) osc.frequency.exponentialRampToValueAtTime(opts.to, t0 + (opts.slide || dur));
    const peak = opts.gain ?? 0.3;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(peak, t0 + (opts.attack || 0.008));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g);
    g.connect(master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.05);
  }

  function noise(start, dur, opts = {}) {
    const c = audio();
    const t0 = c.currentTime + start;
    const len = Math.ceil(c.sampleRate * dur);
    const buf = c.createBuffer(1, len, c.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    const src = c.createBufferSource();
    src.buffer = buf;
    const f = c.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = opts.q || 1.2;
    f.frequency.setValueAtTime(opts.from || 3000, t0);
    f.frequency.exponentialRampToValueAtTime(opts.to || 400, t0 + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(opts.gain || 0.35, t0 + dur * 0.25);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(f);
    f.connect(g);
    g.connect(master);
    src.start(t0);
    src.stop(t0 + dur + 0.05);
  }

  const library = {
    // Light "pop" when a task is added.
    add() {
      tone(420, 0, 0.12, { type: 'sine', to: 900, slide: 0.07, gain: 0.32 });
      tone(1250, 0.05, 0.1, { type: 'triangle', gain: 0.09 });
    },
    // Bright two-note chime when a task is checked.
    check() {
      tone(880, 0, 0.22, { type: 'triangle', gain: 0.28 });
      tone(1318.5, 0.075, 0.38, { type: 'triangle', gain: 0.26 });
      tone(2637, 0.075, 0.25, { type: 'sine', gain: 0.05 });
    },
    // Soft falling blip when a task is unchecked.
    uncheck() {
      tone(620, 0, 0.16, { type: 'triangle', to: 360, slide: 0.14, gain: 0.22 });
    },
    // Swoosh down when tasks are deleted.
    delete() {
      noise(0, 0.28, { from: 2600, to: 300, gain: 0.3, q: 0.9 });
      tone(240, 0, 0.2, { type: 'sine', to: 90, slide: 0.18, gain: 0.22 });
    },
    // Rising blip when a delete is undone.
    undo() {
      tone(500, 0, 0.12, { type: 'triangle', to: 760, slide: 0.1, gain: 0.2 });
      tone(1000, 0.08, 0.14, { type: 'sine', gain: 0.12 });
    },
    // Friendly "ding-dong" when a task's time arrives.
    remind() {
      tone(1046.5, 0, 0.45, { type: 'triangle', gain: 0.28 });
      tone(784, 0.28, 0.6, { type: 'triangle', gain: 0.26 });
      tone(2093, 0, 0.2, { type: 'sine', gain: 0.05 });
    },
    // Two soft clock ticks when a time is set.
    time() {
      tone(1500, 0, 0.05, { type: 'sine', gain: 0.12 });
      tone(1150, 0.09, 0.07, { type: 'sine', gain: 0.12 });
    },
    // Little tick when a dragged task is dropped.
    drop() {
      tone(700, 0, 0.06, { type: 'square', gain: 0.05 });
      tone(1400, 0.01, 0.05, { type: 'sine', gain: 0.08 });
    },
    // Happy fanfare when everything is done.
    celebrate() {
      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((f, i) => {
        tone(f, i * 0.11, 0.32, { type: 'triangle', gain: 0.26 });
        tone(f * 2, i * 0.11, 0.18, { type: 'sine', gain: 0.05 });
      });
      [1046.5, 1318.5, 1568].forEach((f) => tone(f, 0.48, 1.1, { type: 'triangle', gain: 0.16, attack: 0.02 }));
      [523.25, 783.99].forEach((f) => tone(f, 0.48, 1.2, { type: 'sine', gain: 0.14, attack: 0.02 }));
      for (let i = 0; i < 7; i++) tone(2000 + Math.random() * 2400, 0.55 + i * 0.07, 0.15, { type: 'sine', gain: 0.05 });
    },
  };

  window.Sounds = {
    play(name) {
      log.push(name);
      if (log.length > 200) log.shift();
      if (muted || !library[name]) return;
      try { library[name](); } catch (_) { /* sound is optional */ }
    },
    setMuted(v) { muted = !!v; },
    // Phones only allow sound after a touch: start the audio on the first tap.
    unlock() {
      const c = audio();
      const buf = c.createBuffer(1, 1, 22050);
      const src = c.createBufferSource();
      src.buffer = buf;
      src.connect(c.destination);
      src.start(0);
    },
    get muted() { return muted; },
    log,
  };
})();
