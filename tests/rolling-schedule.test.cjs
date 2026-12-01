'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const dir = path.join(__dirname, '..', 'src');
const source = fs.readFileSync(path.join(dir, 'app.bundle.js'), 'utf8');
const history = fs.readFileSync(path.join(dir, 'history-engine.js'), 'utf8');

function fixture(today = [2026, 11, 1]) {
  const time = new Date(...today, 12).getTime();
  class FixedDate extends Date {
    constructor(...args) { super(...(args.length ? args : [time])); }
    static now() { return time; }
  }
  const c = { Date: FixedDate, Store: { rev: 1, s: { items: [], logs: {}, freezes: {}, settings: {} } } };
  c.window = c;
  c.RollingSchedule = rolling;
  vm.createContext(c);
  const section = (from, to) => source.slice(source.indexOf(from), source.indexOf(to)).replace(/,\s*$/, ';');
  vm.runInContext(section('window.U=', 'window.ErrLog='), c);
  vm.runInContext(history, c);
  vm.runInContext(section('window.Engine=', 'window.Parse='), c);
  const item = { id: 'read', name: '阅读', type: 'check', schedule: {type: 'rolling', n: 3, days: 7}, createdAt: new Date(2026, 9, 1, 12).getTime() };
  c.Store.s.items.push(item);
  const write = (date, log = {d: true, v: 1}) => {
    c.Store.s.logs[date] = {read: log};
    c.Store.rev++;
  };
  return { c, item, write };
}

const rolling = require('../src/rolling-schedule.js');

test('rolling plans accept integer windows and targets within their range', () => {
  for (const plan of [null, {}, {type: 'daily', n: 3, days: 7}, {type: 'rolling', n: 1, days: 1}, {type: 'rolling', n: 31, days: 30}, {type: 'rolling', n: 0, days: 7}, {type: 'rolling', n: '3', days: 7}, {type: 'rolling', n: 2.2, days: 7}, {type: 'rolling', n: 3, days: 31}]) {
    assert.equal(rolling.valid(plan), false);
  }
  assert.equal(rolling.valid({type: 'rolling', n: 1, days: 2}), true);
  assert.equal(rolling.valid({type: 'rolling', n: 3, days: 7}), true);
  assert.equal(rolling.valid({type: 'rolling', n: 30, days: 30}), true);
});

test('rolling windows cross calendar weeks and drop the oldest day as they advance', () => {
  const {c, item, write} = fixture();
  write('2026-11-24'); write('2026-11-26'); write('2026-11-28'); write('2026-11-30');
  const prior = rolling.progress(item, '2026-11-30', c);
  assert.deepEqual(prior, {from:'2026-11-24', to:'2026-11-30', days:7, done:4, target:3, left:0, ok:true, ready:true, eligible:7, neutral:false});
  const current = rolling.progress(item, undefined, c);
  assert.equal(current.from, '2026-11-25');
  assert.equal(current.done, 3);
  assert.equal(current.ok, true);
  c.Store.s.settings.weekStart = 0;
  assert.deepEqual(rolling.progress(item, undefined, c), current);
  assert.equal(rolling.progress(item, '2026-12-02', c), null);
});

test('habit completion counts once per calendar day, including a minimum completion', () => {
  const {c, item, write} = fixture();
  Object.assign(item, {type: 'count', target: 5});
  write('2026-11-27', {v: 80, d: true});
  write('2026-11-29', {v: 2, d: false});
  write('2026-11-30', {v: 1, mini: true, d: true});
  assert.deepEqual(rolling.progress(item, undefined, c), {from:'2026-11-25', to:'2026-12-01', days:7, done:2, target:3, left:1, ok:false, ready:true, eligible:7, neutral:false});
});

test('the initial partial window can succeed early but is not ready to fail', () => {
  const {c, item, write} = fixture();
  item.createdAt = new Date(2026, 10, 29, 12).getTime();
  assert.equal(rolling.progress(item, undefined, c).ready, false);
  write('2026-11-29'); write('2026-11-30'); write('2026-12-01');
  const p = rolling.progress(item, undefined, c);
  assert.equal(p.ready, false);
  assert.equal(p.ok, true);
  assert.equal(p.eligible, 3);
  assert.equal(rolling.progress(item, '2026-11-28', c), null);
});

test('history snapshots preserve old completion windows when the rolling quota changes', () => {
  const {c, item, write} = fixture();
  write('2026-11-25'); write('2026-11-27'); write('2026-11-29');
  const old = rolling.progress(item, '2026-11-30', c);
  const patch = {schedule: {type: 'rolling', n: 2, days: 5}};
  c.HistoryModel.beforeEdit(c.Store.s, item, patch);
  Object.assign(item, patch);
  c.HistoryModel.afterEdit(c.Store.s, item);
  c.Store.rev++;
  assert.deepEqual(rolling.progress(item, '2026-11-30', c), old);
  const changed = rolling.progress(item, undefined, c);
  assert.equal(changed.days, 5);
  assert.equal(changed.target, 2);
  assert.equal(changed.done, 0);
  assert.equal(changed.eligible, 1);
  assert.equal(changed.ready, false);
});

test('switching from daily and pausing prevent previous completions crossing the rule boundary', () => {
  const {c, item, write} = fixture();
  item.planHistory = [
    {from:'2026-10-01', rule: {schedule:{type:'daily'}}},
    {from:'2026-11-23', rule: c.HistoryModel.snapshot(item)},
    {from:'2026-11-28', rule: c.HistoryModel.snapshot({...item, pausedFrom:'2026-11-28', pausedUntil:'2026-11-29'})}
  ];
  ['2026-11-20','2026-11-21','2026-11-22','2026-11-23','2026-11-25','2026-11-27','2026-11-28','2026-11-30'].forEach(day => write(day));
  assert.equal(rolling.progress(item, '2026-11-22', c), null);
  assert.equal(rolling.progress(item, '2026-11-24', c).done, 1);
  assert.equal(rolling.progress(item, '2026-11-28', c).neutral, true);
  const resumed = rolling.progress(item, undefined, c);
  assert.equal(resumed.ready, false);
  assert.equal(resumed.done, 1);
  assert.equal(resumed.eligible, 2);
});

test('skips and protection preserve the target, and an actual protected check-in counts', () => {
  const {c, item, write} = fixture();
  item.schedule = {type: 'rolling', n: 4, days: 4};
  write('2026-11-28', {d:true, s:true});
  c.Store.s.freezes['2026-11-29'] = 1;
  c.Store.s.freezes['2026-11-30'] = 1;
  write('2026-11-30');
  const window = rolling.progress(item, undefined, c);
  assert.equal(window.ready, true);
  assert.equal(window.eligible, 2);
  assert.equal(window.target, 4);
  assert.equal(window.done, 1);
  assert.equal(window.neutral, true);
});

test('March and November DST weeks still contain exactly seven calendar dates', () => {
  for (const [today, oldest, anchor, expected] of [
    [[2026,2,10], '2026-03-04', '2026-03-10', '2026-03-04'],
    [[2026,10,4], '2026-10-29', '2026-11-04', '2026-10-29']
  ]) {
    const {c, item, write} = fixture(today);
    item.createdAt = new Date(2026, 0, 1, 12).getTime();
    write(oldest); write(anchor);
    const p = rolling.progress(item, anchor, c);
    assert.equal(p.from, expected);
    assert.equal(p.eligible, 7);
    assert.equal(p.done, 2);
  }
});
