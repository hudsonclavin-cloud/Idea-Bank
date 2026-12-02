/* Rosette: rendering, input, effects and flow. The rules live in rosette.js, the safety rails in fx.js,
 * the sound in audio.js. The simulation runs in fixed 1/120 s steps, whatever the frame rate; drawing
 * just reads the state. Nothing here decides what pops: that is rosette.js's flight(). */
(() => {
  'use strict';
  const R = window.Rosette;
  const Fx = window.RosetteFx;
  const Sound = window.RosetteAudio.Sound;
  const { clamp, lerp, easeOutBack, easeOutCubic } = Fx;
  const DEG = R.DEG;
  const TAU = R.TAU;
  const BOARDS = R.LEVELS.length;
  const SIM_STEP = 1 / 120;
  const DEBUG = /[?&]debug/.test(location.search);

  const store = {
    get(k, d) {
      try {
        const v = localStorage.getItem('rosette.' + k);
        return v === null ? d : JSON.parse(v);
      } catch (e) {
        return d;
      }
    },
    set(k, v) {
      try {
        localStorage.setItem('rosette.' + k, JSON.stringify(v));
      } catch (e) {
        /* not remembered */
      }
    },
  };

  const mq = (q) => (window.matchMedia ? window.matchMedia(q) : { matches: false });
  const motionMQ = mq('(prefers-reduced-motion: reduce)');
  const darkMQ = mq('(prefers-color-scheme: dark)');
  let calmChoice = store.get('calm', null); // null: follow the system's reduced-motion setting
  let calm = calmChoice === null ? motionMQ.matches : !!calmChoice;
  let prof = Fx.profile(calm);
  if (motionMQ.addEventListener) {
    motionMQ.addEventListener('change', () => {
      if (calmChoice === null) setCalm(motionMQ.matches, false);
    });
  }

  // ------------------------------------------------------------------------------------ DOM
  const $ = (id) => document.getElementById(id);
  const app = $('app');
  const canvas = $('stage');
  let ctx = canvas.getContext('2d'); // (swapped for an offscreen context while a cached layer is painted)
  const el = {
    hud: $('hud'),
    tools: $('tools'),
    boardLabel: $('boardLabel'),
    boardSub: $('boardSub'),
    score: $('score'),
    scoreBox: $('scoreBox'),
    stars: $('stars'),
    coach: $('coach'),
    banner: $('banner'),
    announce: $('announce'),
    controls: $('controls'),
    fire: $('fireBtn'),
    fireLabel: $('fireLabel'),
    hint: $('hintBtn'),
    nudgeL: $('nudgeL'),
    nudgeR: $('nudgeR'),
    help: $('helpBtn'),
    mute: $('muteBtn'),
    calmBtn: $('calmBtn'),
    intro: $('intro'),
    start: $('startBtn'),
    summary: $('summary'),
    again: $('againBtn'),
    sumStars: $('sumStars'),
    sumScore: $('sumScore'),
    sumBest: $('sumBest'),
    sumNote: $('sumNote'),
    thumbs: $('thumbs'),
  };

  // ------------------------------------------------------------------------------------ palette
  let P = null;
  const rgbCache = {};
  function rgbOf(hex) {
    if (rgbCache[hex]) return rgbCache[hex];
    const h = hex.replace('#', '');
    const v = h.length === 3 ? h.split('').map((c) => parseInt(c + c, 16)) : [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
    return (rgbCache[hex] = v);
  }
  const rgba = (hex, a) => {
    const c = rgbOf(hex);
    return `rgba(${c[0]},${c[1]},${c[2]},${a})`;
  };
  function shade(hex, t) {
    // t > 0 lightens toward white, t < 0 darkens toward black
    const c = rgbOf(hex);
    const k = t > 0 ? 255 : 0;
    const a = Math.abs(t);
    return `rgb(${Math.round(c[0] + (k - c[0]) * a)},${Math.round(c[1] + (k - c[1]) * a)},${Math.round(c[2] + (k - c[2]) * a)})`;
  }
  function mixHex(a, b, t) {
    const A = rgbOf(a);
    const B = rgbOf(b);
    return `rgb(${Math.round(lerp(A[0], B[0], t))},${Math.round(lerp(A[1], B[1], t))},${Math.round(lerp(A[2], B[2], t))})`;
  }
  function readPalette() {
    const cs = getComputedStyle(document.documentElement);
    const v = (n, d) => cs.getPropertyValue(n).trim() || d;
    const dark = darkMQ.matches;
    P = {
      dark,
      bg0: v('--bg0', '#fff4e2'),
      bg1: v('--bg1', '#ffd6ea'),
      glow: v('--glow', '#ffffff'),
      ink: v('--ink', '#2b1245'),
      paper: v('--paper', '#fffaf3'),
      gold: v('--gold', '#ffb21f'),
      pip: v('--pip', '#ffd23f'),
      table0: v('--table0', '#ffffff'),
      table1: v('--table1', '#fff0f7'),
      shadow: v('--shadow', '#2b1245'),
      gem: [0, 1, 2, 3, 4].map((i) => v('--g' + i, ['#f0328c', '#ffa400', '#12c48c', '#1b9ff0', '#8450f0'][i])),
      outline: dark ? '#0a0420' : '#2b1245',
      white: '#ffffff',
    };
  }
  readPalette();

  // ------------------------------------------------------------------------------------ layout
  const L = { W: 0, H: 0, DPR: 1, cx: 0, cy: 0, Rv: 100, S: 90, rim: 8, dialY: 0, dialX0: 0, dialX1: 0, side: false, shiftX: 0 };
  let bgGrad = null;
  function layout(snap) {
    L.DPR = Math.min(2, window.devicePixelRatio || 1);
    L.W = Math.max(1, window.innerWidth);
    L.H = Math.max(1, window.innerHeight);
    canvas.width = Math.round(L.W * L.DPR);
    canvas.height = Math.round(L.H * L.DPR);
    const hudB = Math.max(el.hud.getBoundingClientRect().bottom, el.tools.getBoundingClientRect().bottom) || 70;
    const ctl = el.controls.getBoundingClientRect();
    L.side = ctl.left > L.W * 0.55 && ctl.top < L.H * 0.75;
    const top = hudB + 4;
    const bottom = L.side ? L.H - 10 : (ctl.top || L.H - 110) - 78;
    const left = 10;
    const right = L.side ? ctl.left - 12 : L.W - 10;
    L.Rv = Math.max(60, Math.min((bottom - top) / 2, (right - left) / 2, 360));
    L.baseCx = (left + right) / 2;
    const extra = Math.max(0, bottom - top - 2 * L.Rv);
    L.cyBase = top + L.Rv + extra * 0.5; // the table and its dial sit in the middle of the space between the HUD and the buttons
    L.cyIntro = top + L.Rv; // under the title card on a phone the table rides high, to leave room for the card
    L.rim = Math.max(9, L.Rv * 0.055);
    L.S = (L.Rv - L.rim) / (1 + R.BALL_R);
    const wide = L.W >= 900 || L.side;
    L.introCx = wide ? Math.min(L.W * 0.68, L.W - 12 - L.Rv) : L.baseCx;
    if (snap !== false || !L.cx) {
      L.cx = S.intro ? L.introCx : L.baseCx;
      L.cy = S.intro && !wide ? L.cyIntro : L.cyBase;
    }
    L.wide = wide;
    const dw = Math.min(L.W - 28, 520);
    L.dialX0 = L.W / 2 - dw / 2;
    L.dialX1 = L.W / 2 + dw / 2;
    L.dialH = 38;
    L.showDial = !L.side && L.cyBase + L.Rv + 24 + L.dialH <= (ctl.top || L.H) - 6;
    bgGrad = ctx.createLinearGradient(0, 0, 0, L.H);
    bgGrad.addColorStop(0, P.bg0);
    bgGrad.addColorStop(1, P.bg1);
    document.documentElement.style.setProperty('--intro-top', `${Math.round(L.cyIntro + L.Rv + 14)}px`);
    document.documentElement.style.setProperty('--banner-top', `${Math.round(L.cyBase - L.Rv * 0.5)}px`);
    el.coach.style.top = `${Math.round(hudB + 6)}px`;
  }
  const tx = (x) => L.cx + x * L.S;
  const ty = (y) => L.cy - y * L.S;

  // ------------------------------------------------------------------------------------ state
  const S = {
    mode: 'aim', // aim | flight | clearing | clear | summary
    intro: true,
    time: 0,
    acc: 0,
    run: null,
    board: null,
    aliveGems: [],
    aliveMask: 0,
    aliveVersion: 0,
    gems: [], // per-gem animation state
    shots: 0,
    hintUsed: false,
    psi: 22 * DEG,
    tween: null,
    flight: null,
    fl: null,
    preview: null,
    previewKey: '',
    lastTick: 0,
    chainShot: 0,
    nextBoard: null,
    demo: { t: 0, phase: 'tune', board: null, plan: null },
    ghost: null,
    keys: { left: 0, right: 0, shift: false },
    nudge: 0,
    nudgeT: 0,
    hist: [],
    aimSpeed: 0,
    lastPsi: 0,
    popsThisBoard: 0,
    clearAt: 0,
  };
  const gate = new Fx.FireGate(0.3);
  const gov = new Fx.FlashGovernor();
  const pool = new Fx.ParticlePool(prof.particleCap);
  const rings = [];
  const texts = [];
  const rimGlow = new Float32Array(R.NOTES);
  const pip = { x: 0, y: -1, visible: true, squash: 0, sx: 0, sy: 1, tint: -1, tintT: 0, look: [0, 1], blink: 3, spin: 0, happy: 0, vx: 0, vy: 1 };
  let trauma = 0;
  let hitStop = 0;
  let slow = 0;
  let pulse = 0;
  let zoom = 0;
  let coachUntil = 0;
  let bannerUntil = 0;
  let stats = { flashGranted: 0, flashSoft: 0 };
  const coachShown = new Set();

  // ------------------------------------------------------------------------------------ boards and runs
  function newBoardState(board) {
    S.board = board;
    S.aliveGems = board.gems.map(() => true);
    S.aliveMask = (1 << R.prepare(board).nComps) - 1;
    S.aliveVersion++;
    S.sw = null;
    S.gems = board.gems.map((g, i) => ({ born: S.time + 0.15 + i * 0.05, pop: -1, wob: 0, lit: 0, stopMark: 0, look: [0, 1], face: 'idle', hop: 0 }));
    S.shots = 0;
    S.hintUsed = false;
    S.hist = [];
    S.ghost = null;
    S.flight = null;
    S.fl = null;
    S.popsThisBoard = 0;
    S.previewKey = '';
    S.tween = null;
    rings.length = 0;
    texts.length = 0;
    pool.clear();
    pip.visible = true;
    pip.tint = -1;
    pip.tintT = 0;
    pip.squash = 0;
    pip.x = 0;
    pip.y = -1;
    gate.busy = false;
    gate.freeAt = 0;
  }

  function startPsi(seed, i) {
    const r = R.rng(seed * 31 + i * 7 + 5)();
    return (r < 0.5 ? 1 : -1) * (14 + (r * 91) % 20) * DEG;
  }

  function loadBoard(i) {
    const run = S.run;
    run.idx = i;
    const board = S.nextBoard && S.nextBoard.i === i ? S.nextBoard.board : R.generate(run.seed + i * 13, i);
    S.nextBoard = null;
    newBoardState(board);
    S.psi = startPsi(run.seed, i);
    S.mode = 'aim';
    syncHud(true);
    syncButtons();
    const intro = ['Drag sideways (or press ← →) to aim. The dotted path is exactly where Pip will go.', 'Pip pops one colour in a row. Touch a different colour and it stops there.', L.showDial ? 'Each colour needs its own shot. Gold stars on the dial mark narrow aims where the path closes into a star (+500).' : 'Each colour needs its own shot.'];
    if (i < intro.length) say(intro[i], 5.2, 'intro' + i);
    announce(`Board ${i + 1} of ${BOARDS}. ${board.gems.length} gems, par ${board.par}.`);
    app.setAttribute('aria-busy', 'false');
  }

  function newRun() {
    const m = /[?&]seed=(\d+)/.exec(location.search);
    const seed = m ? Number(m[1]) >>> 0 : 1 + Math.floor(Math.random() * 99999);
    S.run = { seed, idx: 0, score: 0, stars: 0, boards: [], bestChain: 0 };
    S.intro = false;
    app.dataset.intro = '0';
    el.intro.classList.add('hidden');
    el.summary.classList.add('hidden');
    layout(false);
    loadBoard(0);
  }

  function startDemo() {
    const board = R.generate(11, 1);
    newBoardState(board);
    S.demo = { t: 0, phase: 'tune', from: 28 * DEG, to: 0, board };
    const sw = R.sweep(board);
    const sol = R.solveFrom(sw, S.aliveMask);
    S.demo.plan = sol.plan;
    S.demo.step = 0;
    S.psi = 28 * DEG;
    S.mode = 'aim';
    S.intro = true;
    S.run = { seed: 0, idx: 0, score: 0, stars: 0, boards: [], bestChain: 0, demo: true };
    app.dataset.intro = '1';
  }

  // ------------------------------------------------------------------------------------ HUD, coach, banner
  const hudCache = {};
  function setText(node, key, html) {
    if (hudCache[key] === html) return;
    hudCache[key] = html;
    node.innerHTML = html;
  }
  function syncHud(force) {
    if (force) for (const k in hudCache) delete hudCache[k];
    const run = S.run;
    const b = S.board;
    if (!run || !b) return;
    setText(el.boardLabel, 'board', `Board ${run.idx + 1} <small>of ${BOARDS}</small>`);
    const done = S.mode === 'clear' || S.mode === 'clearing';
    setText(el.boardSub, 'sub', done ? `cleared in ${S.shots} &middot; par ${b.par}` : `shot ${S.shots + (S.mode === 'flight' ? 0 : 1)} &middot; par ${b.par}<span class="k"> &middot; ${b.K} bounces</span>`);
    const s = String(run.score);
    if (hudCache.score !== s) {
      hudCache.score = s;
      el.score.textContent = s;
      el.scoreBox.classList.remove('bump');
      void el.scoreBox.offsetWidth;
      if (!calm) el.scoreBox.classList.add('bump');
    }
    setText(el.stars, 'stars', `<b>★</b> ${run.stars} / ${BOARDS * 3}`);
  }
  function say(text, dur, id) {
    if (id) {
      if (coachShown.has(id)) return;
      coachShown.add(id);
    }
    el.coach.textContent = text;
    el.coach.classList.add('show');
    coachUntil = S.time + (dur || 3);
  }
  function hush() {
    el.coach.classList.remove('show');
    coachUntil = 0;
  }
  function banner(html, cls, dur) {
    el.banner.className = 'banner ' + (cls || '');
    el.banner.innerHTML = html;
    void el.banner.offsetWidth;
    el.banner.classList.add('show');
    bannerUntil = S.time + (dur || 1.6);
  }
  function announce(text) {
    el.announce.textContent = text;
  }
  function syncButtons() {
    const m = S.mode;
    const live = !S.intro;
    el.fire.disabled = !live || m === 'flight' || m === 'clearing';
    el.fire.classList.toggle('next', m === 'clear');
    el.fireLabel.textContent = m === 'clear' ? (S.run && S.run.idx >= BOARDS - 1 ? 'Finish' : 'Next board') : m === 'flight' ? 'Flying…' : 'Fire';
    el.hint.disabled = !live || m !== 'aim';
    el.hint.classList.toggle('nudge-me', m === 'aim' && S.shots >= 3 && !S.hintUsed);
    for (const b of [el.nudgeL, el.nudgeR]) b.disabled = !live || m === 'clear' || m === 'clearing';
  }

  // ------------------------------------------------------------------------------------ effects
  function setCalm(v, remember) {
    calm = v;
    if (remember) {
      calmChoice = v;
      store.set('calm', v);
    }
    prof = Fx.profile(calm);
    pool.setCap(prof.particleCap);
    el.calmBtn.setAttribute('aria-pressed', calm ? 'true' : 'false');
    el.calmBtn.setAttribute('aria-label', calm ? 'Calm effects: on' : 'Calm effects: off');
    if (calm) {
      trauma = 0;
      hitStop = 0;
      slow = 0;
      zoom = 0;
    }
  }

  /** Flash-class effects ask the governor. Returns the strength to draw with (0 to 1). */
  function flashAt(x, y, base) {
    const ok = gov.request(S.time, x, y);
    if (ok) stats.flashGranted++;
    else stats.flashSoft++;
    return (ok ? 1 : 0.25) * prof.flashStrength * (base === undefined ? 1 : base);
  }
  // The two dimmer rings (Pip taking a colour, Pip stopping) are not flash-class, but a shot that stops early lasts well under a
  // second, so they are held to 3 in any rolling second by a throttle of their own; beyond that they are drawn at a quarter strength.
  const dimRings = new Fx.Throttle(3);
  function dimAt(base) {
    return (dimRings.pass(S.time) ? 1 : 0.25) * prof.flashStrength * base;
  }
  function spawn(p) {
    return pool.spawn(p);
  }
  function burst(x, y, colour, n, speed, size, life) {
    const count = Math.round(n * prof.particleScale);
    for (let i = 0; i < count; i++) {
      const a = Math.random() * TAU;
      const sp = speed * (0.35 + Math.random() * 0.65);
      spawn({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: life * (0.6 + Math.random() * 0.5), max: life, size: size * (0.6 + Math.random() * 0.8), col: colour, kind: Math.random() < 0.35 ? 1 : 0, rot: Math.random() * TAU, g: 0.5 });
    }
  }
  function addRing(x, y, r0, r1, life, colour, w, strength) {
    if (strength <= 0.01) return;
    rings.push({ x, y, r0, r1, life, max: life, col: colour, w, strength });
    if (rings.length > 40) rings.shift();
  }
  function popText(x, y, text, colour, size) {
    texts.push({ x, y, text, col: colour, size, life: 1.1, max: 1.1 });
    if (texts.length > 14) texts.shift();
  }
  const snd = (fn) => {
    if (!S.intro) fn();
  };
  // a short buzz on phones that have one, off under calm effects; it never stands in for a sound or a sight
  const buzz = (pattern) => {
    if (calm || S.intro || !navigator.vibrate) return;
    try {
      navigator.vibrate(pattern);
    } catch (e) {
      /* not available */
    }
  };

  // ------------------------------------------------------------------------------------ flight
  function fire() {
    if (S.mode !== 'aim' || !gate.tryFire(S.time)) return false;
    if (S.tween) {
      S.psi = S.tween.to; // fired in the middle of a hint's slide: fire the hinted aim
      S.tween = null;
    }
    const psi = S.psi;
    S.shots++;
    S.hist.push(psi);
    S.flight = R.flight(S.board, psi, S.aliveGems);
    S.fl = { delay: 0.05, popIndex: 0, colour: -1, tTake: Infinity, stopped: false, pops: 0, points: 0, verts: [{ x: 0, y: -1, c: -1 }], lastK: 0, sparkAcc: 0, vis: 0 };
    S.mode = 'flight';
    S.ghost = null;
    hush();
    const [dx, dy] = [-Math.sin(psi), Math.cos(psi)];
    pip.squash = 1;
    pip.sx = dx;
    pip.sy = dy;
    pip.visible = true;
    pip.tint = -1;
    pip.tintT = 0;
    const g = flashAt(0, -1, 0.7);
    addRing(0, -1, 0.04, 0.3, 0.4, P.gold, 0.02, g);
    burst(0, -0.96, P.pip, 8, 0.7, 0.02, 0.45);
    snd(() => Sound.fire());
    trauma = Math.min(1, trauma + 0.1) * (prof.shakePx ? 1 : 0);
    syncButtons();
    syncHud();
    return true;
  }

  function handleEvent(ev) {
    const fl = S.fl;
    const b = S.board;
    if (ev.type === 'bounce') {
      const idx = ev.note;
      const strength = flashAt(ev.x, ev.y, 0.9);
      rimGlow[idx] = Math.max(rimGlow[idx], strength);
      pip.squash = 1;
      pip.sx = -ev.x;
      pip.sy = -ev.y;
      pulse = 1;
      burst(ev.x * 0.99, ev.y * 0.99, P.gem[idx % 5], 4, 0.5, 0.016, 0.35);
      addRing(ev.x, ev.y, 0.03, 0.17, 0.32, P.gem[idx % 5], 0.014, strength * 0.7);
      trauma = Math.min(1, trauma + 0.03);
      snd(() => Sound.bounce(idx, ev.x * 0.7));
    } else if (ev.type === 'take') {
      fl.colour = ev.colour;
      fl.tTake = ev.t;
      pip.tint = ev.colour;
      pip.tintT = 0;
      const g = b.gems[ev.gem];
      addRing(g.x, g.y, R.GEM_R, R.GEM_R * 2.2, 0.35, P.gem[ev.colour], 0.012, dimAt(0.35));
      snd(() => Sound.take(ev.colour));
      pip.happy = 0.4;
    } else if (ev.type === 'pop') {
      const g = b.gems[ev.gem];
      const gs = S.gems[ev.gem];
      const i = fl.popIndex++;
      gs.pop = S.time;
      gs.face = 'pop';
      S.aliveGems[ev.gem] = false;
      S.aliveVersion++;
      fl.pops++;
      const pts = R.POP_POINTS * (i + 1);
      fl.points += pts;
      S.run.score += pts;
      S.popsThisBoard++;
      const col = P.gem[g.c];
      const strength = flashAt(g.x, g.y, ev.kind === 'direct' ? 1 : 0.8);
      addRing(g.x, g.y, R.GEM_R * 0.8, R.GEM_R * 3.2, 0.5, col, 0.02, strength);
      if (strength > 0.4) addRing(g.x, g.y, R.GEM_R * 0.5, R.GEM_R * 1.8, 0.28, P.white, 0.012, strength * 0.7);
      burst(g.x, g.y, col, ev.kind === 'direct' ? 14 : 9, 0.9, 0.022, 0.7);
      popText(g.x, g.y + R.GEM_R * (1.4 + 1.1 * (i % 3)), `+${pts}`, col, 17 + Math.min(i, 8));
      snd(() => Sound.pop(g.c, i, g.x * 0.8));
      if (ev.kind === 'direct') buzz(8);
      trauma = Math.min(1, trauma + 0.05 + 0.012 * i) * (prof.shakePx ? 1 : 0);
      pulse = 1;
      pip.happy = 0.5;
      if (ev.kind === 'direct' && prof.hitStop && (R.prepare(b).members[R.prepare(b).comp[ev.gem]].length > 1 || nAlive() <= 1)) hitStop = prof.hitStop;
      if (nAlive() === 0 && prof.slowMo < 1) slow = 0.7;
      if (nAlive() === 0) zoom = 1;
    } else if (ev.type === 'stop') {
      fl.stopped = true;
      const g = b.gems[ev.gem];
      const gs = S.gems[ev.gem];
      gs.wob = 1;
      gs.stopMark = 1;
      gs.face = 'bonk';
      pip.visible = false;
      const col = fl.colour >= 0 ? P.gem[fl.colour] : P.pip;
      burst(g.x, g.y, col, 10, 0.6, 0.02, 0.5);
      addRing(g.x, g.y, R.GEM_R * 0.8, R.GEM_R * 2.0, 0.4, P.paper, 0.014, dimAt(0.5));
      snd(() => Sound.stop());
      trauma = Math.min(1, trauma + 0.04) * (prof.shakePx ? 1 : 0);
    }
  }

  function nAlive() {
    let n = 0;
    for (const a of S.aliveGems) if (a) n++;
    return n;
  }

  function stepFlight(dt) {
    const fl = S.fl;
    const f = S.flight;
    if (!f) return;
    if (fl.delay > 0) {
      fl.delay -= dt;
      return;
    }
    if (hitStop > 0) {
      hitStop -= dt;
      return;
    }
    const ts = slow > 0 ? prof.slowMo : 1;
    if (slow > 0) slow -= dt;
    for (const ev of f.advance(dt * ts)) handleEvent(ev);
    const tp = Math.min(f.t, f.pathEnd);
    {
      const p = R.positionAt(f.geometry, tp);
      pip.x = p[0];
      pip.y = p[1];
      const k = p[2];
      const g = f.geometry;
      pip.vx = g.pts[2 * k + 2] - g.pts[2 * k];
      pip.vy = g.pts[2 * k + 3] - g.pts[2 * k + 1];
      // vertices of the trail: the corners passed, then the live point
      while (fl.lastK <= k && fl.lastK < g.K) {
        if (fl.lastK > 0) fl.verts.push({ x: g.pts[2 * fl.lastK], y: g.pts[2 * fl.lastK + 1], c: fl.colour });
        fl.lastK++;
      }
      // sparkles along the path
      fl.sparkAcc += dt * 70 * prof.particleScale;
      while (fl.sparkAcc >= 1 && !fl.stopped) {
        fl.sparkAcc -= 1;
        const col = fl.colour >= 0 ? P.gem[fl.colour] : P.pip;
        spawn({ x: pip.x + (Math.random() - 0.5) * 0.02, y: pip.y + (Math.random() - 0.5) * 0.02, vx: (Math.random() - 0.5) * 0.1, vy: (Math.random() - 0.5) * 0.1, life: 0.5, max: 0.5, size: 0.011 + Math.random() * 0.008, col, kind: 0, rot: 0, g: 0 });
      }
    }
    if (f.done()) finishShot();
  }

  function finishShot() {
    const f = S.flight;
    const fl = S.fl;
    // the ghost of the shot stays on the table until the next one
    const verts = fl.verts.slice();
    const end = R.positionAt(f.geometry, Math.min(f.pathEnd, f.duration));
    verts.push({ x: end[0], y: end[1], c: fl.colour });
    S.ghost = { verts, colour: fl.colour, star: f.star && fl.pops > 0 ? f.star : null, born: S.time };
    S.run.boards[S.run.idx] = S.run.boards[S.run.idx] || { gems: S.board.gems, K: S.board.K, shots: [] };
    S.run.boards[S.run.idx].shots.push({ psi: S.hist[S.hist.length - 1], colour: fl.colour, pops: fl.pops });
    S.run.bestChain = Math.max(S.run.bestChain, fl.pops);
    S.aliveMask = 0;
    const P0 = R.prepare(S.board);
    S.aliveGems.forEach((a, i) => {
      if (a) S.aliveMask |= 1 << P0.comp[i];
    });
    S.aliveVersion++;
    pip.visible = true;
    pip.x = 0;
    pip.y = -1;
    pip.tint = -1;
    gate.end(S.time);
    if (S.ghost.star && !S.intro) {
      const st = S.ghost.star;
      S.run.score += R.STAR_BONUS;
      banner(`${cap(st.name)}!<small>the path closed &middot; +${R.STAR_BONUS}</small>`, 'star', 2.1);
      snd(() => Sound.star(st.n));
      announce(`${st.name}, ${R.STAR_BONUS} bonus points.`);
      burst(0, 0, P.gem[(st.n + st.m) % 5], 26, 1.2, 0.02, 0.9);
    } else if (fl.pops >= 4 && !S.intro) {
      banner(`${fl.pops} pops!`, 'soft', 1.2);
    }
    if (fl.pops === 0 && !fl.stopped && !S.intro) say('That path touched nothing. Try another aim.', 2.4);
    if (nAlive() === 0) {
      S.mode = S.intro ? 'clear' : 'clearing';
      S.clearAt = S.time + 0.9;
    } else {
      S.mode = 'aim';
      if (fl.stopped && S.shots <= 3 && !S.intro) say('Stopped! Pip met a different colour. Change the aim so the first gem it touches is the colour you want.', 4.2, 'stop');
    }
    S.flight = null;
    syncButtons();
    syncHud();
  }
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

  function onBoardClear() {
    const run = S.run;
    const par = S.board.par;
    const stars = R.starsFor(S.shots, par, S.hintUsed);
    run.stars += stars;
    run.score += stars * R.BOARD_STAR_POINTS;
    run.boards[run.idx].stars = stars;
    S.mode = 'clear';
    pip.happy = 1.5;
    const star = '★'.repeat(stars) + '☆'.repeat(3 - stars);
    banner(`Board clear!<br><span style="letter-spacing:.12em">${star}</span><small>${S.shots} ${S.shots === 1 ? 'shot' : 'shots'} &middot; par ${par}${S.hintUsed ? ' &middot; hint used' : ''}</small>`, '', 99);
    snd(() => Sound.clear(stars));
    buzz([16, 40, 16]);
    confetti(stars);
    announce(`Board cleared in ${S.shots} shots, par ${par}. ${stars} stars.`);
    syncButtons();
    syncHud();
    // build the next board now, while the player admires this one
    if (run.idx < BOARDS - 1) {
      const i = run.idx + 1;
      setTimeout(() => {
        if (S.run === run) S.nextBoard = { i, board: R.generate(run.seed + i * 13, i) };
      }, 60);
    }
  }

  function confetti(stars) {
    const n = Math.round(prof.confetti * (0.6 + 0.2 * stars));
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU;
      const sp = 0.5 + Math.random() * 1.1;
      spawn({ x: 0, y: -0.2, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp + 0.9, life: 1.5 + Math.random() * 0.8, max: 2.1, size: 0.02 + Math.random() * 0.016, col: P.gem[i % 5], kind: 3, rot: Math.random() * TAU, g: 1.4 });
    }
  }

  function goNext() {
    if (S.mode !== 'clear') return;
    el.banner.classList.remove('show');
    if (S.run.idx < BOARDS - 1) loadBoard(S.run.idx + 1);
    else showSummary();
  }

  function showSummary() {
    S.mode = 'summary';
    const run = S.run;
    const prev = store.get('best', { score: 0, stars: 0 });
    const best = { score: Math.max(prev.score, run.score), stars: Math.max(prev.stars, run.stars) };
    store.set('best', best);
    el.sumStars.textContent = String(run.stars);
    el.sumScore.textContent = run.score.toLocaleString('en');
    el.sumBest.textContent = best.score.toLocaleString('en');
    el.sumNote.textContent = run.score >= prev.score && prev.score > 0 ? 'A new best run.' : run.stars >= BOARDS * 3 ? 'Every board at par or better. Perfect.' : `Best chain this run: ${run.bestChain} pops in one shot.`;
    el.thumbs.innerHTML = '';
    run.boards.forEach((rec) => el.thumbs.appendChild(thumb(rec)));
    el.summary.classList.remove('hidden');
    app.dataset.intro = '2';
    hush();
    syncButtons();
    announce(`Run complete. ${run.stars} of ${BOARDS * 3} stars, ${run.score} points.`);
  }

  function thumb(rec) {
    const c = document.createElement('canvas');
    const n = 124;
    c.width = n;
    c.height = n;
    c.setAttribute('role', 'img');
    c.setAttribute('aria-label', `A board drawn with ${rec.shots.length} shots`);
    const g = c.getContext('2d');
    const s = (n / 2 - 7) / 1.04;
    const px = (x) => n / 2 + x * s;
    const py = (y) => n / 2 - y * s;
    g.lineCap = 'round';
    rec.shots.forEach((sh, si) => {
      const geo = R.geometry(sh.psi, rec.K);
      const col = sh.colour >= 0 ? P.gem[sh.colour] : P.gold;
      g.strokeStyle = rgba(col, 0.85);
      g.lineWidth = 2.2;
      g.beginPath();
      for (let k = 0; k <= rec.K; k++) {
        if (k === 0) g.moveTo(px(geo.pts[0]), py(geo.pts[1]));
        else g.lineTo(px(geo.pts[2 * k]), py(geo.pts[2 * k + 1]));
      }
      g.stroke();
      void si;
    });
    rec.gems.forEach((gm) => {
      g.fillStyle = P.gem[gm.c];
      g.beginPath();
      g.arc(px(gm.x), py(gm.y), 4.2, 0, TAU);
      g.fill();
    });
    return c;
  }

  // ------------------------------------------------------------------------------------ preview
  function updatePreview() {
    const key = S.psi.toFixed(5) + '|' + S.aliveVersion + '|' + (S.board ? S.board.seed : 0);
    if (key === S.previewKey) return;
    S.previewKey = key;
    const prev = S.preview;
    S.preview = R.resolveShot(S.board, S.psi, S.aliveGems);
    const n = S.preview.pops.length;
    if (prev && S.mode === 'aim' && !S.intro) {
      const pn = prev.pops.length;
      if (n > pn) snd(() => Sound.lockIn(S.time, true));
      else if (n < pn) snd(() => Sound.lockIn(S.time, false));
    }
  }

  // ------------------------------------------------------------------------------------ aim input
  function setPsi(v, quiet) {
    const before = S.psi;
    S.psi = clamp(v, -R.PSI_MAX, R.PSI_MAX);
    S.tween = null;
    if (!quiet && Math.floor(before / DEG) !== Math.floor(S.psi / DEG)) snd(() => Sound.aimTick(S.time));
  }
  const canAim = () => S.mode === 'aim' && !S.intro && !S.helpOpen;

  const drag = { id: -1, x: 0, y0: 0 };
  const DEG_PER_PX = 0.2;
  canvas.addEventListener('pointerdown', (e) => {
    if (!canAim()) return;
    drag.id = e.pointerId;
    drag.x = e.clientX;
    drag.y0 = e.clientY;
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch (err) {
      /* not essential */
    }
    e.preventDefault();
  });
  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerId !== drag.id) return;
    if (!canAim()) return;
    const dx = e.clientX - drag.x;
    drag.x = e.clientX;
    // drag away from where you started and the aim gets finer: 1x up close, down to 0.1x far away
    const fine = clamp(1 - Math.abs(e.clientY - drag.y0) / 280, 0.1, 1);
    setPsi(S.psi - dx * DEG_PER_PX * fine * DEG);
  });
  const endDrag = (e) => {
    if (e.pointerId === drag.id) drag.id = -1;
  };
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);
  let wheelAt = 0;
  canvas.addEventListener(
    'wheel',
    (e) => {
      if (!canAim()) return;
      e.preventDefault();
      if (S.time - wheelAt < 0.02) return;
      wheelAt = S.time;
      setPsi(S.psi - Math.sign(e.deltaY) * (e.shiftKey ? 0.05 : 0.25) * DEG);
    },
    { passive: false },
  );

  function holdNudge(dir) {
    S.nudge = dir;
    S.nudgeT = 0;
    if (dir && canAim()) setPsi(S.psi + dir * 0.2 * DEG);
  }
  for (const [btn, dir] of [[el.nudgeL, 1], [el.nudgeR, -1]]) {
    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      btn.classList.add('down');
      holdNudge(dir);
    });
    const up = () => {
      btn.classList.remove('down');
      if (S.nudge === dir) S.nudge = 0;
    };
    btn.addEventListener('pointerup', up);
    btn.addEventListener('pointerleave', up);
    btn.addEventListener('pointercancel', up);
    btn.addEventListener('click', (e) => {
      if (e.detail === 0 && canAim()) setPsi(S.psi + dir * 0.2 * DEG); // keyboard activation
    });
  }

  function primary() {
    Sound.unlock();
    if (S.helpOpen) return closeHelp();
    if (S.intro) return newRun();
    if (S.mode === 'aim') return fire();
    if (S.mode === 'clear') return goNext();
    if (S.mode === 'summary') return newRun();
  }
  el.start.addEventListener('click', () => primary());
  el.again.addEventListener('click', () => primary());
  el.fire.addEventListener('click', () => {
    Sound.unlock();
    snd(() => Sound.ui());
    primary();
  });
  el.hint.addEventListener('click', () => doHint());
  el.help.addEventListener('click', () => {
    Sound.unlock();
    openHelp();
  });
  function openHelp() {
    if (S.intro) return;
    // the help is the title card again, over the live board
    el.intro.classList.remove('hidden');
    el.start.innerHTML = 'Back to the board <kbd>Esc</kbd>';
    app.dataset.help = '1';
    S.helpOpen = true;
  }
  function closeHelp() {
    if (!S.helpOpen) return;
    S.helpOpen = false;
    app.dataset.help = '0';
    el.intro.classList.add('hidden');
  }
  function syncMute() {
    el.mute.setAttribute('aria-pressed', Sound.muted ? 'true' : 'false');
    el.mute.setAttribute('aria-label', Sound.muted ? 'Unmute sound' : 'Mute sound');
  }
  el.mute.addEventListener('click', () => {
    Sound.unlock();
    Sound.setMuted(!Sound.muted);
    syncMute();
    if (!Sound.muted) snd(() => Sound.ui());
  });
  el.calmBtn.addEventListener('click', () => {
    Sound.unlock();
    setCalm(!calm, true);
    snd(() => Sound.ui());
  });
  syncMute();
  setCalm(calm, false);

  function doHint() {
    if (!canAim()) return;
    S.sw = S.sw || R.sweep(S.board);
    const sol = R.solveFrom(S.sw, S.aliveMask);
    if (!sol.plan.length) return;
    S.hintUsed = true;
    S.tween = { from: S.psi, to: sol.plan[0].psi, t: 0, dur: calm ? 0.01 : 0.6 };
    const n = R.popcount(sol.plan[0].mask);
    say(`Hint: this aim pops ${n === 1 ? 'a cluster' : n + ' clusters'}, with ${sol.par} ${sol.par === 1 ? 'shot' : 'shots'} to go. (Hints cap the board at two stars.)`, 4.2);
    snd(() => Sound.hint());
    syncButtons();
  }

  // A button that was clicked with a pointer (e.detail > 0; a keyboard activation has 0) lets go of focus, so Space fires
  // instead of pressing that button a second time. A button reached with Tab keeps focus and Space presses it, as expected.
  document.addEventListener('click', (e) => {
    const b = e.detail > 0 && e.target && e.target.closest ? e.target.closest('button') : null;
    if (b && b.blur) b.blur();
  });

  // keyboard
  window.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const k = e.key;
    const onButton = e.target && e.target.closest && e.target.closest('button');
    if (k === 'ArrowLeft' || k === 'a' || k === 'A') {
      e.preventDefault();
      if (!e.repeat && canAim()) {
        S.keys.left = S.time;
        setPsi(S.psi + (e.shiftKey ? 0.05 : 0.2) * DEG);
      }
    } else if (k === 'ArrowRight' || k === 'd' || k === 'D') {
      e.preventDefault();
      if (!e.repeat && canAim()) {
        S.keys.right = S.time;
        setPsi(S.psi - (e.shiftKey ? 0.05 : 0.2) * DEG);
      }
    } else if (k === ' ' || k === 'Enter') {
      if (onButton) return; // a focused button handles its own click
      e.preventDefault();
      if (!e.repeat) primary();
    } else if (k === 'h' || k === 'H') {
      if (!e.repeat) doHint();
    } else if (k === 'm' || k === 'M') {
      if (!e.repeat) el.mute.click();
    } else if (k === 'c' || k === 'C') {
      if (!e.repeat) el.calmBtn.click();
    } else if (k === 'Escape') {
      closeHelp();
    } else if (k === '?' || k === '/') {
      openHelp();
    }
    S.keys.shift = e.shiftKey;
  });
  window.addEventListener('keyup', (e) => {
    const k = e.key;
    if (k === 'ArrowLeft' || k === 'a' || k === 'A') S.keys.left = 0;
    if (k === 'ArrowRight' || k === 'd' || k === 'D') S.keys.right = 0;
    S.keys.shift = e.shiftKey;
  });
  window.addEventListener('blur', () => {
    S.keys.left = S.keys.right = 0;
    S.nudge = 0;
  });
  for (const type of ['pointerdown', 'keydown', 'touchend']) window.addEventListener(type, () => Sound.unlock(), { capture: true, passive: true });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) Sound.suspend();
    else Sound.resume();
  });
  window.addEventListener('resize', () => layout(true));

  // ------------------------------------------------------------------------------------ simulation step
  function simStep(dt) {
    S.time += dt;
    // smooth held-key and held-button aiming: gentle at first, faster the longer it is held
    if (canAim()) {
      const hold = (since) => (since ? Math.max(0, S.time - since - 0.16) : -1);
      for (const [since, dir] of [[S.keys.left, 1], [S.keys.right, -1]]) {
        const h = hold(since);
        if (h >= 0) setPsi(S.psi + dir * (S.keys.shift ? 3 : Math.min(40, 5 + 60 * h)) * DEG * dt, false);
      }
      if (S.nudge) {
        S.nudgeT += dt;
        if (S.nudgeT > 0.22) setPsi(S.psi + S.nudge * Math.min(30, 4 + 40 * (S.nudgeT - 0.22)) * DEG * dt);
      }
      if (S.tween) {
        S.tween.t += dt;
        const u = clamp(S.tween.t / S.tween.dur, 0, 1);
        S.psi = lerp(S.tween.from, S.tween.to, easeOutCubic(u));
        if (u >= 1) S.tween = null;
      }
    }
    if (S.intro) demoStep(dt);
    if (S.mode === 'flight') stepFlight(dt);
    if (S.mode === 'clearing' && S.time >= S.clearAt) onBoardClear();
    if (S.board) updatePreview();
    // how fast the aim is moving, smoothed: the dotted path fades while it is being flicked about (see drawPreview)
    S.aimSpeed += (Math.abs(S.psi - S.lastPsi) / dt - S.aimSpeed) * (1 - Math.exp(-dt / 0.06));
    S.lastPsi = S.psi;

    // gems: lit smoothing, wobble, pop timers
    const pv = S.preview;
    if (S.board && pv) {
      const popSet = new Set(pv.pops.map((p) => p.gem));
      const k = 1 - Math.exp(-dt / 0.09);
      S.gems.forEach((gs, i) => {
        const want = S.aliveGems[i] && S.mode === 'aim' && popSet.has(i) ? 1 : 0;
        gs.lit += (want - gs.lit) * k;
        const stopWant = S.aliveGems[i] && S.mode === 'aim' && pv.stop && pv.stop.gem === i ? 1 : 0;
        gs.stopMark += (stopWant - gs.stopMark) * k * (stopWant ? 1 : 0.35);
        gs.wob = Math.max(0, gs.wob - dt * 2.2);
        if (S.aliveGems[i] && gs.face !== 'idle' && gs.wob <= 0 && gs.pop < 0) gs.face = 'idle';
        // eyes look at Pip (or where the aim comes from)
        const g = S.board.gems[i];
        const tx_ = pip.x - g.x;
        const ty_ = pip.y - g.y;
        const m = Math.hypot(tx_, ty_) || 1;
        gs.look[0] += (tx_ / m - gs.look[0]) * 0.2;
        gs.look[1] += (ty_ / m - gs.look[1]) * 0.2;
      });
    }
    // pip
    pip.squash = Math.max(0, pip.squash - dt / 0.16);
    pip.happy = Math.max(0, pip.happy - dt);
    pip.tintT = Math.min(1, pip.tintT + dt / 0.1);
    pip.blink -= dt;
    if (pip.blink < -0.12) pip.blink = 2 + Math.random() * 3;
    if (S.mode === 'aim' || S.mode === 'clear' || S.mode === 'clearing') {
      const d = [-Math.sin(S.psi), Math.cos(S.psi)];
      pip.look[0] += (d[0] - pip.look[0]) * 0.25;
      pip.look[1] += (d[1] - pip.look[1]) * 0.25;
    }
    // particles, rings, texts
    const items = pool.items;
    for (let i = items.length - 1; i >= 0; i--) {
      const p = items[i];
      p.life -= dt;
      if (p.life <= 0) {
        items.splice(i, 1);
        continue;
      }
      p.vy -= p.g * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += dt * 6;
    }
    for (let i = rings.length - 1; i >= 0; i--) {
      rings[i].life -= dt;
      if (rings[i].life <= 0) rings.splice(i, 1);
    }
    for (let i = texts.length - 1; i >= 0; i--) {
      texts[i].life -= dt;
      texts[i].y += 0.28 * dt;
      if (texts[i].life <= 0) texts.splice(i, 1);
    }
    const kg = Math.exp(-dt / 0.3);
    for (let i = 0; i < rimGlow.length; i++) rimGlow[i] *= kg;
    trauma = Math.max(0, trauma - 1.8 * dt);
    pulse = Math.max(0, pulse - dt * 3);
    zoom = Math.max(0, zoom - dt * 1.4);
    if (coachUntil && S.time > coachUntil) hush();
    if (bannerUntil && S.time > bannerUntil) {
      bannerUntil = 0;
      el.banner.classList.remove('show');
    }
    // the title card slides the table across when it leaves
    const away = S.intro || S.mode === 'summary'; // the card is up: wide screens slide the table aside, phones lift it
    const tgtX = away ? L.introCx : L.baseCx;
    const tgtY = S.intro && !L.wide ? L.cyIntro : L.cyBase;
    const kk = calm ? 1 : 1 - Math.exp(-dt / 0.12);
    if (L.cx !== tgtX) {
      L.cx += (tgtX - L.cx) * kk;
      if (Math.abs(L.cx - tgtX) < 0.3) L.cx = tgtX;
    }
    if (L.cy !== tgtY) {
      L.cy += (tgtY - L.cy) * kk;
      if (Math.abs(L.cy - tgtY) < 0.3) L.cy = tgtY;
    }
  }

  function demoStep(dt) {
    const d = S.demo;
    if (!d.plan || !d.plan.length) return;
    d.t += dt;
    const plan = d.plan[d.step % d.plan.length];
    if (S.mode === 'aim' && d.phase === 'tune') {
      const u = clamp(d.t / 1.5, 0, 1);
      S.psi = lerp(d.from, plan.psi, easeOutCubic(u));
      if (u >= 1) {
        d.phase = 'hold';
        d.t = 0;
      }
    } else if (S.mode === 'aim' && d.phase === 'hold') {
      if (d.t > 0.55) {
        d.phase = 'fly';
        fire();
      }
    } else if (S.mode === 'flight') {
      d.phase = 'wait';
      d.t = 0;
    } else if (S.mode === 'aim' && d.phase === 'wait') {
      if (d.t > 0.9) {
        d.step++;
        d.from = S.psi;
        d.phase = 'tune';
        d.t = 0;
        if (d.step >= d.plan.length) {
          // board done: reset it and begin again
          newBoardState(d.board);
          d.step = 0;
        }
      }
    } else if (S.mode === 'clearing' || S.mode === 'clear') {
      d.step = 0;
      newBoardState(d.board);
      d.from = S.psi;
      d.phase = 'tune';
      d.t = 0;
      S.mode = 'aim';
    }
  }

  // ------------------------------------------------------------------------------------ drawing
  function shapePath(kind, x, y, r) {
    ctx.beginPath();
    if (kind === 0) {
      ctx.arc(x, y, r, 0, TAU);
    } else if (kind === 1) {
      const h = r * 0.9;
      const c = r * 0.42;
      ctx.moveTo(x - h + c, y - h);
      ctx.lineTo(x + h - c, y - h);
      ctx.quadraticCurveTo(x + h, y - h, x + h, y - h + c);
      ctx.lineTo(x + h, y + h - c);
      ctx.quadraticCurveTo(x + h, y + h, x + h - c, y + h);
      ctx.lineTo(x - h + c, y + h);
      ctx.quadraticCurveTo(x - h, y + h, x - h, y + h - c);
      ctx.lineTo(x - h, y - h + c);
      ctx.quadraticCurveTo(x - h, y - h, x - h + c, y - h);
      ctx.closePath();
    } else {
      const sides = kind === 2 ? 3 : kind === 3 ? 4 : 6;
      const rr = kind === 2 ? r * 1.18 : kind === 3 ? r * 1.22 : r * 1.05;
      const off = kind === 2 ? -Math.PI / 2 : kind === 3 ? 0 : Math.PI / 6;
      const oy = kind === 2 ? r * 0.16 : 0;
      for (let i = 0; i < sides; i++) {
        const a = off + (i * TAU) / sides;
        const px = x + rr * Math.cos(a);
        const py = y + oy + rr * Math.sin(a);
        if (i) ctx.lineTo(px, py);
        else ctx.moveTo(px, py);
      }
      ctx.closePath();
    }
  }

  function drawFace(x, y, r, face, look, blink, lit) {
    const ex = r * 0.34;
    const ey = -r * 0.08;
    const er = r * (face === 'lit' || lit > 0.5 ? 0.27 : 0.23);
    ctx.save();
    if (face === 'pop') {
      ctx.strokeStyle = P.outline;
      ctx.lineWidth = Math.max(1.4, r * 0.1);
      ctx.lineCap = 'round';
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.arc(x + s * ex, y + ey + er * 0.4, er * 0.8, Math.PI * 1.15, Math.PI * 1.85);
        ctx.stroke();
      }
      ctx.fillStyle = P.outline;
      ctx.beginPath();
      ctx.ellipse(x, y + r * 0.34, r * 0.17, r * 0.2, 0, 0, TAU);
      ctx.fill();
    } else if (face === 'bonk') {
      ctx.strokeStyle = P.outline;
      ctx.lineWidth = Math.max(1.4, r * 0.1);
      ctx.lineCap = 'round';
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(x + s * ex - er * 0.7, y + ey - er * 0.7);
        ctx.lineTo(x + s * ex + er * 0.7, y + ey + er * 0.7);
        ctx.moveTo(x + s * ex + er * 0.7, y + ey - er * 0.7);
        ctx.lineTo(x + s * ex - er * 0.7, y + ey + er * 0.7);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.moveTo(x - r * 0.2, y + r * 0.38);
      ctx.quadraticCurveTo(x, y + r * 0.3, x + r * 0.2, y + r * 0.38);
      ctx.stroke();
    } else {
      for (const s of [-1, 1]) {
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.ellipse(x + s * ex, y + ey, er, blink ? er * 0.15 : er * 1.12, 0, 0, TAU);
        ctx.fill();
        if (!blink) {
          ctx.fillStyle = P.outline;
          ctx.beginPath();
          ctx.arc(x + s * ex + look[0] * er * 0.42, y + ey - look[1] * er * 0.42, er * 0.52, 0, TAU);
          ctx.fill();
        }
      }
      ctx.strokeStyle = P.outline;
      ctx.lineWidth = Math.max(1.3, r * 0.09);
      ctx.lineCap = 'round';
      if (lit > 0.5) {
        ctx.fillStyle = P.outline;
        ctx.beginPath();
        ctx.ellipse(x, y + r * 0.36, r * 0.13, r * 0.16, 0, 0, TAU);
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.arc(x, y + r * 0.2, r * 0.2, Math.PI * 0.12, Math.PI * 0.88);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  // Layers that do not change from frame to frame are painted once into an offscreen canvas and blitted.
  const layers = {};
  function layer(name, key, x, y, w, h, paint) {
    let c = layers[name];
    if (!c || c.key !== key) {
      const cv = c ? c.cv : document.createElement('canvas');
      cv.width = Math.max(1, Math.ceil(w * L.DPR));
      cv.height = Math.max(1, Math.ceil(h * L.DPR));
      const off = cv.getContext('2d');
      const saved = ctx;
      ctx = off;
      off.setTransform(L.DPR, 0, 0, L.DPR, -x * L.DPR, -y * L.DPR);
      paint();
      ctx = saved;
      layers[name] = c = { cv, key };
    }
    ctx.drawImage(c.cv, x, y, w, h);
  }

  function paintBackground() {
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, L.W, L.H);
    // a soft glow behind the table
    const gr = ctx.createRadialGradient(L.cx, L.cy, L.Rv * 0.2, L.cx, L.cy, L.Rv * 1.9);
    gr.addColorStop(0, rgba(P.glow, P.dark ? 0.5 : 0.65));
    gr.addColorStop(1, rgba(P.glow, 0));
    ctx.fillStyle = gr;
    ctx.fillRect(0, 0, L.W, L.H);
  }

  function drawBackground(t) {
    layer('bg', [L.W, L.H, L.DPR, Math.round(L.cx), Math.round(L.cy), Math.round(L.Rv), P.bg0, P.bg1, P.glow, P.dark].join('|'), 0, 0, L.W, L.H, paintBackground);
    // drifting outlines of circles, triangles, squares and hexagons at three depths
    const drift = prof.drift * t;
    const parallax = (S.psi / DEG) * 0.6;
    ctx.lineWidth = 2;
    ctx.lineJoin = 'round';
    for (const sh of SHAPES) {
      const span = L.W + 240;
      const x = ((((sh.x * span + drift * sh.depth * 9 - parallax * sh.depth * 3) % span) + span) % span) - 120;
      const y = sh.y * L.H + Math.sin(drift * 0.2 * sh.depth + sh.ph) * 8 * prof.drift;
      const r = sh.r * (0.6 + sh.depth * 0.7) * Math.min(1.4, L.Rv / 220 + 0.4);
      const rot = sh.rot + drift * 0.05 * sh.depth * sh.spin;
      ctx.strokeStyle = rgba(P.gem[sh.c], (P.dark ? 0.2 : 0.22) * (0.4 + sh.depth * 0.6));
      ctx.beginPath();
      if (sh.kind === 0) ctx.arc(x, y, r, 0, TAU);
      else {
        const n = sh.kind === 1 ? 3 : sh.kind === 2 ? 4 : 6;
        for (let i = 0; i <= n; i++) {
          const a = rot + (i * TAU) / n;
          if (i) ctx.lineTo(x + r * Math.cos(a), y + r * Math.sin(a));
          else ctx.moveTo(x + r * Math.cos(a), y + r * Math.sin(a));
        }
      }
      ctx.stroke();
    }
  }
  const SHAPES = (() => {
    const rnd = R.rng(4242);
    const out = [];
    for (let i = 0; i < 18; i++) out.push({ x: rnd(), y: rnd(), r: 18 + rnd() * 46, depth: 0.25 + rnd() * 0.75, kind: Math.floor(rnd() * 4), c: Math.floor(rnd() * 5), rot: rnd() * TAU, spin: rnd() - 0.5, ph: rnd() * TAU });
    return out;
  })();

  function paintTableBase() {
    const Rin = L.S * (1 + R.BALL_R);
    const rim = L.rim;
    // an offset shadow in light mode, a glow in dark mode
    if (!P.dark) {
      ctx.fillStyle = P.shadow;
      ctx.beginPath();
      ctx.arc(L.cx + 5, L.cy + 6, Rin + rim + 1, 0, TAU);
      ctx.fill();
    } else {
      const g = ctx.createRadialGradient(L.cx, L.cy, Rin * 0.9, L.cx, L.cy, Rin + rim * 5);
      g.addColorStop(0, rgba(P.gem[4], 0.35 * prof.glow));
      g.addColorStop(1, rgba(P.gem[4], 0));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(L.cx, L.cy, Rin + rim * 5, 0, TAU);
      ctx.fill();
    }
    // the felt
    const felt = ctx.createRadialGradient(L.cx - Rin * 0.2, L.cy - Rin * 0.25, Rin * 0.05, L.cx, L.cy, Rin);
    felt.addColorStop(0, P.table0);
    felt.addColorStop(1, P.table1);
    ctx.fillStyle = felt;
    ctx.beginPath();
    ctx.arc(L.cx, L.cy, Rin + rim * 0.5, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = rgba(P.dark ? '#ffffff' : P.outline, P.dark ? 0.06 : 0.07);
    ctx.lineWidth = 1.5;
    for (const f of [0.34, 0.67]) {
      ctx.beginPath();
      ctx.arc(L.cx, L.cy, Rin * f, 0, TAU);
      ctx.stroke();
    }
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * TAU;
      ctx.beginPath();
      ctx.moveTo(L.cx + Math.cos(a) * Rin * 0.12, L.cy + Math.sin(a) * Rin * 0.12);
      ctx.lineTo(L.cx + Math.cos(a) * Rin * 0.97, L.cy + Math.sin(a) * Rin * 0.97);
      ctx.stroke();
    }
    // the wall: ten arcs, a keyboard of two octaves. Bounce on an arc and it lights and sounds.
    const rMid = Rin + rim * 0.5;
    ctx.lineCap = 'butt';
    ctx.strokeStyle = P.outline;
    ctx.lineWidth = rim + 5;
    ctx.beginPath();
    ctx.arc(L.cx, L.cy, rMid, 0, TAU);
    ctx.stroke();
    const half = TAU / R.NOTES / 2;
    const gap = 0.018;
    for (let i = 0; i < R.NOTES; i++) {
      const a = R.BETA0 + i * (TAU / R.NOTES);
      const col = P.gem[i % 5];
      ctx.strokeStyle = i < 5 ? mixHex(col, P.dark ? '#140a2e' : '#ffffff', 0.12) : col;
      ctx.lineWidth = rim;
      ctx.beginPath();
      ctx.arc(L.cx, L.cy, rMid, -(a + half - gap), -(a - half + gap));
      ctx.stroke();
    }
    // the dock at the bottom where Pip waits
    ctx.fillStyle = P.outline;
    ctx.beginPath();
    ctx.arc(L.cx, ty(-1) + L.S * 0.01, L.S * 0.085, 0, TAU);
    ctx.fill();
    ctx.fillStyle = P.gold;
    ctx.beginPath();
    ctx.arc(L.cx, ty(-1) + L.S * 0.01, L.S * 0.065, 0, TAU);
    ctx.fill();
  }

  function drawTable() {
    const Rin = L.S * (1 + R.BALL_R);
    const reach = Rin + L.rim * 6;
    const x = Math.floor(L.cx - reach);
    const y = Math.floor(L.cy - reach);
    const size = Math.ceil(reach * 2) + 2;
    layer('table', [x, y, size, L.DPR, Math.round(L.S * 10), Math.round(L.rim * 10), P.table0, P.table1, P.dark, calm, Math.round(L.cx * 10), Math.round(L.cy * 10)].join('|'), x, y, size, size, paintTableBase);
    // the wall arcs that are lit right now
    const rMid = Rin + L.rim * 0.5;
    const half = TAU / R.NOTES / 2;
    const gap = 0.018;
    ctx.lineCap = 'butt';
    for (let i = 0; i < R.NOTES; i++) {
      const gl = rimGlow[i];
      if (gl <= 0.02) continue;
      const a = R.BETA0 + i * (TAU / R.NOTES);
      const a0 = -(a + half - gap);
      const a1 = -(a - half + gap);
      const col = P.gem[i % 5];
      ctx.strokeStyle = rgba('#ffffff', Math.min(0.9, gl * 0.85));
      ctx.lineWidth = L.rim * 0.7;
      ctx.beginPath();
      ctx.arc(L.cx, L.cy, rMid, a0, a1);
      ctx.stroke();
      if (!calm) {
        ctx.strokeStyle = rgba(col, gl * 0.5);
        ctx.lineWidth = L.rim * 2.4;
        ctx.beginPath();
        ctx.arc(L.cx, L.cy, rMid + L.rim * 0.4, a0, a1);
        ctx.stroke();
      }
    }
  }

  /** The chord polygon of a shot as screen-space vertices, split where Pip takes its colour and where it stops. */
  function pathPieces(res, K) {
    const g = res.geometry;
    const tTake = res.first >= 0 ? res.times[res.first] : Infinity;
    const tStop = res.stop ? res.stop.t : Infinity;
    const cuts = [0, tTake, tStop, K * R.BEAT].filter((v) => v >= 0 && v <= K * R.BEAT);
    for (let k = 1; k < K; k++) cuts.push(k * R.BEAT);
    cuts.sort((a, b) => a - b);
    const pieces = [];
    for (let i = 0; i + 1 < cuts.length; i++) {
      const a = cuts[i];
      const b = cuts[i + 1];
      if (b - a < 1e-9) continue;
      const mid = (a + b) / 2;
      const p0 = R.positionAt(g, a);
      const p1 = R.positionAt(g, b);
      pieces.push({ x0: p0[0], y0: p0[1], x1: p1[0], y1: p1[1], phase: mid < tTake ? 0 : mid < tStop ? 1 : 2, k: Math.floor(mid / R.BEAT) });
    }
    return pieces;
  }

  function drawPreview(t) {
    const res = S.preview;
    if (!res || S.mode !== 'aim') return;
    const K = S.board.K;
    // every chord of this shot is tangent to this circle, so nothing inside it can be touched
    const cr = Math.abs(Math.sin(S.psi)) * L.S;
    ctx.fillStyle = rgba(P.dark ? '#ffffff' : P.outline, P.dark ? 0.035 : 0.022);
    ctx.beginPath();
    ctx.arc(L.cx, L.cy, cr, 0, TAU);
    ctx.fill();
    ctx.setLineDash([3, 7]);
    ctx.strokeStyle = rgba(P.dark ? '#ffffff' : P.outline, 0.26);
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.setLineDash([]);
    const colour = res.first >= 0 ? P.gem[res.colour] : P.white;
    const u = L.S * 0.012;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const pieces = pathPieces(res, K);
    const march = calm ? 0 : -t * 26;
    // flick the aim about fast and the lines of the path would sweep the table like a wheel: they fade instead,
    // from full at 60 degrees a second to 15% at 200 and above, and come back as the aim slows
    const fade = 1 - 0.85 * clamp((S.aimSpeed / DEG - 60) / 140, 0, 1);
    ctx.globalAlpha = fade;
    for (const pc of pieces) {
      const fade = 1 - 0.55 * (pc.k / K);
      ctx.setLineDash([u * 0.6, u * 3.4]);
      ctx.lineDashOffset = march;
      if (pc.phase === 2) {
        ctx.strokeStyle = rgba(P.dark ? '#ffffff' : P.outline, 0.16);
        ctx.lineWidth = u * 1.2;
      } else {
        const c = pc.phase === 0 ? (P.dark ? '#ffffff' : P.outline) : colour;
        ctx.strokeStyle = rgba(c, (pc.phase === 0 ? 0.55 : 0.95) * fade);
        ctx.lineWidth = u * (pc.phase === 0 ? 1.5 : 2);
      }
      ctx.beginPath();
      ctx.moveTo(tx(pc.x0), ty(pc.y0));
      ctx.lineTo(tx(pc.x1), ty(pc.y1));
      ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
    // where the path ends: a stop mark, or a ring (a star if it closes)
    if (res.stop) {
      const p = R.positionAt(res.geometry, res.stop.t);
      const sx = tx(p[0]);
      const sy = ty(p[1]);
      const r = L.S * 0.05;
      ctx.fillStyle = P.paper;
      ctx.strokeStyle = P.outline;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, TAU);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = P.outline;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(sx - r * 0.45, sy - r * 0.45);
      ctx.lineTo(sx + r * 0.45, sy + r * 0.45);
      ctx.moveTo(sx + r * 0.45, sy - r * 0.45);
      ctx.lineTo(sx - r * 0.45, sy + r * 0.45);
      ctx.stroke();
    } else {
      const g = res.geometry;
      const ex = tx(g.pts[2 * K]);
      const ey = ty(g.pts[2 * K + 1]);
      ctx.strokeStyle = rgba(P.dark ? '#ffffff' : P.outline, 0.5);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(ex, ey, L.S * 0.028, 0, TAU);
      ctx.stroke();
    }
    if (res.star) { // resolveShot gives a star only when Pip gets to bounce n before any stop, the same rule the bonus uses
      ctx.fillStyle = P.gold;
      ctx.font = `900 ${Math.round(L.S * 0.09)}px ui-rounded, system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.strokeStyle = P.outline;
      ctx.lineWidth = 3;
      const label = cap(res.star.name);
      ctx.strokeText(label, L.cx, L.cy);
      ctx.fillText(label, L.cx, L.cy);
    }
  }

  function drawGhostAndTrail(t) {
    const additive = P.dark && !calm;
    const draw = (verts, alphaMul, widthMul, live) => {
      if (verts.length < 2) return;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (let i = 1; i < verts.length; i++) {
        const a = verts[i - 1];
        const b = verts[i];
        const c = b.c >= 0 ? P.gem[b.c] : P.pip;
        ctx.globalCompositeOperation = 'source-over';
        if (live && !calm) {
          ctx.globalCompositeOperation = additive ? 'lighter' : 'source-over';
          ctx.strokeStyle = rgba(c, 0.22 * alphaMul);
          ctx.lineWidth = L.S * 0.07 * widthMul;
          ctx.beginPath();
          ctx.moveTo(tx(a.x), ty(a.y));
          ctx.lineTo(tx(b.x), ty(b.y));
          ctx.stroke();
          ctx.globalCompositeOperation = 'source-over';
        }
        ctx.strokeStyle = rgba(c, alphaMul);
        ctx.lineWidth = L.S * 0.022 * widthMul;
        ctx.beginPath();
        ctx.moveTo(tx(a.x), ty(a.y));
        ctx.lineTo(tx(b.x), ty(b.y));
        ctx.stroke();
      }
      ctx.globalCompositeOperation = 'source-over';
    };
    if (S.ghost) draw(S.ghost.verts, S.ghost.star ? 0.7 : 0.34, 0.7, false);
    if (S.mode === 'flight' && S.fl) {
      const v = S.fl.verts.slice();
      v.push({ x: pip.x, y: pip.y, c: S.fl.colour });
      draw(v, 0.95, 1, true);
    }
    void t;
  }

  function drawConnectors() {
    const b = S.board;
    const P0 = R.prepare(b);
    const r = R.GEM_R * L.S;
    const pairs = [];
    for (let i = 0; i < b.gems.length; i++) for (const j of P0.links[i]) if (j > i) pairs.push([i, j]);
    const vis = (i) => S.aliveGems[i] || (S.gems[i].pop >= 0 && S.time - S.gems[i].pop < 0.2);
    ctx.lineCap = 'round';
    for (const pass of [0, 1]) {
      for (const [i, j] of pairs) {
        if (!vis(i) || !vis(j)) continue;
        const a = b.gems[i];
        const c = b.gems[j];
        ctx.strokeStyle = pass === 0 ? P.outline : shade(P.gem[a.c], -0.04);
        ctx.lineWidth = pass === 0 ? r * 0.95 + 5 : r * 0.95;
        ctx.beginPath();
        ctx.moveTo(tx(a.x), ty(a.y));
        ctx.lineTo(tx(c.x), ty(c.y));
        ctx.stroke();
      }
    }
  }

  function drawGems(t) {
    const b = S.board;
    const rr = R.GEM_R * L.S;
    for (let i = 0; i < b.gems.length; i++) {
      const g = b.gems[i];
      const gs = S.gems[i];
      const born = clamp((S.time - gs.born) / 0.4, 0, 1);
      if (born <= 0) continue;
      let scale = easeOutBack(born);
      let x = tx(g.x);
      let y = ty(g.y);
      let alive = S.aliveGems[i];
      if (!alive) {
        const u = (S.time - gs.pop) / 0.3;
        if (gs.pop < 0 || u >= 1) continue;
        scale *= u < 0.25 ? 1 + 0.4 * (u / 0.25) : 1.4 * Math.pow(1 - (u - 0.25) / 0.75, 1.6);
      } else {
        const idle = calm ? 0 : Math.sin(t * 2 + i * 1.7) * 0.015;
        scale *= 1 + idle + 0.1 * gs.lit * (calm ? 0.4 : 1);
        y += calm ? 0 : Math.sin(t * 1.3 + i) * rr * 0.04;
      }
      const r = rr * scale;
      if (r < 0.5) continue;
      const col = P.gem[g.c];
      // the halo of a gem that would pop
      if (gs.lit > 0.03 && alive) {
        const hg = ctx.createRadialGradient(x, y, r * 0.8, x, y, r * 2.4);
        hg.addColorStop(0, rgba(col, 0.55 * gs.lit * Math.max(0.5, prof.glow)));
        hg.addColorStop(1, rgba(col, 0));
        ctx.fillStyle = hg;
        ctx.beginPath();
        ctx.arc(x, y, r * 2.4, 0, TAU);
        ctx.fill();
        ctx.strokeStyle = rgba('#ffffff', 0.9 * gs.lit);
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(x, y, r * 1.38, 0, TAU);
        ctx.stroke();
      }
      ctx.save();
      ctx.translate(x, y);
      if (gs.wob > 0) ctx.rotate(Math.sin(S.time * 38) * 0.28 * gs.wob);
      ctx.translate(-x, -y);
      // the body
      const gr = ctx.createRadialGradient(x - r * 0.4, y - r * 0.45, r * 0.1, x, y, r * 1.25);
      gr.addColorStop(0, shade(col, 0.55));
      gr.addColorStop(0.5, col);
      gr.addColorStop(1, shade(col, -0.28));
      shapePath(g.c, x, y, r);
      ctx.fillStyle = gr;
      ctx.fill();
      ctx.lineJoin = 'round';
      ctx.lineWidth = Math.max(2.2, r * 0.15);
      ctx.strokeStyle = P.outline;
      ctx.stroke();
      // gloss
      ctx.fillStyle = 'rgba(255,255,255,0.5)';
      ctx.beginPath();
      ctx.ellipse(x - r * 0.38, y - r * 0.52, r * 0.2, r * 0.11, -0.6, 0, TAU);
      ctx.fill();
      const face = !alive ? 'pop' : gs.face === 'bonk' ? 'bonk' : gs.lit > 0.5 ? 'lit' : 'idle';
      drawFace(x, y + (g.c === 2 ? r * 0.16 : 0), r, face, gs.look, !alive ? false : Math.sin(t * 0.9 + i * 2.3) > 0.985, gs.lit);
      ctx.restore();
      // the mark that says "this is where Pip would stop"
      if (gs.stopMark > 0.05 && alive) {
        ctx.fillStyle = rgba(P.paper, gs.stopMark);
        ctx.strokeStyle = rgba(P.outline, gs.stopMark);
        ctx.lineWidth = 2;
        const bx = x + r * 0.95;
        const by = y - r * 0.95;
        const br = r * 0.42;
        ctx.beginPath();
        ctx.arc(bx, by, br, 0, TAU);
        ctx.fill();
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(bx - br * 0.45, by - br * 0.45);
        ctx.lineTo(bx + br * 0.45, by + br * 0.45);
        ctx.moveTo(bx + br * 0.45, by - br * 0.45);
        ctx.lineTo(bx - br * 0.45, by + br * 0.45);
        ctx.stroke();
      }
    }
  }

  function drawPip(t) {
    if (!pip.visible && S.mode === 'flight') return;
    const r = R.BALL_R * L.S * 1.7;
    let x = tx(pip.x);
    let y = ty(pip.y);
    const idle = S.mode !== 'flight';
    if (idle) y -= Math.sin(t * 2.4) * r * 0.06 * (calm ? 0 : 1);
    // squash and stretch
    let ang = 0;
    let sx = 1;
    let sy = 1;
    if (S.mode === 'flight' && S.fl && S.fl.delay <= 0) {
      ang = Math.atan2(-pip.vy, pip.vx);
      sx = 1.2;
      sy = 0.88;
      if (pip.squash > 0 && !calm) {
        // hit the wall: flatten against it, then spring back
        ang = Math.atan2(-pip.sy, pip.sx) + Math.PI;
        const k = pip.squash;
        sx = lerp(1.2, 0.62, k * k);
        sy = lerp(0.88, 1.4, k * k);
      }
    } else if (S.mode === 'flight') {
      ang = Math.atan2(-pip.sy, pip.sx);
      sx = 0.7;
      sy = 1.25;
    } else if (pip.squash > 0 && !calm) {
      ang = Math.atan2(-pip.sy, pip.sx);
      sx = 1.3 - pip.squash * 0.4;
      sy = 1 + pip.squash * 0.2;
    } else if (!calm) {
      const br = Math.sin(t * 2.4) * 0.04;
      sx = 1 - br;
      sy = 1 + br;
    }
    const body = pip.tint >= 0 ? mixHex(P.pip, P.gem[pip.tint], pip.tintT) : P.pip;
    // glow
    if (!calm && P.dark && S.mode === 'flight') {
      const gg = ctx.createRadialGradient(x, y, r * 0.5, x, y, r * 3.2);
      gg.addColorStop(0, rgba(pip.tint >= 0 ? P.gem[pip.tint] : P.pip, 0.5));
      gg.addColorStop(1, rgba(P.pip, 0));
      ctx.fillStyle = gg;
      ctx.beginPath();
      ctx.arc(x, y, r * 3.2, 0, TAU);
      ctx.fill();
    }
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(ang);
    ctx.scale(sx, sy);
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, TAU);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.beginPath();
    ctx.ellipse(-r * 0.3, -r * 0.4, r * 0.32, r * 0.16, -0.6, 0, TAU);
    ctx.fill();
    ctx.lineWidth = Math.max(2.4, r * 0.18);
    ctx.strokeStyle = P.outline;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, TAU);
    ctx.stroke();
    ctx.restore();
    // the face stays upright
    const blink = pip.blink < 0;
    ctx.save();
    const happy = pip.happy > 0;
    drawFace(x, y + r * 0.02, r * 0.95, happy ? 'pop' : 'idle', pip.look, blink, 0);
    ctx.restore();
  }

  function drawFx(t) {
    const additive = P.dark && !calm;
    // rings (flash-class effects live here: each was granted by the governor, or is a soft stand-in)
    for (const rg of rings) {
      const u = 1 - rg.life / rg.max;
      const r = lerp(rg.r0, rg.r1, easeOutCubic(u)) * L.S;
      const a = rg.strength * Math.pow(1 - u, 1.6);
      if (a < 0.01) continue;
      ctx.strokeStyle = rgba(rg.col, Math.min(1, a));
      ctx.lineWidth = Math.max(1.5, rg.w * L.S * (1 - u * 0.6));
      ctx.beginPath();
      ctx.arc(tx(rg.x), ty(rg.y), r, 0, TAU);
      ctx.stroke();
    }
    ctx.globalCompositeOperation = additive ? 'lighter' : 'source-over';
    for (const p of pool.items) {
      const a = Math.min(1, (p.life / p.max) * 1.4);
      ctx.fillStyle = rgba(p.col, a);
      const x = tx(p.x);
      const y = ty(p.y);
      const s = p.size * L.S * (p.kind === 3 ? 1 : 0.5 + 0.5 * (p.life / p.max));
      if (p.kind === 3) {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(p.rot);
        ctx.fillRect(-s, -s * 0.5, s * 2, s);
        ctx.restore();
      } else if (p.kind === 1) {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(p.rot);
        ctx.beginPath();
        ctx.moveTo(0, -s * 1.3);
        ctx.lineTo(s, s);
        ctx.lineTo(-s, s);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      } else {
        ctx.beginPath();
        ctx.arc(x, y, s, 0, TAU);
        ctx.fill();
      }
    }
    ctx.globalCompositeOperation = 'source-over';
    // floating score texts
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    for (const tt of texts) {
      const u = 1 - tt.life / tt.max;
      const a = u < 0.7 ? 1 : 1 - (u - 0.7) / 0.3;
      const sc = 0.6 + 0.4 * easeOutBack(Math.min(1, u * 5));
      ctx.font = `900 ${Math.round(tt.size * sc * Math.min(1.25, L.S / 240 + 0.55))}px ui-rounded, system-ui, sans-serif`;
      ctx.lineWidth = 4;
      ctx.strokeStyle = rgba(P.outline, a);
      ctx.fillStyle = rgba(tt.col, a);
      ctx.strokeText(tt.text, tx(tt.x), ty(tt.y));
      ctx.fillText(tt.text, tx(tt.x), ty(tt.y));
    }
    void t;
  }

  function drawDial() {
    if (!L.showDial || S.intro || S.mode === 'summary') return;
    const x0 = L.dialX0;
    const x1 = L.dialX1;
    const y = L.cy + L.Rv + 24;
    const h = L.dialH;
    const w = x1 - x0;
    const pxPerRad = w / (2 * R.PSI_MAX);
    const xOf = (psi) => x1 - (psi + R.PSI_MAX) * pxPerRad; // aim left (psi > 0) is on the left
    // track
    ctx.fillStyle = rgba(P.dark ? '#ffffff' : P.outline, P.dark ? 0.1 : 0.08);
    ctx.strokeStyle = P.outline;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.roundRect ? ctx.roundRect(x0, y, w, h, h / 2) : ctx.rect(x0, y, w, h);
    ctx.fill();
    ctx.stroke();
    // ticks every 5 degrees, long every 25
    ctx.lineCap = 'round';
    for (let d = -75; d <= 75; d += 5) {
      const x = xOf(d * DEG);
      const long = d % 25 === 0;
      ctx.strokeStyle = rgba(P.dark ? '#ffffff' : P.outline, long ? 0.55 : 0.28);
      ctx.lineWidth = long ? 2 : 1.4;
      ctx.beginPath();
      ctx.moveTo(x, y + h * (long ? 0.3 : 0.38));
      ctx.lineTo(x, y + h * (long ? 0.7 : 0.62));
      ctx.stroke();
    }
    // stars: the aims at which the path closes
    ctx.fillStyle = P.gold;
    ctx.strokeStyle = P.outline;
    ctx.lineWidth = 1;
    for (const a of STAR_AIMS) {
      const x = xOf(a.psi);
      const rr = h * (a.n <= 6 ? 0.2 : 0.13); // the heptagon and octagon families are packed closer together, so they are drawn smaller
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const ang = (i * Math.PI) / 4 - Math.PI / 2;
        const rad = i % 2 ? rr * 0.42 : rr;
        const px = x + Math.cos(ang) * rad;
        const py = y + h * 0.16 + Math.sin(ang) * rad;
        if (i) ctx.lineTo(px, py);
        else ctx.moveTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
    }
    // the needle
    const nx = xOf(S.psi);
    ctx.strokeStyle = P.gold;
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(nx, y + 4);
    ctx.lineTo(nx, y + h - 4);
    ctx.stroke();
    ctx.fillStyle = P.paper;
    ctx.strokeStyle = P.outline;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(nx, y + h / 2, h * 0.3, 0, TAU);
    ctx.fill();
    ctx.stroke();
    const deg = (S.psi / DEG).toFixed(1);
    const label = Math.abs(S.psi) < 0.05 * DEG ? '0.0°' : `${S.psi > 0 ? 'L' : 'R'} ${Math.abs(deg)}°`;
    ctx.font = `800 13px ui-rounded, system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = rgba(P.dark ? '#ffffff' : P.outline, 0.75);
    ctx.fillText(label, nx, y - 5);
    // the star the needle is sitting on rings itself: only inside the aim window that really closes it, 0.25 degrees / n either
    // side (closedStar's own rule), and only if the board has enough bounces to close it
    const cs = S.board ? R.closedStar(S.psi, S.board.K) : null;
    const near = cs && STAR_AIMS.find((a) => a.n === cs.n && a.m === cs.m && Math.abs(a.psi - S.psi) < 0.3 * DEG);
    if (near) {
      const x = xOf(near.psi);
      ctx.strokeStyle = P.paper;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, y + h * 0.16, h * 0.34, 0, TAU);
      ctx.stroke();
    }
  }
  const STAR_AIMS = R.starAims(8); // every aim that earns the star bonus (up to the octagon family; the longest board has 8 bounces)

  function render() {
    const t = S.time;
    ctx.setTransform(L.DPR, 0, 0, L.DPR, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    drawBackground(t);
    if (!S.board) return;
    // shake, and a gentle zoom on the last pop of a board
    const [sx, sy, roll] = Fx.shakeOffset(trauma, t, prof.shakePx * (L.S / 260 + 0.4));
    ctx.save();
    const z = 1 + zoom * 0.025 * prof.pulse + pulse * 0.004 * prof.pulse;
    ctx.translate(L.cx + sx, L.cy + sy);
    ctx.rotate(roll);
    ctx.scale(z, z);
    ctx.translate(-L.cx, -L.cy);
    drawTable();
    drawGhostAndTrail(t);
    drawPreview(t);
    drawConnectors();
    drawGems(t);
    drawFx(t);
    drawPip(t);
    ctx.restore();
    drawDial();
  }

  // ------------------------------------------------------------------------------------ main loop
  let last = 0;
  const frameTimes = [];
  function frame(now) {
    const dtMs = last ? now - last : 16.7;
    last = now;
    if (DEBUG) {
      frameTimes.push(dtMs);
      if (frameTimes.length > 4000) frameTimes.shift();
    }
    tick(Math.min(0.1, dtMs / 1000));
    requestAnimationFrame(frame);
  }
  function tick(dt) {
    S.acc += dt;
    while (S.acc >= SIM_STEP) {
      simStep(SIM_STEP);
      S.acc -= SIM_STEP;
    }
    if (S.mode === 'aim' || S.mode === 'flight') syncHudLight();
    render();
  }
  let hudShots = -1;
  function syncHudLight() {
    if (S.intro) return;
    if (hudShots !== S.shots || S.mode !== hudMode) {
      hudShots = S.shots;
      hudMode = S.mode;
      syncHud();
    }
  }
  let hudMode = '';

  // ------------------------------------------------------------------------------------ start
  if (darkMQ.addEventListener) {
    darkMQ.addEventListener('change', () => {
      readPalette();
      layout();
    });
  }
  layout();
  startDemo();
  layout();
  setCalm(calm, false);
  syncButtons();
  requestAnimationFrame(frame);

  if (DEBUG) {
    window.__rosette = {
      R,
      S,
      stats: () => ({ ...stats, refused: gov.refused, particles: pool.items.length, particleCap: pool.cap, rings: rings.length, calm }),
      frameTimes: () => frameTimes.slice(),
      advance(dt, n) {
        for (let i = 0; i < (n || 1); i++) tick(dt);
      },
      setPsiDeg(d) {
        setPsi(d * DEG, true);
      },
      press: primary,
      fire,
      hint: doHint,
      loadBoard: (b) => {
        if (!S.run) newRun();
        newBoardState(b);
        S.mode = 'aim';
        syncButtons();
        syncHud(true);
      },
      newRun,
      setCalm: (v) => setCalm(v, true),
      layout,
      sync() {
        // force the canvas to finish drawing, so a timer around advance() includes the raster work
        ctx.getImageData(0, 0, 1, 1);
      },
      luma(cols, rows) {
        const c = document.createElement('canvas');
        c.width = cols;
        c.height = rows;
        const g = c.getContext('2d', { willReadFrequently: true });
        g.drawImage(canvas, 0, 0, cols, rows);
        const d = g.getImageData(0, 0, cols, rows).data;
        const out = new Float32Array(cols * rows);
        const lin = (v) => {
          v /= 255;
          return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
        };
        for (let i = 0; i < out.length; i++) out[i] = 0.2126 * lin(d[4 * i]) + 0.7152 * lin(d[4 * i + 1]) + 0.0722 * lin(d[4 * i + 2]);
        return Array.from(out);
      },
    };
  }
})();
