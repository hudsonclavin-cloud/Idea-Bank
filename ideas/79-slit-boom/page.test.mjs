// Tests for what app.js draws and writes, run in a stand-in DOM with Node built-ins only.
// Run from the repo root: node --test ideas/79-slit-boom/page.test.mjs
//
// boom.js and app.js are loaded into a vm context with just enough of a browser for them to run:
// elements by id (only the ids index.html really has), SVG nodes that keep their attributes and
// children, and a download that records the file name. No layout and no pixels; the headless smoke
// test covers those.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const html = fs.readFileSync(path.join(here, 'index.html'), 'utf8');
const IDS = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));
const VALUES = Object.fromEntries([...html.matchAll(/<input id="([^"]+)"[^>]*?\bvalue="([^"]*)"/g)].map((m) => [m[1], m[2]]));

class Node {
  constructor(tag, id) {
    this.tag = tag; this.id = id; this.attrs = {}; this.childNodes = []; this._text = ''; this.listeners = {};
    this.value = VALUES[id] ?? ''; this.style = {}; this.clicked = false;
  }
  get textContent() { return this._text; }
  set textContent(v) { this._text = String(v); if (v === '') this.childNodes = []; }
  set innerHTML(v) { this._html = v; this._text = String(v).replace(/<[^>]*>/g, ' '); }
  get innerHTML() { return this._html || ''; }
  get lastChild() { return this.childNodes[this.childNodes.length - 1]; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return this.attrs[k] ?? null; }
  appendChild(c) { this.childNodes.push(c); return c; }
  removeChild(c) { this.childNodes = this.childNodes.filter((x) => x !== c); return c; }
  remove() {}
  click() { this.clicked = true; }
  addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); }
  fire(type, ev) { for (const fn of this.listeners[type] || []) fn(ev || { target: this }); }
  text() { return [this._text, ...this.childNodes.map((c) => c.text())].join(' '); }
}

/** Load the page; returns its elements and what it downloaded. */
function load() {
  const els = new Map(), downloads = [];
  const get = (id) => {
    if (!IDS.has(id)) throw new Error(`app.js asks for #${id}, which index.html does not have`);
    if (!els.has(id)) {
      const e = new Node('el', id);
      if (id === 'bench-svg' || id === 'chart-svg') { e.childNodes.push(new Node('title'), new Node('desc')); }
      els.set(id, e);
    }
    return els.get(id);
  };
  const ctx = {
    console, Math, JSON, Object, String, Number, parseFloat, parseInt, Array, Map, Set, Float64Array, Uint8Array, Uint32Array, ArrayBuffer, DataView, Error,
    innerWidth: 1280,
    addEventListener() {},
    setTimeout: (fn) => fn(),
    Blob: class { constructor(parts, o) { this.size = parts[0].length; this.type = o.type; } },
    URL: { createObjectURL: () => 'blob:x', revokeObjectURL() {} },
    getComputedStyle: () => ({ getPropertyValue: () => '#888' }),
    document: {
      getElementById: get,
      documentElement: {},
      body: new Node('body'),
      createElementNS: (ns, tag) => new Node(tag),
      createElement: (tag) => { const n = new Node(tag); if (tag === 'a') downloads.push(n); return n; },
    },
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(here, 'boom.js'), 'utf8'), ctx);
  vm.runInContext(fs.readFileSync(path.join(here, 'app.js'), 'utf8'), ctx);
  return { get, downloads, ctx, B: ctx.Boom };
}
const stripes = (page) => page.get('bench-svg').childNodes.flatMap((g) => g.childNodes).filter((n) => n.tag === 'path' && n.attrs['stroke-width'] === '2.2').map((n) => n.attrs.d).join('|');
const set = (page, id, v) => { const e = page.get(id); e.value = String(v); e.fire('input'); };

test('the "draw the twist magnified" control changes the picture, and the caption says what was drawn', () => {
  const page = load();
  const d1 = stripes(page);
  assert.ok(d1.length > 100, 'no stripes drawn');
  page.get('mag').fire('change', { target: { value: '10' } });
  const d10 = stripes(page);
  page.get('mag').fire('change', { target: { value: '100' } });
  const d100 = stripes(page);
  assert.notEqual(d1, d10);
  assert.notEqual(d10, d100);
  const caps = page.get('bench-svg').childNodes.flatMap((g) => g.childNodes).filter((n) => n.tag === 'text').map((n) => n.textContent);
  assert.ok(caps.some((c) => /drawn ×100/.test(c)), caps.join(' | '));
  // the closed tube twists 0.4 degrees: at x1 its stripes are nearly straight, at x100 they visibly lean
  const lean = (mag) => { const p = load(); if (mag !== 1) p.get('mag').fire('change', { target: { value: String(mag) } }); const g = p.get('bench-svg').childNodes[2]; const q = g.childNodes.filter((n) => n.tag === 'path')[0].attrs.d.split(/[ML]/).filter(Boolean).map((s) => s.trim().split(' ').map(Number)); return Math.abs(q[0][0] - q[q.length - 1][0]); };
  assert.ok(lean(100) > 5 * lean(1) + 1, `closed stripe lean at x1 ${lean(1)}, at x100 ${lean(100)}`);
});

test('short, narrow-slit tubes get "at most" marks on the beam-theory rows; the default does not', () => {
  const page = load();
  assert.doesNotMatch(page.get('read-body').text(), /[≤≥]/, 'the default tube is not short for its radius');
  assert.doesNotMatch(page.get('range-note').textContent, /short for its radius/);
  for (const [id, v] of Object.entries({ R: 8, t: 1.6, L: 40, g: 1.2 })) set(page, id, v);
  const table = page.get('read-body').text();
  const rows = page.get('read-body').childNodes.map((tr) => tr.text());
  const marked = rows.filter((r) => /≤.*≥.*≤/.test(r)).length;
  assert.equal(marked, 3, 'the bare, grip and capped rows carry the marks: ' + table);
  assert.equal(rows.filter((r) => /[≤≥]/.test(r)).length, 3, 'the closed and textbook rows are not marked');
  const note = page.get('range-note').textContent;
  assert.match(note, /short for its radius/);
  assert.match(note, /upper limit/, 'the closed value is shown as an upper limit where beam theory exceeds it');
  // a wide slit on a short tube is where the beam theory held in the shell check: not marked
  for (const [id, v] of Object.entries({ R: 16, t: 0.85, L: 160, g: 30 })) set(page, id, v);
  assert.doesNotMatch(page.get('read-body').text(), /[≤≥]/);
});

test('the slit slider shows the slit the kit is built with, and gives back the one asked for when the radius allows', () => {
  const page = load();
  set(page, 'R', 8); set(page, 't', 1.6); set(page, 'g', 30);
  const q = page.B.clampParams({ R: 8, t: 1.6, g: 30 });
  assert.ok(q.g < 15, 'the clamp should bite at radius 8, wall 1.6');
  assert.equal(page.get('o-g').textContent, q.g.toFixed(1) + ' mm');
  assert.equal(Number(page.get('g').value), q.g, 'the thumb must sit at the slit actually built');
  assert.match(page.get('geom-note').textContent, /limited to a half tube/);
  set(page, 'R', 16);
  assert.equal(Number(page.get('g').value), 30, 'the slit asked for should come back at radius 16');
  assert.equal(page.get('o-g').textContent, '30.0 mm');
  assert.doesNotMatch(page.get('geom-note').textContent, /limited to a half tube/);
});

test('the download is named from the parameters without float noise', () => {
  const page = load();
  set(page, 'R', 8); set(page, 't', 1.6); set(page, 'L', 160); set(page, 'g', 30);
  page.get('dl').fire('click');
  const a = page.downloads[page.downloads.length - 1];
  assert.match(a.download, /^slit-boom-R8-t1\.6-L160-g14\.4\.stl$/, a.download);
  set(page, 'R', 16); set(page, 't', 1.05); set(page, 'L', 150); set(page, 'g', 2);
  page.get('dl').fire('click');
  assert.match(page.downloads[page.downloads.length - 1].download, /^slit-boom-R16-t1\.05-L150-g2\.stl$/);
});
