/* Rosette: the safety rails and the juice arithmetic. Pure: no DOM, no clock.
 *
 * The page may not flash. Every effect that is bright, brief and local (a pop ring, a wall glow, a
 * launch ring) is "flash-class" and must ask the FlashGovernor first; if it is refused it is drawn as
 * a soft, slow glow instead (or not at all). The governor's promise, checked in fx.test.mjs for
 * thousands of random request streams, including a 1 kHz mash:
 *
 *   in any rolling second, no disc of radius radius/2 (in table-radius units) contains more than
 *   `max` granted flash-class effects, and no more than `globalMax` are granted anywhere.
 *
 * Coordinates are in units of the table radius, so the promise scales with the screen.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RosetteFx = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  class FlashGovernor {
    constructor(opts) {
      const o = opts || {};
      this.max = o.max === undefined ? 3 : o.max;
      this.radius = o.radius === undefined ? 0.45 : o.radius; // two grants closer than this share a budget
      this.globalMax = o.globalMax === undefined ? 6 : o.globalMax;
      this.span = 1; // seconds
      this.grants = [];
      this.refused = 0;
    }
    /** May a flash-class effect centred at (x, y) start at time t (seconds)? */
    request(t, x, y) {
      const keep = [];
      let near = 0;
      for (const g of this.grants) {
        if (g.t > t - this.span) {
          keep.push(g);
          if (Math.hypot(g.x - x, g.y - y) <= this.radius) near++;
        }
      }
      this.grants = keep;
      if (near >= this.max || keep.length >= this.globalMax) {
        this.refused++;
        return false;
      }
      keep.push({ t, x, y });
      return true;
    }
    reset() {
      this.grants = [];
      this.refused = 0;
    }
  }

  /** A particle list with a hard cap: once full, the oldest is dropped. */
  class ParticlePool {
    constructor(cap) {
      this.cap = cap;
      this.items = [];
      this.dropped = 0;
    }
    setCap(cap) {
      this.cap = cap;
      while (this.items.length > cap) {
        this.items.shift();
        this.dropped++;
      }
    }
    spawn(p) {
      if (this.items.length >= this.cap) {
        this.items.shift();
        this.dropped++;
      }
      this.items.push(p);
      return p;
    }
    clear() {
      this.items.length = 0;
    }
  }

  /** Screen shake from "trauma" in 0..1: smooth, bounded by maxPx and by 1 in rotation. Returns [dx, dy, roll]. */
  function shakeOffset(trauma, t, maxPx) {
    if (!(trauma > 0)) return [0, 0, 0];
    const s = trauma * trauma;
    const n = (f, k) => 0.5 * Math.sin(t * f + k) + 0.3 * Math.sin(t * f * 2.31 + k * 1.7) + 0.2 * Math.sin(t * f * 4.07 + k * 2.9);
    return [maxPx * s * n(21, 0), maxPx * s * n(23, 2.1), 0.012 * s * n(17, 4.4)];
  }

  /** What each switch position means. Calm is the visible "calm effects" switch (and the default under reduced motion). */
  function profile(calm) {
    return calm
      ? { particleCap: 70, particleScale: 0.3, shakePx: 0, hitStop: 0, glow: 0.45, drift: 0, pulse: 0, flashStrength: 0.5, slowMo: 1, confetti: 14 }
      : { particleCap: 260, particleScale: 1, shakePx: 5, hitStop: 0.045, glow: 1, drift: 1, pulse: 1, flashStrength: 1, slowMo: 0.35, confetti: 70 };
  }

  /** Lets a fire request through only when nothing is in flight and the cooldown since the last shot has passed. */
  class FireGate {
    constructor(cooldown) {
      this.cooldown = cooldown === undefined ? 0.3 : cooldown;
      this.busy = false;
      this.freeAt = 0;
      this.fired = 0;
    }
    tryFire(t) {
      if (this.busy || t < this.freeAt) return false;
      this.busy = true;
      this.fired++;
      return true;
    }
    end(t) {
      this.busy = false;
      this.freeAt = t + this.cooldown;
    }
  }

  /** At most `perSecond` passes in any rolling second. Used for aim ticks, sweep chimes and the like. */
  class Throttle {
    constructor(perSecond) {
      this.perSecond = perSecond;
      this.times = [];
    }
    pass(t) {
      this.times = this.times.filter((x) => x > t - 1);
      if (this.times.length >= this.perSecond) return false;
      this.times.push(t);
      return true;
    }
  }

  /** The soft clipper that sits after the compressor: |softClip(x)| < 1 for every x. */
  function softClip(x) {
    return Math.tanh(x);
  }

  /** Caps how many sounds overlap. Each voice has an end time; a new one is refused if the cap is full. */
  class VoiceBudget {
    constructor(max) {
      this.max = max;
      this.ends = [];
    }
    allow(t, duration) {
      this.ends = this.ends.filter((e) => e > t);
      if (this.ends.length >= this.max) return false;
      this.ends.push(t + duration);
      return true;
    }
  }

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const easeOutBack = (t) => {
    const c1 = 1.70158;
    const c3 = c1 + 1;
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
  };
  const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);

  return { FlashGovernor, ParticlePool, shakeOffset, profile, FireGate, Throttle, softClip, VoiceBudget, clamp, lerp, easeOutBack, easeOutCubic };
});
