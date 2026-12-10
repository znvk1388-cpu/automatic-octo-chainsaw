'use strict';
/* v64.22 回归：
 * 1. 回顾页 Insights 新增「重启韧性」卡：断签次数与接回速度（数据全部本机计算）
 * 2. 今日页「距纪录还差 N 天」提示、分享卡接线、版本一致性
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root_ = path.join(__dirname, '..');
const source = fs.readFileSync(path.join(root_, 'src/app.bundle.js'), 'utf8');
const standalone = s => s.replace(/,\s*$/, ';');

function app() {
  const NativeDate = Date;
  const now = new NativeDate(2026, 10, 29, 12).getTime();
  class FixedDate extends NativeDate {
    constructor(...args) { super(...(args.length ? args : [now])); }
    static now() { return now; }
  }
  const storage = new Map();
  const context = { Date: FixedDate, Store: { rev: 1, s: {}, save() {}, commit(fn) { if (fn) fn(context.Store.s); context.Store.rev++; } }, addEventListener() {}, dispatchEvent() {}, Event: class {},
    document: { addEventListener() {}, getElementById() { return null; } }, navigator: {},
    localStorage: { getItem(key) { return storage.get(key) || null; }, setItem(key, value) { storage.set(key, value); } },
    setTimeout() { return 0; }, clearTimeout() {}, setInterval() { return 0; }, clearInterval() {} };
  context.window = context;
  vm.createContext(context);
  vm.runInContext(standalone(source.slice(0, source.indexOf('window.ErrLog='))), context);
  const historyPath = path.join(root_, 'src/history-engine.js');
  if (fs.existsSync(historyPath)) vm.runInContext(fs.readFileSync(historyPath, 'utf8'), context);
  vm.runInContext(standalone(source.slice(source.indexOf('window.Engine='), source.indexOf('window.Parse='))), context);
  vm.runInContext(fs.readFileSync(path.join(root_, 'src/chunk-grow.js'), 'utf8'), context);
  context.Store.s = { items: [], logs: {}, notes: {}, moods: {}, media: {}, freezes: {}, settings: { weekStart: 1, seedPts: 0, nickname: 'test' } };
  context.Store.rev++;
  if (context.Engine.bustCache) context.Engine.bustCache();
  return context;
}

function habit(id = 'habit', schedule = { type: 'daily' }, born = '2026-11-01') {
  return { id, name: '睡前读书', type: 'check', target: 1, unit: '', slot: 'evening', color: '#7F77DD', createdAt: born, schedule };
}
function logsFor(item, dates) { return Object.fromEntries(dates.map(date => [date, { [item.id]: { d: true, v: 1 } }])); }

test('a history with two breaks reports how fast the streak came back', () => {
  const c = app();
  const h = habit();
  const done = [
    '2026-11-01', '2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05',
    '2026-11-06', '2026-11-07', '2026-11-08', '2026-11-09', '2026-11-10',
    '2026-11-12', '2026-11-13',
    '2026-11-15', '2026-11-16', '2026-11-17', '2026-11-18', '2026-11-19',
    '2026-11-20', '2026-11-21', '2026-11-22', '2026-11-23', '2026-11-24',
    '2026-11-25', '2026-11-26', '2026-11-27', '2026-11-28', '2026-11-29'
  ];
  c.Store.s.items = [h];
  c.Store.s.logs = logsFor(h, done);
  c.Engine.bustCache && c.Engine.bustCache();
  const card = c.Insights.all().find(x => x.kind === 'recover');
  assert.ok(card, 'recovery insight renders');
  assert.match(card.title, /中断 2 次/);
  assert.match(card.title, /平均 1 天接回来/);
  assert.match(card.body, /最快 1 天/);
  assert.match(card.body, /2\/2 次在两天内接上/);
  assert.equal(card.tone, 'good');
});

test('frozen days are not counted as breaks, and one break alone stays quiet', () => {
  const c = app();
  const h = habit();
  const done = [
    '2026-11-01', '2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05',
    '2026-11-06', '2026-11-07', '2026-11-08', '2026-11-09', '2026-11-10',
    '2026-11-12', '2026-11-13',
    '2026-11-15', '2026-11-16', '2026-11-17', '2026-11-18', '2026-11-19',
    '2026-11-20', '2026-11-21', '2026-11-22', '2026-11-23', '2026-11-24',
    '2026-11-25', '2026-11-26', '2026-11-27', '2026-11-28', '2026-11-29'
  ];
  c.Store.s.items = [h];
  c.Store.s.logs = logsFor(h, done);
  c.Store.s.freezes = { '2026-11-11': 1, '2026-11-14': 1 };
  c.Engine.bustCache && c.Engine.bustCache();
  assert.equal(c.Insights.all().find(x => x.kind === 'recover'), undefined, 'protected gaps are not breaks');
});

test('an unfinished gap that never came back does not fake an average', () => {
  const c = app();
  const h = habit();
  const done = ['2026-11-01', '2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05', '2026-11-06', '2026-11-07'];
  c.Store.s.items = [h];
  c.Store.s.logs = logsFor(h, done);
  c.Engine.bustCache && c.Engine.bustCache();
  const card = c.Insights.all().find(x => x.kind === 'recover');
  assert.equal(card, undefined, 'a single open-ended gap has no comeback average to show');
});

test('habit card is wired into menu, offline cache and build metadata', () => {
  const index = fs.readFileSync(path.join(root_, 'index.html'), 'utf8');
  assert.ok(index.includes('src/habit-card.js?v=64'), 'index.html loads the habit card module');
  const sw = fs.readFileSync(path.join(root_, 'sw.js'), 'utf8');
  assert.ok(sw.includes('./src/habit-card.js'), 'service worker precaches the module');
  const build = source.match(/BUILD_ID:"([^"]+)"/)?.[1];
  assert.ok(build, 'bundle declares a build id');
  assert.equal(sw.match(/CACHE_PREFIX \+ '([^']+)'/)?.[1], build, 'service worker and bundle versions agree');
  const cardModule = fs.readFileSync(path.join(root_, 'src/habit-card.js'), 'utf8');
  assert.ok(cardModule.includes('data-rg-hcard'), 'module wires the menu entry');
  assert.ok(cardModule.includes("dataset.rgHact === 'save'"), 'module wires the save action');
  assert.ok(cardModule.indexOf("Store.commit") < 0, 'module never writes data');
});

function recoveryCard(schedule, missed, start = 1, protect = []) {
  const c = app();
  const h = habit('h', schedule);
  const day = n => '2026-11-' + String(n).padStart(2, '0');
  c.Store.s.items = [h];
  c.Store.s.logs = logsFor(h, Array.from({length: 29 - start + 1}, (_, i) => start + i).filter(n => !missed.includes(n)).map(day));
  c.Store.s.freezes = Object.fromEntries(protect.map(n => [day(n), 1]));
  c.Engine.bustCache();
  return c.Insights.all().find(x => x.kind === 'recover');
}

test('consecutive misses are one interruption and use calendar days to measure recovery', () => {
  const card = recoveryCard({type: 'daily'}, [11, 12, 13, 19]);
  assert.match(card.title, /中断 2 次.*平均 2 天/);
  assert.match(card.body, /最快 1 天.*1\/2 次在两天内/);
});

test('first-use blanks and flexible weekly days are not interruptions', () => {
  assert.equal(recoveryCard({type: 'daily'}, [], 5), undefined);
  assert.equal(recoveryCard({type: 'timesPerWeek', n: 3}, [5, 11, 12, 15, 18, 26]), undefined);
});

test('unrecovered breaks are counted separately and today is still in progress', () => {
  const card = recoveryCard({type: 'daily'}, [11, 12, 25, 26, 27, 28, 29], 1, [12]);
  assert.match(card.title, /中断 2 次.*平均 2 天/);
  assert.match(card.body, /1 次尚未接上/);
});
