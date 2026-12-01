// app.js: the page. Every number it shows comes from letters.js, run on lexicon.js; the floor line
// on the chart comes from frontier.js (computed by scripts/make-frontier.mjs with the same code).
(function () {
  'use strict';
  var L = window.Letters, LEX = window.LEXICON, PASS = window.PASSAGES, FR = window.FRONTIER, CLOUD = window.CLOUD || null;
  var entries = L.parseLexicon(LEX.text);
  var tot = L.totals(entries);
  var lexSet = new Set(entries.map(function (e) { return e.w; }));
  var score = L.makeScorer(entries);
  var ALL_SETS = Math.pow(2, 26);
  var VOWELS = L.toMask('aeiou');

  function $(id) { return document.getElementById(id); }
  function num(n) { return Number(n).toLocaleString('en-US'); }
  function pct(x, d) { return (100 * x).toFixed(d == null ? 1 : d) + '%'; }
  function bits(x) { return x.toFixed(2); }
  function letterList(mask) { var s = L.fromMask(mask); return s || 'nothing'; }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }

  var order = [];  // letters, commonest first
  for (var i = 0; i < 26; i++) order.push(i);
  order.sort(function (a, b) { return tot.charCounts[b] - tot.charCounts[a] || a - b; });
  var solo = [];   // what each letter costs deleted on its own
  for (var s = 0; s < 26; s++) solo.push(score(1 << s).bitsLost);

  var state = { mask: VOWELS, passage: 0, peek: false, active: -1, words: [], index: null, search: null, timer: 0, ratings: [] };
  var lastPress = new WeakMap();
  // Holding a key on a control repeats its click many times a second; ignore a second press of the same control within 250 ms.
  function tooFast(node) { var now = Date.now(), t = lastPress.get(node) || 0; lastPress.set(node, now); return now - t < 250; }

  // ---------- the set of letters ----------
  var tilesEl = $('tiles');
  var tiles = [];
  order.forEach(function (k) {
    var b = el('button', 'tile');
    b.type = 'button';
    b.setAttribute('aria-pressed', 'false');
    b.dataset.k = String(k);
    b.appendChild(el('span', 'ch', L.ALPHA[k]));
    b.appendChild(el('span', 'sh', pct(tot.charCounts[k] / tot.charTotal)));
    b.title = 'Delete ' + L.ALPHA[k] + ' on its own: saves ' + pct(tot.charCounts[k] / tot.charTotal) + ' of the letters, loses ' + bits(solo[k]) + ' bits';
    b.setAttribute('aria-label', L.ALPHA[k] + ', ' + pct(tot.charCounts[k] / tot.charTotal) + ' of letters');
    tilesEl.appendChild(b);
    tiles[k] = b;
  });
  tilesEl.addEventListener('click', function (e) {
    var b = e.target.closest('.tile');
    if (!b || tooFast(b)) return;
    setMask(state.mask ^ (1 << Number(b.dataset.k)));
  });
  document.querySelector('.presets').addEventListener('click', function (e) {
    var b = e.target.closest('button[data-preset]');
    if (!b || tooFast(b)) return;
    var p = b.dataset.preset, m;
    if (p === 'vowels') m = VOWELS;
    else if (p === 'vowelsy') m = L.toMask('aeiouy');
    else if (p === 'six') m = order.slice(0, 6).reduce(function (a, k) { return a | (1 << k); }, 0);
    else if (p === 'consonants') m = L.toMask('bcdfghjklmnpqrstvwxyz');
    else m = 0;
    setMask(m);
  });

  function setMask(m) {
    state.mask = m;
    cancelSearch();
    update();
  }

  // ---------- meters ----------
  function meter(cls, label, big, of, frac) {
    var wrap = el('div', 'meter ' + cls);
    wrap.appendChild(el('dt', null, label));
    var dd = el('dd');
    dd.appendChild(el('span', 'big', big));
    if (of) dd.appendChild(el('span', 'of', ' ' + of));
    var bar = el('div', 'bar'); var i = el('i'); i.style.width = Math.max(0, Math.min(1, frac)) * 100 + '%';
    bar.appendChild(i); dd.appendChild(bar);
    wrap.appendChild(dd);
    return wrap;
  }
  function renderMeters(sc) {
    var m = $('meters');
    m.textContent = '';
    m.appendChild(meter('saved', 'Letters deleted', pct(sc.saved), 'of all the letters in the list’s text', sc.saved));
    m.appendChild(meter('doubt', 'Doubt left about which word it was', bits(sc.bitsLost) + ' bits',
      'of the ' + bits(tot.H) + ' bits a word costs (' + pct(sc.bitsLost / tot.H) + ')', sc.bitsLost / tot.H));
    m.appendChild(meter('right', 'Best blind guess is right', pct(sc.right), 'of running words, guessing the commonest word that fits', sc.right));
  }

  // ---------- the passage ----------
  function renderPassage() {
    var p = PASS[state.passage], box = $('passage');
    box.textContent = '';
    state.words = [];
    var wi = 0;
    L.tokenize(p.text).forEach(function (t) {
      if (!t.word) { box.appendChild(document.createTextNode(t.s)); return; }
      var span = el('span', 'w');
      span.dataset.i = String(wi);
      if (state.peek) {
        for (var i = 0; i < t.s.length; i++) {
          var ch = t.s[i], k = ch.toLowerCase().charCodeAt(0) - 97;
          if (k >= 0 && k < 26 && ((state.mask >> k) & 1)) span.appendChild(el('span', 'gone', ch));
          else span.appendChild(document.createTextNode(ch));
        }
      } else {
        var sk = L.skeleton(t.s, state.mask);
        if (!/[A-Za-z]/.test(sk)) { span.textContent = '·'; span.className += ' void'; span.setAttribute('aria-label', 'a deleted word'); }
        else span.textContent = sk;
      }
      box.appendChild(span);
      state.words.push(t.s);
      wi++;
    });
    if (state.active >= state.words.length) state.active = -1;
    markActive();
    var st = L.passageStats(state.index, lexSet, p.text, state.mask);
    var line = p.by + '. ' + st.words + ' words, ' + pct(st.saved) + ' of its letters deleted.';
    if (state.mask) {
      line += ' ' + st.listed + ' of the words are in the list (' + (st.words - st.listed) + ' are not, or have an apostrophe); ' +
        'guessing the commonest word that fits restores ' + st.right + ' of those ' + st.listed + ' (' + pct(st.listed ? st.right / st.listed : 0, 0) + '). ' +
        'This book is not one the list was counted from.';
    }
    $('passstats').textContent = line;
  }
  function markActive() {
    var all = $('passage').querySelectorAll('.w');
    for (var i = 0; i < all.length; i++) all[i].classList.toggle('on', i === state.active);
    showWord();
  }
  function showWord() {
    var box = $('wordinfo');
    box.textContent = '';
    if (state.active < 0) { box.textContent = 'Tap a word (or use the arrow keys in the passage) to see everything it could have been.'; return; }
    var w = state.words[state.active], lw = w.toLowerCase();
    box.appendChild(el('b', null, w));
    if (/['’]/.test(w)) { box.appendChild(document.createTextNode(' has an apostrophe, so it is not in the list, and the list cannot offer candidates for it.')); return; }
    if (!lexSet.has(lw)) { box.appendChild(document.createTextNode(' is not one of the list’s ' + num(entries.length) + ' words, so a reader who had only the list could not restore it.')); return; }
    var c = L.candidates(state.index, lw, state.mask);
    var removed = L.skeleton(lw, state.mask) !== lw;
    if (!removed) { box.appendChild(document.createTextNode(' lost no letters.')); return; }
    var shown = c.skeleton.replace(/['’]/g, '') || '·';
    box.appendChild(document.createTextNode(' reads “' + shown + '”, which fits ' + c.list.length + (c.list.length === 1 ? ' word' : ' words') + ' in the list. '));
    var top = c.list[0];
    box.appendChild(document.createTextNode(top.w === lw ? 'The commonest is this one (' + pct(top.p, 0) + ' of them), so a blind guess is right. ' : 'The commonest is “' + top.w + '” (' + pct(top.p, 0) + '), so a blind guess is wrong here. '));
    if (c.list.length < 2) return;
    var cs = el('span', 'cands');
    cs.textContent = c.list.slice(0, 10).map(function (x) { return x.w + ' ' + pct(x.p, x.p < 0.01 ? 1 : 0); }).join(', ') + (c.list.length > 10 ? ', and ' + (c.list.length - 10) + ' more' : '');
    box.appendChild(cs);
  }
  $('passage').addEventListener('click', function (e) {
    var w = e.target.closest('.w');
    if (!w) return;
    state.active = Number(w.dataset.i);
    markActive();
  });
  $('passage').addEventListener('keydown', function (e) {
    var n = state.words.length;
    if (!n) return;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') state.active = state.active < 0 ? 0 : Math.min(n - 1, state.active + 1);
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') state.active = state.active < 0 ? 0 : Math.max(0, state.active - 1);
    else if (e.key === 'Home') state.active = 0;
    else if (e.key === 'End') state.active = n - 1;
    else return;
    e.preventDefault();
    markActive();
  });
  var pick = $('pick');
  PASS.forEach(function (p, i) { var o = el('option', null, p.title + ' (' + p.by + ')'); o.value = String(i); pick.appendChild(o); });
  var pickTimer = 0;
  pick.addEventListener('change', function () {
    // holding an arrow key on the list changes the passage at key-repeat speed: draw only the one it settles on
    state.passage = Number(pick.value); state.active = -1;
    clearTimeout(pickTimer);
    pickTimer = setTimeout(function () { renderPassage(); renderRatings(); }, 200);
  });
  $('peek').addEventListener('click', function () {
    if (tooFast($('peek'))) return;
    state.peek = !state.peek;
    $('peek').setAttribute('aria-pressed', String(state.peek));
    $('peek').textContent = state.peek ? 'Hide what was deleted' : 'Show what was deleted';
    renderPassage();
  });


  // ---------- your ratings: the felt half, put beside the counted half ----------
  var RATE_LABELS = ['not at all', 'barely', 'with effort', 'fairly', 'easily'];
  var ratebtns = $('ratebtns');
  RATE_LABELS.forEach(function (lab, i) {
    var b = el('button'); b.type = 'button'; b.setAttribute('aria-pressed', 'false'); b.dataset.r = String(i + 1);
    b.appendChild(document.createTextNode(String(i + 1))); b.appendChild(el('small', null, lab));
    ratebtns.appendChild(b);
  });
  ratebtns.addEventListener('click', function (e) {
    var b = e.target.closest('button');
    if (!b || tooFast(b)) return;
    var sc = score(state.mask);
    var r = Number(b.dataset.r), key = state.mask + ':' + state.passage, found = false;
    state.ratings.forEach(function (x) { if (x.key === key) { x.rating = r; found = true; } });
    if (!found) state.ratings.push({ key: key, mask: state.mask, passage: state.passage, rating: r, saved: sc.savedChars / tot.charTotal, bitsLost: sc.bitsLost });
    renderRatings();
    renderChart(sc, score(VOWELS));
  });
  function currentRating() {
    var key = state.mask + ':' + state.passage, r = 0;
    state.ratings.forEach(function (x) { if (x.key === key) r = x.rating; });
    return r;
  }
  function renderRatings() {
    var cur = currentRating();
    Array.prototype.forEach.call(ratebtns.children, function (b) { b.setAttribute('aria-pressed', String(Number(b.dataset.r) === cur)); });
    var box = $('ratings'), n = state.ratings.length;
    if (!n) { box.textContent = 'Your ratings appear on the chart below as numbered rings, so you can see whether what you feel follows what was counted.'; return; }
    var rho = L.spearman(state.ratings.map(function (x) { return x.bitsLost; }), state.ratings.map(function (x) { return x.rating; }));
    var txt = n + (n === 1 ? ' rating' : ' ratings') + ' so far. ';
    if (n < 5 || rho == null) txt += 'Rate a few more sets (five or more, of different cost) and the page will say how closely your ratings follow the doubt.';
    else txt += 'Across your ' + n + ' ratings the rank correlation between the doubt left and how easily you read is ' + rho.toFixed(2) + ' (\u22121 would mean you always found more doubt harder). ' +
      'These are different passages and sets, so treat it as a rough picture of you and not a measurement of readers.';
    box.textContent = txt;
  }

  // ---------- the floor and the chart ----------
  function floorFor(savedShare) {
    // The least bits lost by ANY set that deletes at least this share of the letters is at least the row
    // for the largest level at or below it (a bound; the table is on a whole-percent grid).
    var f = 0;
    for (var i = 0; i < FR.rows.length; i++) { if (FR.rows[i][0] / 100 <= savedShare + 1e-12) f = FR.rows[i][3]; else break; }
    return f;
  }
  var X0 = 42, X1 = 408, Y0 = 266, Y1 = 14, YMAX = Math.ceil(tot.H);
  function cx(v) { return X0 + (X1 - X0) * v; }
  function cy(b) { return Y0 - (Y0 - Y1) * (b / YMAX); }
  function svg(tag, attrs, text) {
    var e = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (var k in attrs) e.setAttribute(k, attrs[k]);
    if (text != null) e.textContent = text;
    return e;
  }
  function renderChart(sc, vow) {
    var c = $('chart');
    c.textContent = '';
    var t;
    for (t = 0; t <= 4; t++) {
      var x = cx(t / 4);
      c.appendChild(svg('line', { x1: x, y1: Y0, x2: x, y2: Y0 + 4, class: 'axis' }));
      c.appendChild(svg('text', { x: x, y: Y0 + 16, 'text-anchor': 'middle' }, (t * 25) + '%'));
    }
    for (t = 0; t <= YMAX; t += 2) {
      var y = cy(t);
      c.appendChild(svg('line', { x1: X0, y1: y, x2: X1, y2: y, class: 'axis' }));
      c.appendChild(svg('text', { x: X0 - 6, y: y + 4, 'text-anchor': 'end' }, String(t)));
    }
    c.appendChild(svg('text', { x: (X0 + X1) / 2, y: 294, 'text-anchor': 'middle' }, 'share of the letters deleted'));
    c.appendChild(svg('text', { x: 12, y: (Y0 + Y1) / 2, 'text-anchor': 'middle', transform: 'rotate(-90 12 ' + (Y0 + Y1) / 2 + ')' }, 'bits of doubt left per word'));
    if (CLOUD) CLOUD.rows.forEach(function (r) { c.appendChild(svg('circle', { cx: cx(r[0]), cy: cy(r[1]), r: 1.8, class: 'cloud' })); });
    // the floor: a staircase, no set of letters lies below it
    var d = 'M' + cx(0) + ' ' + cy(0), last = 0;
    FR.rows.forEach(function (r) {
      var x = cx(r[0] / 100);
      d += ' H' + x.toFixed(1) + ' V' + cy(r[3]).toFixed(1);
      last = r[3];
    });
    d += ' H' + cx(FR.rows[FR.rows.length - 1][0] / 100).toFixed(1);
    c.appendChild(svg('path', { d: d, class: 'floor' }));
    FR.rows.forEach(function (r) { c.appendChild(svg('circle', { cx: cx(r[2] / FR.charTotal), cy: cy(r[3]), r: 1.7, class: 'found' })); });
    function dot(s, cls, label) {
      var x = cx(s.saved), y = cy(s.bitsLost);
      c.appendChild(svg('circle', { cx: x, cy: y, r: 5, class: cls }));
      var left = x > 300;
      c.appendChild(svg('text', { x: left ? x - 9 : x + 9, y: y + (cls === 'you' ? 16 : -9), 'text-anchor': left ? 'end' : 'start', class: 'lab l-' + cls }, label));
    }
    dot(vow, 'van', 'vowels');
    if (state.mask && state.mask !== VOWELS) dot(sc, 'you', 'yours');
    state.ratings.forEach(function (x) {
      var px = cx(x.saved), py = cy(x.bitsLost);
      c.appendChild(svg('circle', { cx: px, cy: py, r: 7, class: 'ring' }));
      c.appendChild(svg('text', { x: px, y: py + 3.5, class: 'rn' }, String(x.rating)));
    });
    var cap = 'Each grey dot is a random set of letters (' + (CLOUD ? CLOUD.rows.length : 0) + ' of them). The blue line is a floor: ' +
      'no set of letters, out of all ' + num(ALL_SETS) + ', lies below it (it steps up at every whole percent of letters deleted, and was found by exhaustive search); blue dots are the cheapest sets found at each step. ' +
      'The big dot labelled vowels is the vowels. ' + (state.ratings.length ? 'Numbered rings are your ratings, from 1 (not at all readable) to 5 (easily). ' : '') + (state.mask && state.mask !== VOWELS ? 'The dot labelled yours is your set. ' : '');
    $('chartcap').textContent = cap;
    c.setAttribute('aria-label', 'Chart: bits of doubt left against share of letters deleted. The vowels delete ' + pct(vow.saved) + ' and leave ' + bits(vow.bitsLost) + ' bits.' +
      (state.mask ? ' Your set deletes ' + pct(sc.saved) + ' and leaves ' + bits(sc.bitsLost) + ' bits; the floor at that point is ' + bits(floorFor(sc.saved)) + ' bits.' : ''));
  }

  // ---------- the search ----------
  function cancelSearch() {
    if (state.timer) { clearTimeout(state.timer); state.timer = 0; }
    state.search = null;
    $('stop').hidden = true;
    $('search').disabled = false;
    $('searchstatus').textContent = '';
    $('searchprogress').textContent = '';
  }
  function runSearch() {
    var sc = score(state.mask);
    var status = $('searchstatus'), progress = $('searchprogress');
    if (!sc.savedChars) { status.textContent = 'Delete at least one letter first.'; return; }
    cancelSearch();
    var s = L.createCheapestSearch(entries, sc.savedChars, { score: score, upper: state.mask });
    state.search = { s: s, mask: state.mask, sc: sc };
    $('stop').hidden = false;
    $('search').disabled = true;
    // The live region (#searchstatus) is told once that the search has started and once what it found. The running
    // count goes in #searchprogress, which is not a live region: rewritten every few milliseconds it would flood a
    // screen reader with announcements.
    status.textContent = 'Searching all ' + num(ALL_SETS) + ' sets of letters…';
    var lastShown = 0;
    function slice() {
      var cur = state.search;
      if (!cur) return;
      var t0 = performance.now(), done = false;
      while (!done && performance.now() - t0 < 14) done = cur.s.step(4);
      var r = cur.s.result();
      if (!done) {
        var now = performance.now();
        if (now - lastShown > 200) {
          lastShown = now;
          progress.textContent = num(r.visited) + ' sets scored so far; best so far loses ' + bits(Math.min(r.bitsLost, cur.sc.bitsLost)) + ' bits.';
        }
        state.timer = setTimeout(slice, 0);
        return;
      }
      state.timer = 0; state.search = null;
      $('stop').hidden = true; $('search').disabled = false;
      progress.textContent = '';
      status.textContent = '';
      if (r.mask === cur.mask || r.bitsLost >= cur.sc.bitsLost - 1e-9) {
        status.appendChild(el('span', 'win', 'Nothing beats this set. '));
        status.appendChild(document.createTextNode('Of all ' + num(ALL_SETS) + ' sets of letters, none deletes at least ' + pct(cur.sc.saved) + ' of the letters and loses fewer than ' + bits(cur.sc.bitsLost) +
          ' bits. (' + num(r.visited) + ' sets were scored; the rest could be ruled out without scoring, by the two rules under “What was counted”.)'));
      } else {
        var sv = r.savedChars / tot.charTotal;
        status.appendChild(el('span', 'win', 'A cheaper set exists: ' + letterList(r.mask) + '. '));
        status.appendChild(document.createTextNode('It deletes ' + pct(sv) + ' of the letters (yours: ' + pct(cur.sc.saved) + ') and loses ' + bits(r.bitsLost) + ' bits (yours: ' + bits(cur.sc.bitsLost) +
          '), the least of any set that saves as much. '));
        var use = el('button', null, 'Use it');
        use.type = 'button';
        use.addEventListener('click', function () { setMask(r.mask); });
        status.appendChild(use);
      }
    }
    slice();
  }
  $('search').addEventListener('click', runSearch);
  $('stop').addEventListener('click', function () { cancelSearch(); $('searchstatus').textContent = 'Stopped.'; });

  // ---------- the notes ----------
  function renderNotes(vow) {
    var how = $('how');
    how.textContent = '';
    function h(t) { how.appendChild(el('h3', null, t)); }
    function p(t) { how.appendChild(el('p', null, t)); }
    h('The list');
    p('The ' + num(entries.length) + ' commonest words, with counts, from ' + LEX.meta.books.length + ' public-domain books (Austen, Chesterton, Melville and Edgeworth: prose of roughly 1800 to 1914). ' +
      num(LEX.meta.tokens) + ' word tokens without an apostrophe were counted, ' + num(LEX.meta.types) + ' different words; the list keeps ' + pct(LEX.meta.keptTokens / LEX.meta.tokens) + ' of the tokens. ' +
      'It is a small, old, literary list and not English. Every figure here is about this list, and a bigger one would have more words that collide.');
    h('The three numbers');
    p('Letters deleted: the share of all the letters in the list’s running text (each word counted as often as it occurs) that are among the deleted ones. ' +
      'Doubt left: a word is drawn at random from that text; the reader sees what is left of it, with the spaces kept, and knows only the counts. The doubt is H(W) − H(S) = H(W | S) bits, where W is the word and S what is left. A word costs H(W) = ' + bits(tot.H) + ' bits, which is the average surprise of a word when all you know is how often each occurs. ' +
      'Best blind guess: for each skeleton, name the commonest word that has it; this is the share of running words that guess gets right. None of the three knows about context, which is the whole of what a reader brings.');
    h('The search');
    p('There are ' + num(ALL_SETS) + ' sets of letters. To ask whether any beats a set, the page scores sets one at a time, but not all of them: adding a letter to a set can never lower the doubt (what is left after deleting more is a function of what was left before), so once a set loses as much as the one being beaten, every set that contains it does too, and none of those need scoring. It also stops when the letters still available could not make up the savings. The search is exact; the tests run it for the vowels in full.');
    h('Some familiar sets, scored live');
    var tw = el('div', 'tablewrap'), tb = el('table', 'facts');
    var head = el('tr'); ['set', 'deleted', 'bits lost', 'guess right'].forEach(function (x, i) { var th = el('th', i ? 'n' : null, x); head.appendChild(th); });
    tb.appendChild(head);
    var six = order.slice(0, 6).reduce(function (a, k) { return a | (1 << k); }, 0);
    [['the vowels', VOWELS], ['vowels and y', L.toMask('aeiouy')], ['the six commonest letters (' + L.fromMask(six) + ')', six], ['all the consonants', L.toMask('bcdfghjklmnpqrstvwxyz')]].forEach(function (row) {
      var r = score(row[1]), tr = el('tr');
      tr.appendChild(el('td', null, row[0])); tr.appendChild(el('td', 'n', pct(r.saved))); tr.appendChild(el('td', 'n', bits(r.bitsLost))); tr.appendChild(el('td', 'n', pct(r.right)));
      tb.appendChild(tr);
    });
    tw.appendChild(tb); how.appendChild(tw);
    var byCost = order.filter(function (k) { return tot.charCounts[k] / tot.charTotal >= 0.01; }).sort(function (a, b) { return solo[a] / tot.charCounts[a] - solo[b] / tot.charCounts[b]; });
    p('Single letters that are at least 1% of the text, cheapest first by bits lost per share of the letters saved: ' + byCost.slice(0, 5).map(function (k) { return L.ALPHA[k] + ' (' + pct(tot.charCounts[k] / tot.charTotal) + ' for ' + bits(solo[k]) + ' bits)'; }).join(', ') +
      '. Dearest: ' + byCost.slice(-4).reverse().map(function (k) { return L.ALPHA[k] + ' (' + pct(tot.charCounts[k] / tot.charTotal) + ' for ' + bits(solo[k]) + ' bits)'; }).join(', ') + '.');
    h('What the counting cannot say');
    p('Whether you can read it. A skeleton that fits twenty words is no trouble in a sentence that has room for only one of them, and a skeleton with one candidate can still be a word you have never met. The passages are the part of this page that is not arithmetic.');
  }

  function renderTry() {
    var six = order.slice(0, 6).reduce(function (m, k) { return m | (1 << k); }, 0);
    var v = score(VOWELS), x = score(six), c = score(L.toMask('bcdfghjklmnpqrstvwxyz'));
    $('try').textContent = 'Try three sets on the same passage. The vowels: ' + pct(v.saved, 0) + ' of the letters, and a blind guess restores ' + pct(v.right, 0) + ' of the words. The six commonest letters (' + L.fromMask(six) + '): ' +
      pct(x.saved, 0) + ' of the letters, ' + pct(x.right, 0) + ' restorable. All the consonants: ' + pct(c.saved, 0) + ', ' + pct(c.right, 0) + '. The counts say how many words can be restored blind; where a line stops being a puzzle and starts being a line again is for you to find.';
  }

  // ---------- lede, headline, intro ----------
  function renderLede(vow) {
    $('lede').textContent = 'Delete a, e, i, o and u from every word in a list of the ' + num(entries.length) + ' commonest words of ' + LEX.meta.books.length + ' old books. That is ' + pct(vow.saved) +
      ' of the letters, and it costs ' + bits(vow.bitsLost) + ' of the ' + bits(tot.H) + ' bits it takes to say which word it was; the commonest guess is right for ' + pct(vow.right, 0) +
      ' of the running words. On this list, no set of letters out of all ' + num(ALL_SETS) + ' saves as many letters and costs fewer bits. Whether you can read what is left is the other half, and no table settles it.';
  }

  function update() {
    var sc = score(state.mask), vow = score(VOWELS);
    sc.saved = sc.savedChars / tot.charTotal;
    state.index = L.buildIndex(entries, state.mask);
    for (var k = 0; k < 26; k++) tiles[k].setAttribute('aria-pressed', String(((state.mask >> k) & 1) === 1));
    renderMeters(sc);
    renderPassage();
    var fl = floorFor(sc.saved);
    $('cheapintro').textContent = state.mask
      ? 'Your set deletes ' + pct(sc.saved) + ' of the letters and leaves ' + bits(sc.bitsLost) + ' bits of doubt. Some set that deletes at least that many may leave fewer. The search tries every set of letters, ' + num(ALL_SETS) + ' of them, and takes from a few seconds to about half a minute on a computer, depending on the set, and longer on a phone. (Whatever the letters, no set that deletes at least ' + pct(sc.saved) + ' leaves less than ' + bits(fl) + ' bits.)'
      : 'Choose some letters to delete first.';
    renderChart(sc, vow);
    renderRatings();
  }

  // ---------- go ----------
  (function init() {
    var q = new URLSearchParams(location.search), set = q.get('set');
    if (set != null) state.mask = L.toMask(set);
    var pi = Number(q.get('passage'));
    if (Number.isInteger(pi) && pi >= 0 && pi < PASS.length) { state.passage = pi; pick.value = String(pi); }
    if (q.get('peek') === '1') { state.peek = true; $('peek').setAttribute('aria-pressed', 'true'); $('peek').textContent = 'Hide what was deleted'; }
    renderLede(score(VOWELS));
    renderNotes(score(VOWELS));
    renderTry();
    update();
  })();
})();
