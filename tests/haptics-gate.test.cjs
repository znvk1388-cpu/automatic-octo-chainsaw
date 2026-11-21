'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const createGate = require('../src/haptics-gate.js');

function fixture(options) {
  const opts = options || {};
  const storage = new Map();
  const calls = {vibrations: [], toasts: [], inserts: [], appends: [], created: []};

  function el(tag) {
    const node = {
      tag, children: [], handlers: {}, attrs: {}, className: '', textContent: '', type: '',
      setAttribute(name, value) { node.attrs[name] = value; },
      appendChild(child) { node.children.push(child); return child; },
      addEventListener(name, fn) { (node.handlers[name] = node.handlers[name] || []).push(fn); },
      classList: {
        contains(name) { return (' ' + node.className + ' ').indexOf(' ' + name + ' ') >= 0; },
        toggle(name, force) {
          const has = this.contains(name);
          const on = force === undefined ? !has : !!force;
          if (on && !has) node.className = (node.className + ' ' + name).trim();
          if (!on && has) node.className = node.className.split(/\s+/).filter(c => c !== name).join(' ');
          return on;
        }
      },
      querySelector(selector) {
        if (selector === '.k') return node.children.find(c => c.className === 'k') || null;
        return null;
      }
    };
    calls.created.push(node);
    return node;
  }

  const parent = {
    insertBefore(row, ref) { calls.inserts.push([row, ref]); },
    appendChild(row) { calls.appends.push(row); }
  };
  const soundCell = el('div');
  soundCell.parentNode = parent;
  soundCell.nextSibling = null;
  soundCell.nextElementSibling = null;
  Object.defineProperty(soundCell, 'querySelector', {value: sel => sel === '.k' ? {textContent: '打卡音效'} : null});

  const doc = {
    documentElement: {},
    createElement: tag => el(tag),
    querySelectorAll: selector => selector === '.line-cell' ? [soundCell] : []
  };

  const nav = {};
  if (opts.vibrate !== false) nav.vibrate = function (pattern) { calls.vibrations.push(pattern); return true; };

  const root = {
    navigator: nav,
    localStorage: {
      getItem: key => storage.has(key) ? storage.get(key) : null,
      setItem: (key, value) => storage.set(key, String(value))
    },
    document: doc,
    requestAnimationFrame: fn => fn(),
    U: {toast: message => calls.toasts.push(message)},
    Store: {commit() { throw Error('HapticsGate must not write habit data'); }}
  };
  return {gate: createGate(root), root, calls, storage, soundCell, nav, doc};
}

test('wrap keeps default vibration on and silences it once the preference is off', () => {
  const f = fixture();
  f.gate.install();
  assert.equal(f.gate.enabled(), true);
  assert.equal(f.nav.vibrate(8), true);
  assert.equal(f.calls.vibrations.length, 1);

  f.gate.setEnabled(false);
  assert.equal(f.gate.enabled(), false);
  assert.equal(f.nav.vibrate(8), false, 'wrapped vibrate becomes a silent no-op');
  assert.equal(f.calls.vibrations.length, 1, 'no hardware call happens while disabled');

  f.gate.setEnabled(true);
  assert.equal(f.nav.vibrate([80, 60, 80]), true);
  assert.deepEqual(f.calls.vibrations[1], [80, 60, 80]);
});

test('settings page gets one switch row right after the sound row', () => {
  const f = fixture();
  f.gate.install();
  assert.equal(f.calls.appends.length, 1);
  const row = f.calls.appends[0];
  assert.ok(row.classList.contains('rgz-haptic-cell'));
  const btn = row.children[1];
  assert.ok(btn.classList.contains('rgz-haptic-sw'));
  assert.ok(btn.classList.contains('on'));
  assert.equal(btn.attrs['aria-checked'], 'true');
  assert.equal(btn.attrs['role'], 'switch');

  f.soundCell.nextElementSibling = row;
  f.soundCell.nextSibling = row;
  assert.equal(f.gate.ensureRow(f.doc), true);
  assert.equal(f.calls.appends.length, 1, 'no duplicate row on re-render');
});

test('toggling the switch persists the preference and confirms with one short buzz', () => {
  const f = fixture();
  f.gate.install();
  const btn = f.calls.appends[0].children[1];
  const click = {preventDefault() {}, stopPropagation() {}};

  btn.handlers.click[0](click);
  assert.equal(f.storage.get('rgz.haptics'), '0');
  assert.equal(btn.attrs['aria-checked'], 'false');
  assert.equal(btn.classList.contains('on'), false);
  assert.equal(f.calls.vibrations.length, 0, 'turning off does not buzz');
  assert.ok(f.calls.toasts[0].includes('关闭'));

  btn.handlers.click[0](click);
  assert.equal(f.storage.get('rgz.haptics'), '1');
  assert.equal(btn.attrs['aria-checked'], 'true');
  assert.ok(btn.classList.contains('on'));
  assert.equal(f.calls.vibrations.length, 1);
  assert.equal(f.calls.vibrations[0], 12);
});

test('devices without a vibrate API stay untouched: no wrap, no injected row', () => {
  const f = fixture({vibrate: false});
  f.gate.install();
  assert.equal(f.nav.vibrate, undefined);
  assert.equal(f.gate.enabled(), false);
  assert.equal(f.calls.appends.length, 0);
  assert.equal(f.calls.inserts.length, 0);
});

test('a page without the sound row simply has nothing to attach to', () => {
  const f = fixture();
  f.soundCell.querySelector = () => ({textContent: '按时段分组'});
  assert.equal(f.gate.ensureRow(f.doc), false);
  assert.equal(f.calls.appends.length, 0);
});
