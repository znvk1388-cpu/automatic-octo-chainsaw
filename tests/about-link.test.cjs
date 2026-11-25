'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const createLink = require('../src/about-link.js');

function el(tag) {
  const node = {
    tag, children: [], attrs: {}, className: '', textContent: '',
    setAttribute(name, value) { node.attrs[name] = value; },
    appendChild(child) { node.children.push(child); return child; },
    querySelector(selector) {
      const name = selector.replace(/^\./, '');
      return node.children.find(c => (' ' + c.className + ' ').indexOf(' ' + name + ' ') >= 0) || null;
    }
  };
  return node;
}

function fixture(groups) {
  const doc = {
    documentElement: {},
    querySelectorAll(selector) { return selector === '.me-groups' ? groups : []; },
    createElement: el
  };
  const root = {
    document: doc,
    requestAnimationFrame: fn => fn(),
    Store: {commit() { throw Error('AboutLink must not write data'); }}
  };
  return {link: createLink(root), doc, groups};
}

test('one card is appended to the me-page groups and it opens the about page', () => {
  const host = el('div'); host.className = 'me-groups';
  host.appendChild(Object.assign(el('button'), {className: 'me-group'}));
  const f = fixture([host]);
  assert.equal(f.link.ensure(f.doc), 1);
  const card = host.children[1];
  assert.equal(card.tag, 'a', 'it is a real link, so it works without JavaScript handlers');
  assert.equal(card.attrs.href, 'about.html');
  assert.ok((' ' + card.className + ' ').includes(' me-group '), 'reuses the existing card styling');
  assert.equal(card.children[0].attrs['aria-hidden'], 'true', 'icon is decorative');
  assert.equal(card.children[1].children[0].textContent, '关于与反馈');
  assert.ok(card.children[1].children[1].textContent.includes('隐私政策'));
});

test('re-rendering the page never stacks a second card', () => {
  const host = el('div'); host.className = 'me-groups';
  host.appendChild(Object.assign(el('button'), {className: 'me-group'}));
  const f = fixture([host]);
  assert.equal(f.link.ensure(f.doc), 1);
  assert.equal(f.link.ensure(f.doc), 0);
  assert.equal(host.children.length, 2);
});

test('containers without real group cards are left alone', () => {
  const empty = el('div'); empty.className = 'me-groups';
  const f = fixture([empty]);
  assert.equal(f.link.ensure(f.doc), 0);
  assert.equal(empty.children.length, 0);
});

test('install is idempotent and safe without MutationObserver', () => {
  const f = fixture([]);
  assert.doesNotThrow(() => { f.link.install(); f.link.install(); });
});

test('the link points at a page the server actually serves', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.ok(server.includes("'/about.html'"), 'about.html is in the static allow-list');
  assert.ok(fs.existsSync(path.join(__dirname, '..', 'about.html')));
});
