/* Cradle Row: the page. All rules, odds and computer players come from cradle.js. */
(function () {
  'use strict';
  const C = window.Cradle;
  const cfg = C.DEFAULT;
  const L = cfg.L;
  const $ = (id) => document.getElementById(id);
  const els = {
    track: $('track'), ghost: $('ghost'), ghostwrap: $('ghostwrap'), status: $('status'), hint: $('hint'),
    dieVal: $('dieVal'), pipsYou: $('pipsYou'), pipsCpu: $('pipsCpu'), srYou: $('srYou'), srCpu: $('srCpu'),
    seat: $('seat'), level: $('level'), odds: $('odds'), ghostToggle: $('ghostToggle'), newGame: $('newGame'),
    log: $('log'), review: $('review'), facts: $('facts'), seedNote: $('seedNote'),
  };

  let table = null;                 // exact solution, built once
  let G = null;                     // the game in progress
  let token = 0;                    // bumps on every new game so stale timers do nothing
  let lastPointer = 'mouse';
  document.addEventListener('keydown', () => { lastPointer = 'key'; });
  const motion = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };

  function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }
  function cellName(x) { return String(x + 1); }
  function pct(p) { return Math.round(p * 100) + '%'; }

  function param(name) {
    try { return new URLSearchParams(location.search).get(name); } catch (e) { return null; }
  }

  // ---- building the board ----------------------------------------------------------------------
  let lastNew = 0, pendingNew = null;
  // New games are coalesced so that a held key on a button or a menu cannot make the board reset faster than twice a second.
  function requestNewGame() {
    const wait = lastNew + 600 - Date.now();
    if (wait <= 0) newGame();
    else if (!pendingNew) pendingNew = setTimeout(() => { pendingNew = null; newGame(); }, wait);
  }

  function newGame() {
    token++;
    lastNew = Date.now();
    if (pendingNew) { clearTimeout(pendingNew); pendingNew = null; }
    if (!table) table = C.solver(cfg);
    let seed = G === null ? parseInt(param('seed'), 10) : NaN;     // the address bar seeds the first game only
    if (!Number.isFinite(seed)) seed = Math.floor(Math.random() * 1e9);
    const seat = Number(els.seat.value);
    G = {
      seed, dice: C.rng(seed), rand: C.rng((seed ^ 0xa5a5a5a5) >>> 0), st: C.start(cfg), seat, level: els.level.value,
      roll: null, busy: false, over: false, picked: -1, stones: [], flicks: [], trace: [], logLines: [],
    };
    els.track.textContent = '';
    let id = 0;
    G.st.cells.forEach((o, x) => { if (o >= 0) addStone(id++, o, x); });
    els.log.textContent = '';
    els.review.hidden = true;
    els.seedNote.textContent = 'this game’s seed is ' + seed + '; open the page with ?seed=' + seed + ' and the dice come out in the same order whatever you or the computer do (to replay the whole game, also keep the same seat and the same computer, and make the same flicks).';
    G.trace.push(chance(G.st));
    renderScore();
    renderGhost();
    nextTurn(token);
  }

  function addStone(id, owner, x) {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'stone ' + (owner === G.seat ? 'you' : 'cpu');
    el.style.setProperty('--x', x);
    el.innerHTML = '<span class="bead"></span>';
    el.addEventListener('click', onStoneClick);
    el.addEventListener('pointerdown', (e) => { lastPointer = e.pointerType || 'mouse'; });
    el.addEventListener('mouseenter', () => { if (lastPointer === 'mouse') preview(s); });
    el.addEventListener('focus', () => preview(s));
    el.addEventListener('mouseleave', () => { if (lastPointer === 'mouse') clearPreview(); });
    el.addEventListener('blur', () => { if (G.picked < 0) clearPreview(); });
    const s = { id, owner, x, el, alive: true };
    el.setAttribute('aria-label', (owner === G.seat ? 'Your' : 'Computer’s') + ' stone on cell ' + cellName(x));
    G.stones.push(s);
    els.track.appendChild(el);
  }

  const stoneAt = (x) => G.stones.find((s) => s.alive && s.x === x);

  function chance(st) {  // P(you win), both sides perfect, die unrolled
    const o = C.outcome(cfg, st);
    if (o) return o.winner === -1 ? 0.5 : o.winner === G.seat ? 1 : 0;
    const v = table.value(st);
    return st.mover === G.seat ? v : 1 - v;
  }

  // ---- drawing the state -----------------------------------------------------------------------
  function renderScore() {
    const you = G.st.score[G.seat], cpu = G.st.score[1 - G.seat];
    const pips = (n) => Array.from({ length: cfg.T }, (_, i) => '<span class="pip' + (i < n ? ' on' : '') + '"></span>').join('');
    els.pipsYou.innerHTML = pips(you);
    els.pipsCpu.innerHTML = pips(cpu);
    els.srYou.textContent = you + ' of ' + cfg.T;
    els.srCpu.textContent = cpu + ' of ' + cfg.T;
    els.dieVal.textContent = G.roll === null ? '–' : String(G.roll);
  }

  function setMine() {
    const myTurn = !G.over && !G.busy && G.roll !== null && G.st.mover === G.seat;
    for (const s of G.stones) {
      const mine = myTurn && s.alive && s.owner === G.seat;
      s.el.disabled = !mine;
      s.el.classList.toggle('mine', mine);
      s.el.classList.toggle('pick', mine && G.picked === s.x);
      const old = s.el.querySelector('.odds');
      if (old) old.remove();
      s.el.setAttribute('aria-label', (s.owner === G.seat ? 'Your' : 'Computer’s') + ' stone on cell ' + cellName(s.x) + (mine ? ', flick it ' + G.roll : ''));
    }
    if (myTurn && els.odds.checked) {
      const opts = table.options(G.st, G.roll);
      const best = Math.max(...opts.map((o) => o.value));
      for (const o of opts) {
        const s = stoneAt(o.idx);
        const tag = document.createElement('span');
        tag.className = 'odds' + (o.value >= best - 1e-12 ? ' best' : '');
        tag.textContent = pct(o.value);
        s.el.appendChild(tag);
      }
    }
  }

  function clearPreview() {
    els.track.querySelectorAll('.landing').forEach((n) => n.remove());
    renderGhost();
  }

  function preview(s) {
    clearPreview();
    if (!G || G.over || G.busy || G.roll === null || G.st.mover !== G.seat || s.owner !== G.seat || !s.alive) return;
    const r = C.chain(G.st.cells, s.x, G.roll);
    for (const leg of r.legs) {
      const m = document.createElement('div');
      m.className = 'landing';
      const out = leg.to >= L;
      m.style.setProperty('--x', out ? L - 1 : leg.to);
      m.innerHTML = '<i class="' + (out ? 'out' : '') + '"></i>';
      els.track.appendChild(m);
    }
    renderGhost(s.x);
    els.hint.textContent = C.handOnText(r, s.x) + ' ' +
      (r.left >= 0 ? 'A stone leaves the row, and you score it. ' : '') +
      (G.picked === s.x ? 'Tap it again to flick.' : '');
  }

  function renderGhost(previewX) {
    if (!G) return;
    els.ghost.textContent = '';
    const xs = [];
    for (let i = 0; i < L; i++) if (G.st.cells[i] >= 0) xs.push(i);
    const groups = {};
    xs.forEach((x, rank) => {
      const y = x - rank;
      (groups[y] = groups[y] || []).push(x);
    });
    xs.forEach((x, rank) => {
      const y = x - rank;
      const grp = groups[y];
      const k = grp.indexOf(x);
      const d = document.createElement('div');
      d.className = 'gdot ' + (G.st.cells[x] === G.seat ? 'you' : 'cpu');
      d.style.setProperty('--x', y);
      d.style.transform = 'translateX(' + (k - (grp.length - 1) / 2) * 7 + 'px)';
      els.ghost.appendChild(d);
    });
    if (previewX !== undefined && G.roll !== null) {
      const rank = xs.indexOf(previewX);
      const y = previewX - rank;
      const line = document.createElement('div');
      line.className = 'gline';
      line.style.left = 'calc(' + (y + 0.5) + ' * 100% / ' + L + ')';
      line.style.width = 'calc(' + G.roll + ' * 100% / ' + L + ')';
      els.ghost.appendChild(line);
      const hop = document.createElement('div');
      hop.className = 'gdot hop';
      hop.style.setProperty('--x', y + G.roll);
      els.ghost.appendChild(hop);
    }
  }

  // Keyboard focus moves to a stone only if it is not already on one of the page's controls, so that
  // arrowing through the Computer or seat menu, or ticking "show true odds", keeps the focus where it is.
  function focusIsFree() {
    const a = document.activeElement;
    return !a || a === document.body || a === document.documentElement || els.track.contains(a);
  }

  function announce(refocus) {
    let msg = 'Your roll is ' + G.roll + '. Tap one of your stones to flick it ' + G.roll + ' step' + (G.roll > 1 ? 's' : '') + '.';
    if (els.odds.checked) {
      const opts = table.options(G.st, G.roll);
      const best = Math.max(...opts.map((q) => q.value));
      msg += ' True odds for you with the best flick: ' + pct(best) + ' (before the roll: ' + pct(table.value(G.st)) + ').';
    }
    els.status.textContent = msg;
    els.hint.textContent = 'Tap a stone to preview where everything lands; tap it again to flick (a mouse click or Enter flicks at once).';
    setMine();
    if (refocus !== false && lastPointer === 'key' && focusIsFree()) { const first = G.stones.find((q) => !q.el.disabled); if (first) first.el.focus(); }
  }

  // ---- turns -----------------------------------------------------------------------------------
  async function nextTurn(tok) {
    if (tok !== token) return;
    const o = C.outcome(cfg, G.st);
    if (o) { finish(o); return; }
    G.roll = 1 + Math.floor(G.dice() * cfg.D);
    G.picked = -1;
    renderScore();
    if (G.st.mover === G.seat) {
      announce();
    } else {
      els.status.textContent = 'The computer rolled ' + G.roll + '…';
      setMine();
      await sleep(motion.matches ? 500 : 750);
      if (tok !== token) return;
      const dist = C.policy(G.level, cfg, G.st, G.roll, table);
      const idx = dist.length === 1 ? dist[0].idx : (function () {
        const r = G.rand(); let acc = 0;
        for (const q of dist) { acc += q.prob; if (r < acc) return q.idx; }
        return dist[dist.length - 1].idx;
      })();
      await doFlick(idx, tok);
    }
  }

  function describe(by, roll, idx, r) {
    const who = by === G.seat ? 'You' : 'The computer';
    const parts = r.legs.map((l) => (l.from === idx ? 'it' : 'the stone on cell ' + cellName(l.from)) + ' ' + (l.to >= L ? 'ran off the end' : 'moved ' + l.steps));
    if (!r.legs.length || r.legs[0].from !== idx) parts.unshift('it was already touching the next stone');
    let t = who + ' rolled ' + roll + ' and flicked the stone on cell ' + cellName(idx) + ': ' + parts.join(', then ') + '.';
    if (r.scored) t += by === G.seat ? ' You score it.' : ' The computer scores it.';
    return t;
  }

  async function doFlick(idx, tok) {
    if (G.busy || G.over || tok !== token) return;
    G.busy = true;
    clearPreview();
    els.hint.textContent = '';
    const roll = G.roll;
    const by = G.st.mover;
    if (by === G.seat) {
      const opts = table.options(G.st, roll);
      const best = Math.max(...opts.map((o) => o.value));
      const chosen = opts.find((o) => o.idx === idx).value;
      const nBest = opts.filter((o) => o.value >= best - 1e-9).length;
      G.flicks.push({ n: G.flicks.length + 1, roll, best, chosen, nOpts: opts.length, nBest, cell: idx, turn: G.trace.length });
    }
    // The chain animation is the legs in order: each stone runs until it stops, then the next one goes.
    const r = C.flick(cfg, G.st, idx, roll);
    setMine();
    els.status.textContent = describe(by, roll, idx, r);
    for (const leg of r.legs) {
      const s = stoneAt(leg.from);
      if (!s) continue;
      const dur = motion.matches ? 0 : 110 + 70 * Math.min(leg.steps, 6);
      s.el.style.setProperty('--dur', dur + 'ms');
      s.x = leg.to;
      s.el.style.setProperty('--x', leg.to);
      if (leg.to >= L) { s.alive = false; s.el.classList.add('gone'); }
      if (dur) await sleep(dur + 30);
      if (tok !== token) return;
    }
    for (const s of G.stones) if (!s.alive && s.el.parentNode) s.el.remove();
    G.stones = G.stones.filter((s) => s.alive);
    G.st = r.state;
    G.trace.push(chance(G.st));
    const li = document.createElement('li');
    li.textContent = describe(by, roll, idx, r);
    els.log.appendChild(li);
    els.log.scrollTop = els.log.scrollHeight;
    G.busy = false;
    renderScore();
    renderGhost();
    // a short pause after every flick, longer after the computer's, so even a held key cannot make the board change faster than a few times a second
    await sleep(by === G.seat ? (motion.matches ? 0 : 150) : 350);
    nextTurn(tok);
  }

  function onStoneClick(e) {
    if (!G || G.busy || G.over || G.roll === null || G.st.mover !== G.seat) return;
    const s = G.stones.find((q) => q.el === e.currentTarget);
    if (!s || !s.alive || s.owner !== G.seat) return;
    const direct = lastPointer === 'mouse' || e.detail === 0;
    if (direct || G.picked === s.x) { doFlick(s.x, token); return; }
    G.picked = s.x;
    setMine();
    preview(s);
  }

  els.track.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    const mine = G.stones.filter((s) => !s.el.disabled).sort((a, b) => a.x - b.x);
    if (!mine.length) return;
    const i = mine.findIndex((s) => s.el === document.activeElement);
    const j = e.key === 'ArrowRight' ? (i + 1) % mine.length : (i - 1 + mine.length) % mine.length;
    mine[j < 0 ? 0 : j].el.focus();
    e.preventDefault();
  });

  // ---- the end ---------------------------------------------------------------------------------
  function finish(o) {
    G.over = true;
    G.roll = null;
    renderScore();
    setMine();
    const youWin = o.winner === G.seat, draw = o.winner === -1;
    els.status.textContent = draw ? 'A draw.' : youWin ? 'You win, ' + G.st.score[G.seat] + ' to ' + G.st.score[1 - G.seat] + '.' : 'The computer wins, ' + G.st.score[1 - G.seat] + ' to ' + G.st.score[G.seat] + '.';
    els.hint.textContent = 'New game to play again.';
    showReview();
  }

  function showReview() {
    const rv = C.review(G.flicks);
    let html = '';
    if (rv.choices) {
      const rnd = rv.randomExpect.toFixed(1);
      html += '<p><b>Review.</b> You made the best flick (or one as good) on ' + rv.bestCount + ' of your ' + rv.choices + ' real choice' + (rv.choices > 1 ? 's' : '') +
        (rv.turns > rv.choices ? ' (' + (rv.turns - rv.choices) + ' turn' + (rv.turns - rv.choices > 1 ? 's' : '') + ' with one stone left to flick not counted)' : '') +
        ', judged by exact odds with both sides playing perfectly from there. Picking a stone at random would have got about ' + rnd + ' of them.';
      if (rv.worst) html += ' The costliest slip was flick ' + rv.worst.flick.n + ' (roll ' + rv.worst.flick.roll + '): it left you ' + pct(rv.worst.flick.chosen) + ' where the best flick gave ' + pct(rv.worst.flick.best) + '.';
      html += '</p>';
    } else if (rv.turns) {
      html += '<p><b>Review.</b> Every one of your ' + rv.turns + ' turns had only one stone to flick, so there was nothing to choose.</p>';
    }
    const T = G.trace, w = 300, h = 70;
    const pts = T.map((p, i) => (i / Math.max(1, T.length - 1) * w).toFixed(1) + ',' + ((1 - p) * (h - 8) + 4).toFixed(1)).join(' ');
    html += '<svg class="spark" viewBox="0 0 ' + w + ' ' + h + '" preserveAspectRatio="none" role="img" aria-label="Your exact chance of winning after each flick, from ' + pct(T[0]) + ' at the start to ' + pct(T[T.length - 1]) + ' at the end">' +
      '<line x1="0" x2="' + w + '" y1="' + (h / 2) + '" y2="' + (h / 2) + '" stroke="currentColor" stroke-opacity=".3" stroke-dasharray="4 4"/>' +
      '<polyline fill="none" stroke="var(--you)" stroke-width="2.5" vector-effect="non-scaling-stroke" points="' + pts + '"/></svg>' +
      '<p class="small">Your exact chance of winning after each flick (dashed line is 50%), both sides playing perfectly from each position.</p>';
    els.review.innerHTML = html;
    els.review.hidden = false;
  }

  // ---- wiring ----------------------------------------------------------------------------------
  els.newGame.addEventListener('click', requestNewGame);
  els.seat.addEventListener('change', requestNewGame);
  els.level.addEventListener('change', requestNewGame);
  els.odds.addEventListener('change', () => { if (G && !G.over && !G.busy && G.roll !== null && G.st.mover === G.seat) announce(false); });
  els.ghostToggle.addEventListener('change', () => { els.ghostwrap.hidden = !els.ghostToggle.checked; });

  const qLevel = param('level'), qSeat = param('seat');
  if (qLevel && ['random', 'greedy', 'careful', 'perfect'].indexOf(qLevel) >= 0) els.level.value = qLevel;
  if (qSeat === '0' || qSeat === '1') els.seat.value = qSeat;
  if (param('ghost') === '1') { els.ghostToggle.checked = true; els.ghostwrap.hidden = false; }
  if (param('odds') === '1') els.odds.checked = true;

  table = C.solver(cfg);
  table.value(C.start(cfg));
  els.facts.textContent = 'Both sides perfect, the first player to move wins ' + (table.value(C.start(cfg)) * 100).toFixed(2) + '% of games (computed over all ' + table.memo.size.toLocaleString('en-US') + ' positions the game can reach).';
  newGame();
})();
