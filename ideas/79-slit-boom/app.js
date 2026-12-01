(function () {
  'use strict';
  const B = window.Boom;
  const $ = (id) => document.getElementById(id);
  const NS = 'http://www.w3.org/2000/svg';
  const P = Object.assign({}, B.DEFAULTS);
  let torque = 300, mag = 1;
  const FIELDS = { R: [(v) => v.toFixed(1) + ' mm'], t: [(v) => v.toFixed(2) + ' mm'], L: [(v) => v.toFixed(0) + ' mm'], g: [(v) => v.toFixed(1) + ' mm'], E: [(v) => (v / 1000).toFixed(1) + ' GPa'] };

  const f3 = (x) => (x >= 100 ? x.toFixed(0) : x >= 10 ? x.toFixed(1) : x >= 1 ? x.toFixed(2) : x.toPrecision(2));
  const pct = (x) => (x >= 0.1 ? (100 * x).toFixed(0) : x >= 0.01 ? (100 * x).toFixed(1) : (100 * x).toPrecision(2)) + '%';
  const el = (tag, attrs, text) => {
    const e = document.createElementNS(NS, tag);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (text !== undefined) e.textContent = text;
    return e;
  };
  const cssVar = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();

  function cases(p) {
    const st = B.stiffness(p);
    return {
      st,
      rows: [
        { key: 'closed', name: 'Closed tube', short: 'Closed tube', k: st.closed, kRaw: st.closed, note: '' },
        { key: 'free', name: 'Slit, both ends free to warp', short: 'Slit, ends free', k: st.free, kRaw: st.free, note: 'the textbook answer; no hand holds a tube like this' },
        { key: 'cant', name: 'Slit, flange root, bare top', short: 'Slit, bare top', k: st.cant, kRaw: st.cantRaw, upper: st.shortTube, note: st.cantOver ? 'beam theory exceeds the closed tube: the closed value is shown as an upper limit' : '' },
        { key: 'axis', name: 'Slit, bare top, turned about its own axis (a hand does this)', short: '', k: st.axis, kRaw: st.axisRaw, upper: st.shortTube, note: st.axisOver ? 'beam theory exceeds the closed tube: the closed value is shown as an upper limit' : '', table: true },
        { key: 'capped', name: 'Slit, flange root, cap on top', short: 'Slit, capped', k: st.capped, kRaw: st.cappedRaw, upper: st.shortTube, note: st.cappedOver ? 'beam theory exceeds the closed tube: the closed value is shown as an upper limit' : '' },
      ],
    };
  }

  function drawBench() {
    const svg = $('bench-svg');
    while (svg.childNodes.length > 2) svg.removeChild(svg.lastChild);
    const p = B.clampParams(P), { st, rows } = cases(p), sec = st.section;
    const narrow = window.innerWidth < 640, ncol = narrow ? 2 : 4, nrow = narrow ? 2 : 1;
    const s = 1.4, colW = 210, ro = p.R + p.t / 2, flangeR = ro + B.FIXED.margin;
    const y0rel = 64 + p.L * s, icyrel = y0rel + B.FIXED.plate * s + 70, rowH = icyrel + 52;
    svg.setAttribute('viewBox', '0 0 ' + ncol * 210 + ' ' + nrow * rowH);
    const cols = { closed: 'var(--closed)', free: 'var(--free)', cant: 'var(--cant)', capped: 'var(--cap)' };
    rows.filter((r) => !r.table).forEach((row, i) => {
      const cx = colW / 2 + (i % ncol) * colW, oy = Math.floor(i / ncol) * rowH, y0 = oy + y0rel;
      const H = p.L * s, top = y0 - H;
      const g = el('g', {});
      const stroke = cols[row.key];
      if (row.key !== 'free') g.appendChild(el('rect', { x: cx - flangeR * s, y: y0, width: 2 * flangeR * s, height: B.FIXED.plate * s, fill: 'var(--line)', stroke: 'var(--muted)', 'stroke-width': 1 }));
      g.appendChild(el('rect', { x: cx - ro * s, y: top, width: 2 * ro * s, height: H, fill: 'none', stroke, 'stroke-width': 1.5, 'stroke-dasharray': row.key === 'free' ? '5 4' : '' }));
      if (row.key === 'capped') g.appendChild(el('rect', { x: cx - (ro + 3) * s, y: top - 4 * s, width: 2 * (ro + 3) * s, height: 4 * s, fill: 'var(--line)', stroke: 'var(--muted)', 'stroke-width': 1 }));
      const kind = row.key;
      const T = torque;
      // the stripes follow the beam-theory profile; where the table uses the closed-tube bound instead,
      // scale the profile so the top of the stripe turns by the angle the caption states; then magnify
      const draw = mag * row.kRaw / row.k;
      for (let q = 0; q < 4; q++) {
        const th0 = 0.5 + (q * Math.PI) / 2;
        let d = '', pen = false;
        for (let n = 0; n <= 60; n++) {
          const z = (p.L * n) / 60, ph = draw * B.twistAt(p, kind === 'closed' ? 'closed' : kind, T, z);
          const a = th0 + ph, depth = Math.cos(a);
          if (depth > 0) { d += (pen ? 'L' : 'M') + (cx + ro * s * Math.sin(a)).toFixed(1) + ' ' + (y0 - z * s).toFixed(1) + ' '; pen = true; } else pen = false;
        }
        if (d) g.appendChild(el('path', { d, fill: 'none', stroke, 'stroke-width': 2.2, 'stroke-linecap': 'round' }));
      }
      const deg = ((T / row.k) * 180) / Math.PI;
      g.appendChild(el('text', { x: cx, y: oy + 18, 'text-anchor': 'middle', 'font-weight': 600 }, row.short));
      g.appendChild(el('text', { x: cx, y: oy + 36, 'text-anchor': 'middle', class: 'muted' }, 'twists ' + (row.upper ? '≥ ' : '') + (deg < 0.1 ? deg.toFixed(3) : deg < 10 ? deg.toFixed(1) : deg.toFixed(0)) + '°' + (mag > 1 ? ', drawn ×' + mag : '')));
      // section icon: slit at the back of the tube is drawn on the left; the pole is where the section turns about
      const icy = oy + icyrel, k2 = 1.7;
      if (row.key === 'closed') g.appendChild(el('circle', { cx, cy: icy, r: p.R * k2, fill: 'none', stroke, 'stroke-width': Math.max(1.5, p.t * k2) }));
      if (row.key !== 'closed') {
        const half = sec.alpha / 2;
        let d = '';
        for (let n = 0; n <= 80; n++) { const th = -half + (sec.alpha * n) / 80; d += (n ? 'L' : 'M') + (cx + p.R * k2 * Math.cos(th)).toFixed(1) + ' ' + (icy + p.R * k2 * Math.sin(th)).toFixed(1) + ' '; }
        g.appendChild(el('path', { d, fill: 'none', stroke, 'stroke-width': Math.max(1.5, p.t * k2) }));
        g.appendChild(el('circle', { cx: cx + sec.e * k2, cy: icy, r: 4, fill: stroke }));
        g.appendChild(el('text', { x: cx + sec.e * k2, y: icy + (p.R + p.t) * k2 + 14, 'text-anchor': 'middle', class: 'muted' }, 'twist axis'));
      } else {
        g.appendChild(el('circle', { cx, cy: icy, r: 3.5, fill: stroke }));
      }
      svg.appendChild(g);
    });
  }

  function drawTable() {
    const { st, rows } = cases(B.clampParams(P));
    const body = $('read-body');
    body.textContent = '';
    for (const r of rows) {
      const tr = document.createElement('tr');
      const th = document.createElement('th'); th.scope = 'row'; th.textContent = r.name; tr.appendChild(th);
      const deg = ((torque / r.k) * 180) / Math.PI;
      const up = r.upper ? '≤ ' : '', lo = r.upper ? '≥ ' : '';
      for (const v of [up + f3(r.k / 1000), lo + (deg < 0.1 ? deg.toFixed(3) : deg < 10 ? deg.toFixed(1) : deg.toFixed(0)) + '°', up + pct(r.k / st.closed)]) {
        const td = document.createElement('td'); td.textContent = v; tr.appendChild(td);
      }
      body.appendChild(tr);
    }
    const notes = [];
    for (const r of rows) if (r.note) notes.push(r.name + ': ' + r.note + '.');
    if (st.shortTube) notes.push('This tube is short for its radius (under ' + B.SHORT.LoverR + ' radii) with a narrow slit (under one λ), where the shell-element check found the bare, grip and capped beam-theory values too stiff: read those three rows as at most this stiff and at least this twisted. In the 36 settings of that kind it covered, the shell gave 0.13 to 0.98 of the beam value.');
    const big = rows.some((r) => torque / r.k > 0.6);
    if (big) notes.push('Above about 0.6 radian (35°) the linear theory behind these numbers no longer applies; treat that twist as "a lot".');
    $('range-note').textContent = notes.join(' ');
    $('o-torque').textContent = torque + ' N·mm  (' + (torque / 1000).toFixed(2) + ' N·m)';
  }

  function drawChart() {
    const svg = $('chart-svg');
    while (svg.childNodes.length > 1) svg.removeChild(svg.lastChild);
    const narrow = window.innerWidth < 640, p = B.clampParams(P), sec = B.section(p), W = narrow ? 420 : 840, Hh = narrow ? 330 : 340, l = narrow ? 48 : 64, r = 14, tp = 14, bt = 46;
    svg.setAttribute('viewBox', '0 0 ' + W + ' ' + Hh);
    const x0 = Math.log10(10), x1 = Math.log10(6000), yl0 = -4, yl1 = 0.15;
    const X = (L) => l + ((Math.log10(L) - x0) / (x1 - x0)) * (W - l - r);
    const Y = (v) => tp + ((yl1 - Math.log10(v)) / (yl1 - yl0)) * (Hh - tp - bt);
    svg.appendChild(el('rect', { x: X(B.LIMITS.L[0]), y: tp, width: X(B.LIMITS.L[1]) - X(B.LIMITS.L[0]), height: Hh - tp - bt, fill: 'var(--band)' }));
    svg.appendChild(el('text', { x: X(B.LIMITS.L[0]) + 4, y: Hh - bt - 6, class: 'muted' }, 'prints'));
    for (let e = 0; e >= -4; e--) {
      svg.appendChild(el('line', { x1: l, x2: W - r, y1: Y(10 ** e), y2: Y(10 ** e), stroke: 'var(--line)' }));
      svg.appendChild(el('text', { x: l - 6, y: Y(10 ** e) + 4, 'text-anchor': 'end', class: 'muted' }, (100 * 10 ** e) + '%'.replace(/^/, '')));
    }
    for (const L of [10, 100, 1000]) {
      svg.appendChild(el('line', { x1: X(L), x2: X(L), y1: tp, y2: Hh - bt, stroke: 'var(--line)' }));
      svg.appendChild(el('text', { x: X(L), y: Hh - bt + 16, 'text-anchor': 'middle', class: 'muted' }, L + ' mm'));
    }
    svg.appendChild(el('text', { x: (l + W - r) / 2, y: Hh - 8, 'text-anchor': 'middle' }, narrow ? 'tube length (log scale)' : 'length of the tube above the flange (log scale)'));
    const closedJ = (sec.G * sec.Jc);
    const curve = (fn, color) => {
      let d = '';
      for (let n = 0; n <= 160; n++) {
        const L = 10 * Math.pow(600, n / 160);
        const v = Math.min(1, Math.max(1e-4, fn(L)));
        d += (n ? 'L' : 'M') + X(L).toFixed(1) + ' ' + Y(v).toFixed(1) + ' ';
      }
      svg.appendChild(el('path', { d, fill: 'none', stroke: color, 'stroke-width': 2.4 }));
    };
    const ratioFree = sec.Jo / sec.Jc;
    curve(() => ratioFree, 'var(--free)');
    curve((L) => (sec.G * sec.Jo) / (L - sec.lam * Math.tanh(L / sec.lam)) / (closedJ / L), 'var(--cant)');
    curve((L) => (sec.G * sec.Jo) / (L - 2 * sec.lam * Math.tanh(L / (2 * sec.lam))) / (closedJ / L), 'var(--cap)');
    if (sec.lam < 6000) {
      svg.appendChild(el('line', { x1: X(sec.lam), x2: X(sec.lam), y1: tp, y2: Hh - bt, stroke: 'var(--ink)', 'stroke-dasharray': '4 4' }));
      svg.appendChild(el('text', { x: X(sec.lam) + 5, y: Y(0.35), class: 'muted' }, 'λ = ' + sec.lam.toFixed(0) + ' mm'));
    } else svg.appendChild(el('text', { x: W - r, y: Y(0.35), 'text-anchor': 'end', class: 'muted' }, 'λ = ' + sec.lam.toFixed(0) + ' mm, off the chart'));
    svg.appendChild(el('circle', { cx: X(p.L), cy: Y(Math.min(1, Math.max(1e-4, B.stiffness(p).cant / B.stiffness(p).closed))), r: 5, fill: 'var(--cant)', stroke: 'var(--panel)', 'stroke-width': 2 }));
    svg.appendChild(el('circle', { cx: X(p.L), cy: Y(Math.min(1, Math.max(1e-4, B.stiffness(p).capped / B.stiffness(p).closed))), r: 5, fill: 'var(--cap)', stroke: 'var(--panel)', 'stroke-width': 2 }));
    svg.appendChild(el('text', { x: X(p.L), y: Hh - bt - 24, 'text-anchor': 'middle' }, 'yours'));
  }

  function geomNote() {
    const p = B.clampParams(P), s = B.section(p), k = B.kit(p), V = (B.volume(k.mesh) / 1000);
    const bits = [];
    if (P.g > p.g + 0.05) bits.push('The slit is limited to a half tube at this radius and wall: ' + p.g.toFixed(1) + ' mm, not the ' + P.g.toFixed(1) + ' mm the slider asks for. It is restored if you raise the radius.');
    bits.push('Slit angle ' + ((s.beta * 180) / Math.PI).toFixed(1) + '°. A slit tube turns about a line ' + (s.e - s.R).toFixed(1) + ' mm beyond the middle of its wall, on the side opposite the slit. The length scale is λ = ' + s.lam.toFixed(0) + ' mm; your tube is ' + (p.L / s.lam).toFixed(2) + ' λ long.');
    if (p.t / p.R > 0.15) bits.push('Wall is ' + (100 * p.t / p.R).toFixed(0) + '% of the radius: thicker than the thin-wall formulas for λ, the cap and the flange cases are meant for, so treat those rows as rough.');
    bits.push('The kit is ' + V.toFixed(0) + ' cm³ of plastic, roughly ' + (V * 5 / 60).toFixed(1) + ' h at about 5 min per cm³ (a rough fit to a few slicer runs; your printer will differ). Glue the cap on before you twist.');
    $('geom-note').textContent = bits.join(' ');
  }

  function refresh() {
    const q = B.clampParams(P);
    for (const k of Object.keys(FIELDS)) {
      $('o-' + k).textContent = FIELDS[k][0](q[k]);
    }
    $('g').value = q.g;
    geomNote(); drawBench(); drawTable(); drawChart();
  }

  function bind() {
    for (const k of Object.keys(FIELDS)) {
      const inp = $(k);
      inp.value = P[k];
      // P keeps what the sliders ask for; the kit is built from the clamped values, and the g slider's
      // thumb always shows the clamped slit, so raising the radius later gives back the slit asked for
      inp.addEventListener('input', () => { P[k] = parseFloat(inp.value); refresh(); $('audit-out').textContent = ''; });
    }
    $('mag').addEventListener('change', (e) => { mag = parseInt(e.target.value, 10); drawBench(); });
    $('torque').addEventListener('input', (e) => { torque = parseFloat(e.target.value); drawBench(); drawTable(); });
    $('reset').addEventListener('click', () => { Object.assign(P, B.DEFAULTS); for (const k of Object.keys(FIELDS)) $(k).value = P[k]; refresh(); $('audit-out').textContent = ''; });
    $('dl').addEventListener('click', () => {
      const bytes = B.toSTL(B.kit(P).mesh);
      const p = B.clampParams(P);
      const num = (x, d) => String(+x.toFixed(d));
      const name = `slit-boom-R${num(p.R, 1)}-t${num(p.t, 2)}-L${num(p.L, 0)}-g${num(p.g, 1)}.stl`;
      const blob = new Blob([bytes], { type: 'model/stl' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    });
    $('audit').addEventListener('click', () => {
      const out = $('audit-out');
      out.textContent = 'Slicing the generated triangles and solving the torsion problem on them…';
      setTimeout(() => {
        const a = B.audit(P, 0.1), s = B.section(P);
        const rows = ['closed', 'slit', 'cap'].map((n) => `<tr><th scope="row">${n}</th><td>${a.parts[n].tris} triangles</td><td>${a.parts[n].closed ? 'closed surface' : 'NOT CLOSED'}</td><td>${(a.parts[n].volume / 1000).toFixed(2)} cm³</td><td>${a.parts[n].overhang === 0 ? 'no face past 45°' : 'overhang'}</td></tr>`).join('');
        out.innerHTML = `<table>${rows}</table><p>Torsion constant of the slit tube, read from a slice of its mesh with a Prandtl stress-function solve: <strong>${a.Jmesh.toFixed(1)} mm⁴</strong>. Thin-wall formula (⅓·α·R·t³): <strong>${s.Jo.toFixed(1)} mm⁴</strong>. Ratio ${a.Jratio.toFixed(3)}.</p>`;
      }, 30);
    });
  }
  bind();
  refresh();
  let narrowWas = window.innerWidth < 640;
  window.addEventListener('resize', () => { const n = window.innerWidth < 640; if (n !== narrowWas) { narrowWas = n; drawBench(); drawChart(); } });
})();
