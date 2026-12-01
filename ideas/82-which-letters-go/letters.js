// letters.js: the arithmetic behind "Which Letters Can Go". Pure: no DOM, no clock, no randomness.
// Loads as a classic script (window.Letters) and with require().
//
// The model. A lexicon is a list of words with counts. A reader is told where each word begins and
// ends but sees the word with some letters deleted (its "skeleton"). The reader has no context:
// all the reader knows is the counts. Two numbers say how much the deletion costs:
//   bitsLost  = H(W) - H(S) = H(W | S): the doubt left about which word it was, in bits, where W is a
//               word drawn at random from the running text (by its count) and S is its skeleton;
//   right     = the share of the text that the best blind guess gets right: for every skeleton, guess the
//               commonest word that has it.
// And one number says what it buys: saved = the share of the text's letters that were deleted.
(function (root) {
  'use strict';

  var ALPHA = 'abcdefghijklmnopqrstuvwxyz';

  function parseLexicon(text) {
    var entries = [];
    text.split('\n').forEach(function (line) {
      if (!line) return;
      var i = line.lastIndexOf(' ');
      entries.push({ w: line.slice(0, i), c: Number(line.slice(i + 1)) });
    });
    return entries;
  }

  // A set of letters is a 26-bit mask (bit 0 = a) or a string; uppercase is the same as lowercase.
  function toMask(set) {
    if (typeof set === 'number') return set;
    var m = 0;
    for (var i = 0; i < set.length; i++) {
      var k = set.charCodeAt(i) | 32;
      if (k >= 97 && k <= 122) m |= 1 << (k - 97);
    }
    return m;
  }
  function fromMask(mask) {
    var s = '';
    for (var i = 0; i < 26; i++) if ((mask >> i) & 1) s += ALPHA[i];
    return s;
  }

  function totals(entries) {
    var T = 0, charCounts = new Array(26).fill(0), charTotal = 0;
    entries.forEach(function (e) {
      T += e.c;
      for (var i = 0; i < e.w.length; i++) {
        charCounts[e.w.charCodeAt(i) - 97] += e.c;
        charTotal += e.c;
      }
    });
    var H = 0;
    entries.forEach(function (e) { var p = e.c / T; H -= p * Math.log2(p); });
    return { T: T, charCounts: charCounts, charTotal: charTotal, H: H };
  }

  function skeleton(word, mask) {
    var s = '';
    for (var i = 0; i < word.length; i++) {
      var k = word.charCodeAt(i) | 32;
      if (k >= 97 && k <= 122 && ((mask >> (k - 97)) & 1)) continue;
      s += word[i];
    }
    return s;
  }

  // The plain, slow, obviously-right scorer: group words by skeleton string, then add up.
  function scoreExact(entries, set) {
    var mask = toMask(set);
    var tot = totals(entries);
    var classes = new Map();
    entries.forEach(function (e) {
      var s = skeleton(e.w, mask);
      var k = classes.get(s);
      if (!k) { k = { n: 0, max: 0, size: 0 }; classes.set(s, k); }
      k.n += e.c; k.size += 1; if (e.c > k.max) k.max = e.c;
    });
    var lost = 0;   // sum over words of p(w) * log2( n_class / c_w ): the leftover doubt, word by word
    entries.forEach(function (e) {
      var k = classes.get(skeleton(e.w, mask));
      lost += (e.c / tot.T) * Math.log2(k.n / e.c);
    });
    var right = 0, ambiguous = 0, savedChars = 0;
    classes.forEach(function (k) { right += k.max; if (k.size > 1) ambiguous += k.n; });
    for (var i = 0; i < 26; i++) if ((mask >> i) & 1) savedChars += tot.charCounts[i];
    return {
      mask: mask, letters: fromMask(mask), bitsLost: lost, H: tot.H,
      right: right / tot.T, ambiguous: ambiguous / tot.T,
      savedChars: savedChars, saved: savedChars / tot.charTotal, classes: classes.size
    };
  }

  // The fast scorer used for exhaustive searches: skeletons are hashed (two independent 32-bit hashes
  // make a 64-bit key), and H(W) - H(S) is computed in one pass. Tests check it against scoreExact.
  function makeScorer(entries) {
    var n = entries.length;
    var tot = totals(entries);
    var codes = entries.map(function (e) {
      var a = new Uint8Array(e.w.length);
      for (var i = 0; i < e.w.length; i++) a[i] = e.w.charCodeAt(i) - 97;
      return a;
    });
    var cs = entries.map(function (e) { return e.c; });
    var SZ = 1; while (SZ < 4 * n) SZ <<= 1;
    var M = SZ - 1;
    var k1 = new Int32Array(SZ), k2 = new Int32Array(SZ), cc = new Float64Array(SZ), mx = new Float64Array(SZ);
    var used = new Uint8Array(SZ), list = new Int32Array(n);
    return function score(set) {
      var mask = toMask(set), u = 0;
      for (var i = 0; i < n; i++) {
        var w = codes[i], h1 = 17, h2 = 991;
        for (var j = 0; j < w.length; j++) {
          var c = w[j];
          if ((mask >> c) & 1) continue;
          h1 = (Math.imul(h1, 31) + c + 1) | 0;
          h2 = Math.imul(h2 ^ (c + 7), 1000003) | 0;
          h2 = Math.imul(h2, 16777619) | 0;
        }
        var p = (h1 ^ (h2 >>> 3)) & M;
        while (used[p] && !(k1[p] === h1 && k2[p] === h2)) p = (p + 1) & M;
        if (!used[p]) { used[p] = 1; k1[p] = h1; k2[p] = h2; cc[p] = 0; mx[p] = 0; list[u++] = p; }
        cc[p] += cs[i];
        if (cs[i] > mx[p]) mx[p] = cs[i];
      }
      var hs = 0, right = 0;
      for (var q = 0; q < u; q++) {
        var pp = list[q], pr = cc[pp] / tot.T;
        hs -= pr * Math.log2(pr);
        right += mx[pp];
        used[pp] = 0;
      }
      var savedChars = 0;
      for (var l = 0; l < 26; l++) if ((mask >> l) & 1) savedChars += tot.charCounts[l];
      return { mask: mask, bitsLost: Math.max(0, tot.H - hs), right: right / tot.T, savedChars: savedChars,
        saved: savedChars / tot.charTotal, classes: u };
    };
  }

  // Exhaustive search over ALL 2^26 letter sets for any set that does at least as well as `target` on
  // savings (characters deleted) and strictly better on bits lost, by depth-first search with two exact prunings:
  //  (1) bitsLost never falls when a letter is added (a skeleton under the bigger set is a function of the
  //      skeleton under the smaller, so H(S) cannot rise), so once a set loses at least as much as the target,
  //      so does every superset, and none of them needs scoring;
  //  (2) if even adding every remaining letter cannot reach the target's savings, stop.
  // (A letter that occurs in no word cannot change any score, so the search leaves such letters out; in the
  // bundled list all 26 occur, and a test says so.) It is written as a resumable search so a page can run it in slices: step(n) scores at most n more sets and
  // returns true when the search is finished.
  function createBeatingSearch(entries, target, opts) {
    opts = opts || {};
    var score = opts.score || makeScorer(entries);
    var tot = totals(entries);
    var t = score(toMask(target));
    var eps = opts.eps == null ? 1e-9 : opts.eps;
    var order = [];   // letters that occur in the lexicon: a letter that never occurs changes nothing
    for (var i = 0; i < 26; i++) if (tot.charCounts[i] > 0) order.push(i);
    order.sort(function (a, b) { return tot.charCounts[b] - tot.charCounts[a] || a - b; });
    var N = order.length, suffix = new Array(N + 1).fill(0);
    for (var j = N - 1; j >= 0; j--) suffix[j] = suffix[j + 1] + tot.charCounts[order[j]];
    var visited = 0, dominators = [], stack = [];
    function enter(mask, savedChars, idx) {
      visited++;
      var s = mask === 0 ? { bitsLost: 0 } : score(mask);
      if (s.bitsLost >= t.bitsLost - eps) return;               // pruning (1): no better, nor is any superset
      if (savedChars >= t.savedChars) dominators.push({ mask: mask, letters: fromMask(mask), bitsLost: s.bitsLost, savedChars: savedChars });
      if (savedChars + suffix[idx] < t.savedChars) return;      // pruning (2)
      stack.push({ mask: mask, savedChars: savedChars, k: idx });
    }
    enter(0, 0, 0);
    return {
      target: t,
      step: function (n) {
        var count = 0;
        while (stack.length && count < n) {
          var f = stack[stack.length - 1];
          if (f.k >= N || f.savedChars + suffix[f.k] < t.savedChars) { stack.pop(); continue; }
          var letter = order[f.k];
          f.k++;
          enter(f.mask | (1 << letter), f.savedChars + tot.charCounts[letter], f.k);
          count++;
        }
        return stack.length === 0;
      },
      result: function () { return { target: t, dominators: dominators, visited: visited, done: stack.length === 0 }; }
    };
  }

  function searchBeating(entries, target, opts) {
    var s = createBeatingSearch(entries, target, opts);
    while (!s.step(1000)) { /* run to the end */ }
    return s.result();
  }

  // The cheapest way to save at least `minSavedChars` characters: the least bitsLost over ALL 2^26 letter
  // sets whose deleted letters make up at least that many characters of the text. Same depth-first search and
  // the same two prunings as the search above, with the bound tightening as better sets turn up. `upper`
  // (optional) is a set known to qualify (the reader's own set, say): only sets that lose strictly less are
  // looked for, so if none exists the result is that set itself. Ties keep the first found.
  function createCheapestSearch(entries, minSavedChars, opts) {
    opts = opts || {};
    var score = opts.score || makeScorer(entries);
    var tot = totals(entries);
    var order = [];   // letters that occur in the lexicon: a letter that never occurs changes nothing
    for (var i = 0; i < 26; i++) if (tot.charCounts[i] > 0) order.push(i);
    order.sort(function (a, b) { return tot.charCounts[b] - tot.charCounts[a] || a - b; });
    var N = order.length, suffix = new Array(N + 1).fill(0);
    for (var j = N - 1; j >= 0; j--) suffix[j] = suffix[j + 1] + tot.charCounts[order[j]];
    var best = { bitsLost: Infinity, mask: -1, savedChars: 0 }, visited = 0, stack = [];
    if (opts.upper != null) {
      var u = score(toMask(opts.upper));
      if (u.savedChars >= minSavedChars) best = { bitsLost: u.bitsLost, mask: u.mask, savedChars: u.savedChars };
    }
    function enter(mask, savedChars, idx) {
      visited++;
      var s = mask === 0 ? { bitsLost: 0 } : score(mask);
      if (s.bitsLost >= best.bitsLost) return;
      if (savedChars >= minSavedChars) { best = { bitsLost: s.bitsLost, mask: mask, savedChars: savedChars }; return; }
      if (savedChars + suffix[idx] < minSavedChars) return;
      stack.push({ mask: mask, savedChars: savedChars, k: idx });
    }
    enter(0, 0, 0);
    function result() {
      return { bitsLost: best.bitsLost, mask: best.mask, letters: best.mask < 0 ? null : fromMask(best.mask),
        savedChars: best.savedChars, visited: visited, done: stack.length === 0 };
    }
    return {
      step: function (n) {
        var count = 0;
        while (stack.length && count < n) {
          var f = stack[stack.length - 1];
          if (f.k >= N || f.savedChars + suffix[f.k] < minSavedChars) { stack.pop(); continue; }
          var letter = order[f.k];
          f.k++;
          enter(f.mask | (1 << letter), f.savedChars + tot.charCounts[letter], f.k);
          count++;
        }
        return stack.length === 0;
      },
      result: result
    };
  }

  function minLossAtLeast(entries, minSavedChars, opts) {
    var s = createCheapestSearch(entries, minSavedChars, opts);
    while (!s.step(1000)) { /* run to the end */ }
    return s.result();
  }

  // Frontier of a list of points {saved, bitsLost}: the points no other point beats (at least as much
  // saved and no more lost, and not identical on both).
  function frontier(points) {
    var sorted = points.slice().sort(function (a, b) { return a.bitsLost - b.bitsLost || b.savedChars - a.savedChars; });
    var out = [], bestSaved = -1;
    sorted.forEach(function (p) {
      if (p.savedChars > bestSaved) { out.push(p); bestSaved = p.savedChars; }
    });
    return out.sort(function (a, b) { return a.savedChars - b.savedChars; });
  }


  // Spearman rank correlation (average ranks for ties); null when it is not defined.
  function ranks(v) {
    var idx = v.map(function (x, i) { return i; }).sort(function (a, b) { return v[a] - v[b]; });
    var r = new Array(v.length), i = 0;
    while (i < idx.length) {
      var j = i;
      while (j + 1 < idx.length && v[idx[j + 1]] === v[idx[i]]) j++;
      for (var k = i; k <= j; k++) r[idx[k]] = (i + j) / 2 + 1;
      i = j + 1;
    }
    return r;
  }
  function spearman(xs, ys) {
    var n = xs.length;
    if (n < 3 || ys.length !== n) return null;
    var a = ranks(xs), b = ranks(ys), ma = 0, mb = 0, i;
    for (i = 0; i < n; i++) { ma += a[i]; mb += b[i]; }
    ma /= n; mb /= n;
    var sab = 0, saa = 0, sbb = 0;
    for (i = 0; i < n; i++) { sab += (a[i] - ma) * (b[i] - mb); saa += (a[i] - ma) * (a[i] - ma); sbb += (b[i] - mb) * (b[i] - mb); }
    return saa === 0 || sbb === 0 ? null : sab / Math.sqrt(saa * sbb);
  }

  // Reading: split a passage into words and the rest.
  function tokenize(text) {
    var out = [], re = /[A-Za-z]+(?:['’][A-Za-z]+)*/g, last = 0, m;
    while ((m = re.exec(text))) {
      if (m.index > last) out.push({ word: false, s: text.slice(last, m.index) });
      out.push({ word: true, s: m[0] });
      last = m.index + m[0].length;
    }
    if (last < text.length) out.push({ word: false, s: text.slice(last) });
    return out;
  }

  // skeleton string -> words that have it, commonest first, with the class's total count
  function buildIndex(entries, set) {
    var mask = toMask(set), idx = new Map();
    entries.forEach(function (e) {
      var s = skeleton(e.w, mask), k = idx.get(s);
      if (!k) { k = { words: [], n: 0 }; idx.set(s, k); }
      k.words.push(e); k.n += e.c;
    });
    idx.forEach(function (k) { k.words.sort(function (a, b) { return b.c - a.c || (a.w < b.w ? -1 : 1); }); });
    return idx;
  }

  function candidates(index, word, set) {
    var mask = toMask(set), s = skeleton(word.toLowerCase(), mask), k = index.get(s);
    if (!k) return { skeleton: s, list: [], total: 0 };
    return {
      skeleton: s, total: k.n,
      list: k.words.map(function (e) { return { w: e.w, c: e.c, p: e.c / k.n }; })
    };
  }

  // What the deletion does to one passage. "Listed" words are the ones in the lexicon (no apostrophe).
  // For a listed word the blind guess is right if the commonest word with its skeleton is the word itself.
  function passageStats(index, lexSet, text, set) {
    var mask = toMask(set), letters = 0, deleted = 0, words = 0, listed = 0, right = 0, ambiguous = 0;
    tokenize(text).forEach(function (t) {
      if (!t.word) return;
      words++;
      for (var i = 0; i < t.s.length; i++) {
        var k = t.s.charCodeAt(i) | 32;
        if (k >= 97 && k <= 122) { letters++; if ((mask >> (k - 97)) & 1) deleted++; }
      }
      var lw = t.s.toLowerCase();
      if (!lexSet.has(lw)) return;
      listed++;
      var cls = index.get(skeleton(lw, mask));
      if (cls.words[0].w === lw) right++;
      if (cls.words.length > 1) ambiguous++;
    });
    return { words: words, listed: listed, right: right, ambiguous: ambiguous, letters: letters, deleted: deleted,
      saved: letters ? deleted / letters : 0 };
  }

  var api = {
    ALPHA: ALPHA, parseLexicon: parseLexicon, toMask: toMask, fromMask: fromMask, totals: totals, skeleton: skeleton,
    scoreExact: scoreExact, makeScorer: makeScorer, createBeatingSearch: createBeatingSearch, searchBeating: searchBeating, createCheapestSearch: createCheapestSearch, minLossAtLeast: minLossAtLeast, frontier: frontier,
    spearman: spearman, tokenize: tokenize, buildIndex: buildIndex, candidates: candidates, passageStats: passageStats
  };
  root.Letters = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
