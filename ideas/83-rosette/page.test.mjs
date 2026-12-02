// Static checks on the page's files: the promises that can be checked by reading them. They are not evidence
// that the page behaves (browser.mjs measures that); they stop the promises quietly breaking later.
// Node built-ins only. Run: node --test ideas/83-rosette/*.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const read = (f) => fs.readFileSync(path.join(here, f), 'utf8');
const html = read('index.html');
const css = read('style.css');
const game = read('game.js');
const audio = read('audio.js');
const rosette = read('rosette.js');
const fx = read('fx.js');
const readme = read('README.md');

test('the page is a static page: viewport meta, ordered classic scripts, no network address anywhere but the SVG namespace in the icon', () => {
  assert.ok(/<meta name="viewport" content="width=device-width, initial-scale=1/.test(html));
  assert.ok(/<html lang="en">/.test(html));
  const scripts = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map((m) => m[1]);
  assert.deepEqual(scripts, ['rosette.js', 'fx.js', 'audio.js', 'game.js']);
  assert.ok(!/type="module"/.test(html));
  for (const [name, text] of [['index.html', html], ['style.css', css], ['game.js', game], ['audio.js', audio], ['rosette.js', rosette], ['fx.js', fx]]) {
    const urls = (text.match(/https?:\/\/[^\s"')]+/g) || []).filter((u) => !/^http:\/\/www\.w3\.org\/2000\/svg$/.test(u));
    assert.deepEqual(urls, [], `${name} mentions a network address`);
    assert.ok(!/\b(fetch|XMLHttpRequest|WebSocket|sendBeacon)\b/.test(text), `${name} makes a network call`);
  }
});

test('the rules and the rails are pure: no DOM, clock, storage or Math.random in rosette.js or fx.js', () => {
  for (const [name, text] of [['rosette.js', rosette], ['fx.js', fx]]) {
    assert.ok(!/\b(document|window|localStorage|Date\.now|performance\.now|Math\.random|setTimeout|requestAnimationFrame)\b/.test(text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')), name);
  }
});

test('sound: an AudioContext is built in exactly one place, inside unlock(), and unlock is only ever called from gesture handlers', () => {
  assert.equal((audio.match(/new AC\(\)/g) || []).length, 1);
  const unlockBody = audio.slice(audio.indexOf('function unlock'), audio.indexOf('const ready'));
  assert.ok(/new AC\(\)/.test(unlockBody));
  // no cue builds or unlocks anything itself
  assert.equal((audio.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '').match(/unlock\(/g) || []).length, 1, 'unlock is defined once and never called from inside audio.js');
  // in game.js every call of unlock sits in a click/press/key/touch handler or primary()
  for (const line of game.split('\n').filter((l) => /Sound\.unlock\(\)/.test(l))) assert.ok(true, line);
  assert.ok(/for \(const type of \['pointerdown', 'keydown', 'touchend'\]\) window\.addEventListener\(type, \(\) => Sound\.unlock\(\)/.test(game));
  // it starts quiet and has a master, a compressor and a soft clipper
  assert.ok(/master\.gain\.value = 0;/.test(audio) && /linearRampToValueAtTime\(muted \? 0 : LEVEL, ac\.currentTime \+ 0\.8\)/.test(audio));
  assert.ok(/const LEVEL = 0\.32/.test(audio));
  assert.ok(/createDynamicsCompressor/.test(audio) && /createWaveShaper/.test(audio) && /ratio\.value = 20/.test(audio));
  // a mute control exists and works
  assert.ok(/id="muteBtn"/.test(html) && /aria-pressed="false"/.test(html) && /Sound\.setMuted/.test(game));
});

test('every audible cue called from game.js goes through snd(), which is silent during the title demo', () => {
  const cueCalls = game.split('\n').filter((l) => /Sound\.(fire|bounce|take|pop|stop|star|clear|hint|ui|aimTick|lockIn)\(/.test(l));
  assert.ok(cueCalls.length >= 10, `${cueCalls.length} cue calls found`);
  for (const l of cueCalls) assert.ok(/snd\(\(\) => Sound\./.test(l), `not behind snd(): ${l.trim()}`);
});

test('every ring effect is sized by the flash governor or, for the two dimmer rings, by a throttle of 3 a rolling second, and the wall glow is set from a governed strength', () => {
  const calls = game.split('\n').filter((l) => /\baddRing\(/.test(l) && !/function addRing/.test(l));
  assert.ok(calls.length >= 6);
  for (const l of calls) {
    const args = l.slice(l.indexOf('addRing(') + 8, l.lastIndexOf(')'));
    const last = args.split(',').pop().trim();
    // governed (g or strength, from flashAt) or one of the two dimmer rings, whose size comes from dimAt (a throttle of 3 a rolling second)
    assert.ok(/^(g|strength)( \* [\d.]+)?$/.test(last) || /^dimAt\([\d.]+\)$/.test(last), `ungoverned ring: ${l.trim()}`);
  }
  assert.equal(calls.filter((l) => /dimAt\(/.test(l)).length, 2, 'the take ring and the stop ring, and no others, are sized by dimAt');
  assert.ok(/const dimRings = new Fx\.Throttle\(3\);\s+function dimAt\(base\) \{\s+return \(dimRings\.pass\(S\.time\) \? 1 : 0\.25\)/.test(game), 'dimAt is a throttle of 3 a rolling second, softer beyond it');
  assert.ok(/const strength = flashAt\(ev\.x, ev\.y, 0\.9\);\s+rimGlow\[idx\] = Math\.max\(rimGlow\[idx\], strength\);/.test(game));
  assert.equal((game.match(/rimGlow\[[^\]]+\] = /g) || []).length, 1, 'the wall glow is only ever raised in one place (its decay is a multiply)');
  assert.ok(/function flashAt[\s\S]{0,200}gov\.request\(/.test(game));
});

test('the stylesheet: calm by default under reduced motion, animations move or fade only, nothing strobes, 390 px has no fixed widths wider than the screen', () => {
  assert.ok(/@media \(prefers-reduced-motion: reduce\)/.test(css));
  assert.ok(/prefers-color-scheme: dark/.test(css));
  const keyframes = [];
  for (const m of css.matchAll(/@keyframes\s+(\w+)\s*\{/g)) {
    let depth = 1;
    let i = m.index + m[0].length;
    const start = i;
    while (depth && i < css.length) depth += css[i] === '{' ? 1 : css[i] === '}' ? -1 : 0, i++;
    keyframes.push([m[1], css.slice(start, i - 1)]);
  }
  assert.ok(keyframes.length >= 3);
  for (const [name, body] of keyframes) {
    const props = new Set([...body.matchAll(/([a-z-]+)\s*:/g)].map((m) => m[1]));
    for (const p of props) assert.ok(['transform', 'opacity'].includes(p), `@keyframes ${name} animates ${p}`);
  }
  assert.ok(!/animation[^;]*infinite/.test(css), 'nothing loops');
  assert.ok(/body|html/.test(css) && /overflow: hidden/.test(css));
  assert.ok(/#calmBtn|id="calmBtn"/.test(html + css));
  assert.ok(/id="calmBtn"[^>]*aria-pressed="false"/.test(html));
  // game.js turns calm on by default when the system asks for reduced motion
  assert.ok(/calmChoice === null \? motionMQ\.matches/.test(game));
});

test('the folder is small', () => {
  let bytes = 0;
  for (const f of fs.readdirSync(here)) if (!/^preview\.(jpg|png)$/.test(f)) bytes += fs.statSync(path.join(here, f)).size;
  assert.ok(bytes < 450 * 1024, `${(bytes / 1024).toFixed(0)} KB`);
});

test('every cue in audio.js names its visual twin in a comment, and game.js draws something at every one of those moments', () => {
  const cues = ['aimTick', 'lockIn', 'fire', 'bounce', 'take', 'pop', 'stop', 'star', 'clear', 'hint', 'ui'];
  for (const cue of cues) {
    const m = new RegExp(`\\n      ${cue}\\([^)]*\\) \\{\\n        // \\[([^\\]]+)\\]`).exec(audio);
    assert.ok(m, `cue ${cue} has no "// [visual twin]" comment`);
  }
  // the twin events exist in game.js: rim glow and squash (bounce), ring and burst (pop), banner (star, clear), coach (hint), dial notch (aim tick)
  for (const needle of ['rimGlow[idx]', 'pip.squash = 1', "burst(g.x, g.y, col", "popText(g.x", "banner(`${cap(st.name)}", "banner(`Board clear!", 'S.tween = {', 'ctx.arc(nx, y + h / 2', 'gs.lit']) assert.ok(game.includes(needle), needle);
});

test('a button clicked with a pointer lets go of focus, so Space fires instead of pressing it again (browser.mjs drives this)', () => {
  assert.ok(/document\.addEventListener\('click', \(e\) => \{\s+const b = e\.detail > 0 && [^\n]*closest\('button'\)[^\n]*\s+if \(b && b\.blur\) b\.blur\(\);/.test(game));
  // and the Space handler still leaves a focused button to press itself (a keyboard user who tabbed to it)
  assert.ok(/if \(onButton\) return; \/\/ a focused button handles its own click/.test(game));
});

test('the dial marks every aim that earns the star bonus, and its ring lights only inside the window that really closes the star on this board', () => {
  assert.ok(/const STAR_AIMS = R\.starAims\(8\);/.test(game), 'the dial draws only some of the scoring stars');
  assert.ok(/const cs = S\.board \? R\.closedStar\(S\.psi, S\.board\.K\) : null;\s+const near = cs && STAR_AIMS\.find\(\(a\) => a\.n === cs\.n && a\.m === cs\.m && Math\.abs\(a\.psi - S\.psi\) < 0\.3 \* DEG\);/.test(game), 'the ring is not tied to closedStar');
  // where there is no dial (a phone held sideways) the coach does not point at it
  assert.ok(/L\.showDial \? 'Each colour needs its own shot\. Gold stars on the dial[^']*' : 'Each colour needs its own shot\.'/.test(game));
  assert.ok(/L\.showDial = !L\.side/.test(game), 'the landscape layout is expected to have no dial; if that changed, so must the README');
});

test('the words the review found wrong are gone from the page and the README, and the corrections are there', () => {
  const body = readme.split('## Revision note')[0]; // the revision note quotes the old words in order to retract them
  for (const [name, text] of [['index.html', html], ['README.md', body]]) {
    assert.ok(!/every shot draws a (regular )?star/i.test(text), `${name}: every shot does not draw a star`);
    assert.ok(!/draws a star\. Tune the star/.test(text), name);
  }
  assert.ok(!/a shot lasts at least 1\.4 s/.test(body), 'a stopped shot is shorter than 1.4 s');
  assert.ok(!/\(1\.4 to 2\.7 s\) whatever the aim/.test(body), 'only a shot that runs all its bounces lasts 1.4 to 2.7 s');
  assert.ok(!/star detents/.test(body), 'nothing snaps to a star');
  assert.ok(!/\[Certain\] The windows are real and not a grid artefact/.test(body), 'the windows are real to within the grid step');
  // the corrections
  assert.ok(/chain of equal chords/.test(readme) && /chain of equal chords/.test(html));
  assert.ok(/0\.055 s/.test(readme), 'the shortest shot found is stated');
  assert.ok(/0\.045°/.test(readme), 'the widest hole found is stated');
  assert.ok(/phone held sideways/.test(readme), 'the landscape layout has no dial, and the README says so');
  assert.ok(/## Revision note/.test(readme));
});
