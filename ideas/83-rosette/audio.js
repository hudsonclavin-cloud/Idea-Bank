/* Rosette: sound, all of it synthesised with WebAudio (no files).
 *
 * Rules this file keeps:
 *   - nothing is created or played until unlock() is called from a user gesture;
 *   - it starts quiet (the master gain fades in over 0.8 s to a modest level);
 *   - every cue goes through a compressor and a soft clipper (the "hard limiter"), and at most 24 voices overlap;
 *   - every cue has a visual twin in game.js, listed beside it here.
 * The wall is a keyboard: bounce k plays the note of the wall arc it lands on (rosette.js noteOf), so a shot
 * that closes into a star plays a short tune that repeats. Each colour has its own instrument.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./fx.js'));
  else root.RosetteAudio = factory(root.RosetteFx);
})(typeof self !== 'undefined' ? self : this, function (Fx) {
  'use strict';

  const SCALE = [0, 2, 4, 7, 9]; // major pentatonic, in semitones: no note clashes with another
  const BASE = 261.6256; // C4
  /** Frequency of pentatonic step idx (5 steps per octave, idx 0 = C4). */
  function noteFreq(idx) {
    const oct = Math.floor(idx / 5);
    const deg = ((idx % 5) + 5) % 5;
    return BASE * Math.pow(2, (SCALE[deg] + 12 * oct) / 12);
  }
  /** The i-th pop of a shot climbs the scale and then holds at the top. */
  function popFreq(i) {
    return noteFreq(5 + Math.min(Math.max(0, i), 9));
  }
  /** One instrument per gem colour: partial ratios, their loudness, attack and decay in seconds. */
  const TIMBRES = [
    { name: 'bell', partials: [[1, 1, 'sine'], [2.76, 0.35, 'sine'], [5.4, 0.12, 'sine']], attack: 0.003, decay: 0.7 },
    { name: 'marimba', partials: [[1, 1, 'sine'], [4, 0.25, 'sine']], attack: 0.002, decay: 0.38 },
    { name: 'glass', partials: [[1, 1, 'sine'], [3, 0.3, 'sine'], [1.004, 0.5, 'sine']], attack: 0.004, decay: 0.9 },
    { name: 'pluck', partials: [[1, 1, 'triangle'], [2, 0.2, 'sine']], attack: 0.002, decay: 0.32 },
    { name: 'pad', partials: [[1, 1, 'sine'], [1.5, 0.3, 'sine'], [0.5, 0.4, 'sine']], attack: 0.02, decay: 0.8 },
  ];

  const STORAGE_KEY = 'rosette.muted';
  const store = {
    get() {
      try {
        return localStorage.getItem(STORAGE_KEY) === '1';
      } catch (e) {
        return false;
      }
    },
    set(v) {
      try {
        localStorage.setItem(STORAGE_KEY, v ? '1' : '0');
      } catch (e) {
        /* the choice just is not remembered */
      }
    },
  };

  const Sound = (function () {
    let ac = null;
    let input = null; // every cue connects here
    let master = null;
    let noise = null;
    let muted = store.get();
    const LEVEL = 0.32; // the master level once faded in: modest on purpose
    const voices = new Fx.VoiceBudget(24);
    const aimThrottle = new Fx.Throttle(14);
    const lockThrottle = new Fx.Throttle(5);

    function clipCurve() {
      const n = 1024;
      const c = new Float32Array(n);
      for (let i = 0; i < n; i++) c[i] = Fx.softClip(((i / (n - 1)) * 2 - 1) * 2.2) / Fx.softClip(2.2);
      return c;
    }

    /** Must be called from a user gesture. `override` lets a test hand in an OfflineAudioContext. */
    function unlock(override) {
      if (!ac) {
        if (override) ac = override;
        else {
          const AC = window.AudioContext || window.webkitAudioContext;
          if (!AC) return;
          try {
            ac = new AC();
          } catch (e) {
            ac = null;
            return;
          }
        }
        input = ac.createGain();
        const comp = ac.createDynamicsCompressor();
        comp.threshold.value = -16;
        comp.knee.value = 6;
        comp.ratio.value = 20;
        comp.attack.value = 0.002;
        comp.release.value = 0.12;
        const shaper = ac.createWaveShaper();
        shaper.curve = clipCurve();
        master = ac.createGain();
        master.gain.value = 0; // starts silent, fades in
        input.connect(comp);
        comp.connect(shaper);
        shaper.connect(master);
        master.connect(ac.destination);
        noise = ac.createBuffer(1, Math.floor(ac.sampleRate * 0.6), ac.sampleRate);
        const d = noise.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
        master.gain.setValueAtTime(0, ac.currentTime);
        master.gain.linearRampToValueAtTime(muted ? 0 : LEVEL, ac.currentTime + 0.8);
      }
      if (ac.state === 'suspended' && ac.resume) ac.resume().catch(() => {});
    }
    const ready = () => ac && (ac.state === 'running' || typeof ac.length === 'number') && !muted; // (an OfflineAudioContext has a length)

    function env(g, t, a, peak, d) {
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + a);
      g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
    }
    function panned(pan) {
      if (!ac.createStereoPanner) return null;
      const p = ac.createStereoPanner();
      p.pan.value = Fx.clamp(pan || 0, -0.8, 0.8);
      p.connect(input);
      return p;
    }
    function voice(freq, timbre, peak, pan, decayScale) {
      const t = ac.currentTime;
      const dec = timbre.decay * (decayScale || 1);
      if (!voices.allow(t, timbre.attack + dec)) return;
      const g = ac.createGain();
      env(g, t, timbre.attack, peak, dec);
      const p = panned(pan);
      g.connect(p || input);
      for (const [ratio, amp, type] of timbre.partials) {
        const o = ac.createOscillator();
        const og = ac.createGain();
        o.type = type;
        o.frequency.value = freq * ratio;
        og.gain.value = amp / timbre.partials.length;
        o.connect(og);
        og.connect(g);
        o.start(t);
        o.stop(t + timbre.attack + dec + 0.05);
      }
    }
    function sweep(type, f0, f1, dur, peak, pan) {
      const t = ac.currentTime;
      if (!voices.allow(t, dur)) return;
      const o = ac.createOscillator();
      const g = ac.createGain();
      o.type = type;
      o.frequency.setValueAtTime(f0, t);
      o.frequency.exponentialRampToValueAtTime(f1, t + dur);
      env(g, t, 0.004, peak, dur);
      o.connect(g);
      const p = panned(pan);
      g.connect(p || input);
      o.start(t);
      o.stop(t + dur + 0.05);
    }
    function whoosh(f0, f1, dur, peak) {
      const t = ac.currentTime;
      if (!voices.allow(t, dur)) return;
      const s = ac.createBufferSource();
      s.buffer = noise;
      const f = ac.createBiquadFilter();
      f.type = 'bandpass';
      f.Q.value = 1.2;
      f.frequency.setValueAtTime(f0, t);
      f.frequency.exponentialRampToValueAtTime(f1, t + dur);
      const g = ac.createGain();
      env(g, t, dur * 0.4, peak, dur * 0.6);
      s.connect(f);
      f.connect(g);
      g.connect(input);
      s.start(t, Math.random() * 0.2);
      s.stop(t + dur + 0.05);
    }

    return {
      unlock,
      get muted() {
        return muted;
      },
      get started() {
        return !!ac;
      },
      setMuted(m) {
        muted = m;
        store.set(m);
        if (master) master.gain.setTargetAtTime(m ? 0 : LEVEL, ac.currentTime, 0.03);
      },
      suspend() {
        if (ac && ac.state === 'running') ac.suspend().catch(() => {});
      },
      resume() {
        if (ac && ac.state === 'suspended') ac.resume().catch(() => {});
      },
      // visual twin of each cue is in brackets
      aimTick(t) {
        // [the dial's notch lights]
        if (!ready() || !aimThrottle.pass(t)) return;
        sweep('triangle', 2400, 1800, 0.022, 0.035);
      },
      lockIn(t, up) {
        // [a gem's halo lights or dims]
        if (!ready() || !lockThrottle.pass(t)) return;
        sweep('sine', up ? 660 : 520, up ? 880 : 400, 0.07, 0.05);
      },
      fire() {
        // [Pip squashes, a launch ring opens, the trail begins]
        if (!ready()) return;
        whoosh(500, 3200, 0.22, 0.12);
        sweep('sine', 180, 420, 0.12, 0.1);
      },
      bounce(note, pan) {
        // [the wall arc glows and Pip squashes against it]
        if (!ready()) return;
        voice(noteFreq(note), TIMBRES[1], 0.16, pan, 0.8);
      },
      take(colour) {
        // [Pip changes colour]
        if (!ready()) return;
        voice(noteFreq(10), TIMBRES[colour % TIMBRES.length], 0.1, 0, 0.5);
      },
      pop(colour, i, pan) {
        // [the gem bursts, a "+n" floats up, the cluster blooms]
        if (!ready()) return;
        voice(popFreq(i), TIMBRES[colour % TIMBRES.length], 0.2, pan);
      },
      stop() {
        // [Pip puffs out against the gem; the gem shakes]
        if (!ready()) return;
        sweep('sine', 330, 150, 0.22, 0.12);
      },
      star(n) {
        // [the star's name appears and the path glows closed]
        if (!ready()) return;
        for (let i = 0; i < 4; i++) setTimeout(() => ready() && voice(noteFreq(10 + i * 2), TIMBRES[2], 0.12, 0, 0.7), i * 70);
      },
      clear(stars) {
        // [banner, stars pop in, confetti]
        if (!ready()) return;
        const notes = [10, 12, 14, 15, 17];
        for (let i = 0; i < 3 + Math.min(2, stars); i++) setTimeout(() => ready() && voice(noteFreq(notes[i]), TIMBRES[0], 0.16, 0, 0.9), i * 95);
      },
      hint() {
        // [the dial glows gold and the aim slides]
        if (!ready()) return;
        voice(noteFreq(12), TIMBRES[4], 0.1, 0, 0.6);
        setTimeout(() => ready() && voice(noteFreq(14), TIMBRES[4], 0.1, 0, 0.6), 110);
      },
      ui() {
        // [the button presses in]
        if (!ready()) return;
        sweep('triangle', 900, 700, 0.04, 0.05);
      },
    };
  })();

  return { noteFreq, popFreq, TIMBRES, SCALE, Sound };
});
