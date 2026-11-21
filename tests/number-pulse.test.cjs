'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const createPulse = require('../src/number-pulse.js');

function fixture() {
  const els = {}, animations = [];
  function element(id, text) {
    return {
      id,
      textContent: text != null ? text : '0',
      animate(frames, options) { const a = {frames, options}; animations.push(a); return a; },
      closest(selector) { return selector === '.ring-txt' ? (els.ringTxt || null) : null; }
    };
  }
  els.streakNum = element('streakNum', '3');
  els.monthNum = element('monthNum', '2');
  els.bestNum = element('bestNum', '7');
  els.pPercent = element('pPercent', '40%');
  els.ringPct = element('ringPct', '40');
  els.ringTxt = {className: 'ring-txt'};
  const fx = {bumps: [], bump(target, name) { this.bumps.push([target, name]); }};
  const doc = {hidden: false, getElementById: id => els[id] || null};
  const media = {matches: false};
  const root = {
    document: doc, matchMedia: () => media, FX: fx,
    requestAnimationFrame: fn => fn(),
    Store: {commit() { throw Error('NumberPulse must not write data'); }}
  };
  return {pulse: createPulse(root), root, els, animations, fx, media, doc};
}

test('scan watches the known number elements and does not animate the first sighting', () => {
  const f = fixture();
  assert.equal(f.pulse.scan(), 5);
  assert.equal(f.animations.length, 0);
  assert.equal(f.pulse.onTextChange(f.els.streakNum), false, 'unchanged value stays still');
  assert.equal(f.animations.length, 0);
});

test('a real value change pops the number once with transform-only frames', () => {
  const f = fixture(); f.pulse.scan();
  f.els.streakNum.textContent = '4';
  assert.equal(f.pulse.onTextChange(f.els.streakNum), true);
  assert.equal(f.animations.length, 1);
  const a = f.animations[0];
  assert.equal(a.options.fill, 'none');
  for (const frame of a.frames) assert.ok(Object.keys(frame).every(key => ['transform', 'offset'].includes(key)));
  assert.equal(f.pulse.onTextChange(f.els.streakNum), false, 'repeated report of the same value does not pop again');
  assert.equal(f.animations.length, 1);
  f.pulse.scan();
  assert.equal(f.animations.length, 1, 'rescan does not replay the animation');
});

test('ringPct reuses the legacy ringBump animation instead of its own WAAPI pop', () => {
  const f = fixture(); f.pulse.scan();
  f.els.ringPct.textContent = '80';
  assert.equal(f.pulse.onTextChange(f.els.ringPct), true);
  assert.equal(f.animations.length, 0);
  assert.equal(f.fx.bumps.length, 1);
  assert.equal(f.fx.bumps[0][0], f.els.ringTxt);
  assert.equal(f.fx.bumps[0][1], 'bump');
});

test('reduced motion and hidden pages stay still but keep the recorded value', () => {
  const f = fixture(); f.pulse.scan();
  f.media.matches = true;
  f.els.bestNum.textContent = '9';
  assert.equal(f.pulse.onTextChange(f.els.bestNum), true);
  assert.equal(f.animations.length, 0);
  f.media.matches = false;
  f.doc.hidden = true;
  f.els.bestNum.textContent = '10';
  assert.equal(f.pulse.onTextChange(f.els.bestNum), true);
  assert.equal(f.animations.length, 0);
  f.doc.hidden = false;
  f.els.bestNum.textContent = '11';
  assert.equal(f.pulse.onTextChange(f.els.bestNum), true);
  assert.equal(f.animations.length, 1);
});

test('elements without animate support and unregistered nodes are handled safely', () => {
  const f = fixture(); f.pulse.scan();
  f.els.pPercent.animate = undefined;
  f.els.pPercent.textContent = '90%';
  assert.doesNotThrow(() => f.pulse.onTextChange(f.els.pPercent));
  assert.equal(f.animations.length, 0);

  const stray = fixture();
  assert.equal(stray.pulse.onTextChange(stray.els.monthNum), false, 'unregistered node is only recorded');
  stray.els.monthNum.textContent = '5';
  assert.equal(stray.pulse.onTextChange(stray.els.monthNum), true);
  assert.equal(stray.animations.length, 1);
});

test('install is idempotent in environments without MutationObserver', () => {
  const f = fixture();
  assert.doesNotThrow(() => { f.pulse.install(); f.pulse.install(); });
  assert.equal(f.animations.length, 0);
});
