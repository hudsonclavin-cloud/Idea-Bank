// The pure parts of the sound: the scale, the pop ladder, the instruments. (What the synthesis actually produces
// is measured in a browser by browser.mjs, which renders every cue offline and reads the samples.)
// Node built-ins only. Run: node --test ideas/83-rosette/*.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const A = createRequire(import.meta.url)('./audio.js');
const R = createRequire(import.meta.url)('./rosette.js');

test('the scale is C major pentatonic: an octave is exactly double, no two notes a semitone apart, middle C is 261.63 Hz', () => {
  assert.ok(Math.abs(A.noteFreq(0) - 261.6256) < 1e-9);
  for (let i = -5; i < 20; i++) {
    assert.ok(Math.abs(A.noteFreq(i + 5) / A.noteFreq(i) - 2) < 1e-12, `octave at ${i}`);
    assert.ok(A.noteFreq(i + 1) > A.noteFreq(i), 'rising');
    const semis = 12 * Math.log2(A.noteFreq(i + 1) / A.noteFreq(i));
    assert.ok(semis > 1.99 && semis < 3.01, `step ${i} is ${semis.toFixed(3)} semitones`); // whole tones and minor thirds only
  }
});

test('every wall note and every pop is in a pleasant, safe range; the pop ladder climbs and then holds', () => {
  for (let note = 0; note < R.NOTES; note++) {
    const f = A.noteFreq(note);
    assert.ok(f >= 250 && f <= 1000, `wall note ${note}: ${f} Hz`);
  }
  let prev = 0;
  for (let i = 0; i < 30; i++) {
    const f = A.popFreq(i);
    assert.ok(f >= prev, 'the ladder never falls');
    assert.ok(f >= 500 && f <= 2200, `pop ${i}: ${f} Hz`);
    prev = f;
  }
  assert.equal(A.popFreq(9), A.popFreq(25));
  assert.ok(A.popFreq(0) < A.popFreq(5) && A.popFreq(5) < A.popFreq(9));
});

test('five instruments, one per colour, each distinct; no partial of any instrument can reach the ear above 16 kHz', () => {
  assert.equal(A.TIMBRES.length, R.COLOURS);
  assert.equal(new Set(A.TIMBRES.map((t) => JSON.stringify(t.partials))).size, R.COLOURS);
  for (const t of A.TIMBRES) {
    assert.ok(t.attack > 0 && t.attack <= 0.03 && t.decay > 0.2 && t.decay <= 1);
    for (const [ratio, amp] of t.partials) {
      assert.ok(amp > 0 && amp <= 1);
      assert.ok(A.popFreq(9) * ratio < 16000, `${t.name} partial ${ratio}`);
    }
  }
});
