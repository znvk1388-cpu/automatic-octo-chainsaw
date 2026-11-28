'use strict';
/* v64.21 手感优化回归：
 * 1. 连续天数旁的剩余保护券盾牌（Product.streakLine，显示与无障碍描述一致）
 * 2. 里程碑达成日期（庆祝时写入 settings.milestoneDates，milestones() 带出，阶梯卡片显示）
 * 3. 打卡确认文案轮换、J/K 切日、日记快捷入口：源码级接线断言
 * 4. 版本与缓存号（sw.js 64.21、BUILD_ID 64.21、v64.css 新样式）
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root_ = path.join(__dirname, '..');
const source = fs.readFileSync(path.join(root_, 'src/app.bundle.js'), 'utf8');
const standalone = s => s.replace(/,\s*$/, ';');

function app(settings) {
  const NativeDate = Date;
  const now = new NativeDate(2026, 10, 28, 12).getTime();
  class FixedDate extends NativeDate {
    constructor(...args) { super(...(args.length ? args : [now])); }
    static now() { return now; }
  }
  const storage = new Map();
  const context = { Date: FixedDate, Store: { rev: 1, s: {}, save() {}, commit(fn) { if (fn) fn(context.Store.s); context.Store.rev++; } }, addEventListener() {}, dispatchEvent() {}, Event: class {},
    document: { addEventListener() {}, getElementById() { return null; }, querySelector() { return null; } }, navigator: {},
    localStorage: { getItem(key) { return storage.get(key) || null; }, setItem(key, value) { storage.set(key, value); } },
    setTimeout() { return 0; }, clearTimeout() {}, setInterval() { return 0; }, clearInterval() {} };
  context.window = context;
  vm.createContext(context);
  vm.runInContext(standalone(source.slice(0, source.indexOf('window.ErrLog='))), context);
  const historyPath = path.join(root_, 'src/history-engine.js');
  if (fs.existsSync(historyPath)) vm.runInContext(fs.readFileSync(historyPath, 'utf8'), context);
  vm.runInContext(standalone(source.slice(source.indexOf('window.Engine='), source.indexOf('window.Parse='))), context);
  vm.runInContext(standalone(source.slice(source.indexOf('window.Extra='), source.indexOf('window.Lock='))), context);
  vm.runInContext(standalone(source.slice(source.indexOf('window.Product='), source.indexOf('window.UI='))), context);
  context.Store.s = { items: [], logs: {}, notes: {}, moods: {}, media: {}, freezes: {}, settings: Object.assign({ weekStart: 1, seedPts: 0, nickname: 'test', freezeLeft: 2 }, settings || {}) };
  context.Store.rev++;
  if (context.Engine.bustCache) context.Engine.bustCache();
  return context;
}

test('streak line shows the remaining freeze shields next to the streak count', () => {
  const c = app();
  const today = c.U.today();
  c.Store.s.freezes[today] = 1;
  const html = c.Product.streakLine(null);
  assert.match(html, /连续 <b id="streakNum">1<\/b> 天/);
  assert.match(html, /rg-shield/);
  assert.match(html, /🛡×2/);
  assert.match(html, /aria-label="[^"]*剩余保护券 2 张/);
});

test('streak line omits the shield when no freeze is left', () => {
  const none = app({ freezeLeft: 0 });
  none.Store.s.freezes[none.U.today()] = 1;
  assert.doesNotMatch(none.Product.streakLine(null), /rg-shield/);
  const missing = app({ freezeLeft: undefined });
  missing.Store.s.freezes[missing.U.today()] = 1;
  assert.doesNotMatch(missing.Product.streakLine(null), /rg-shield/);
});

test('milestones expose the recorded achievement date and default to empty', () => {
  const c = app();
  c.Store.s.settings.milestoneDates = { '7': '2026-11-20' };
  const ladder = c.Extra.milestones();
  assert.equal(ladder.find(x => x.n === 7).date, '2026-11-20');
  assert.equal(ladder.find(x => x.n === 3).date, '');
});

test('crossing a milestone records the date into settings.milestoneDates', () => {
  assert.ok(source.includes('(t.settings.milestoneDates=t.settings.milestoneDates||{})[e]=U.today()'),
    'celebration commit must stamp the achievement date');
  assert.ok(source.includes('class="ld-d"'), 'ladder card must render the achievement date');
});

test('check confirmation copy rotates while the undo action stays intact', () => {
  assert.ok(source.includes('["已打卡 · ","记下了 · ","打完了 · ","今天算数 · "]'), 'rotation pool is wired');
  assert.ok(source.includes('+t.name}(t),"撤销"'), 'undo label is untouched');
});

test('J and K walk through days with the day panel open or closed', () => {
  assert.ok(source.includes('if("j"===t.key||"J"===t.key)return t.preventDefault(),void(UI.openDayPanel&&UI.openDayPanel(U.shiftYmd(U.today(),-1)))'),
    'J opens yesterday without a sheet');
  assert.ok(source.includes('if("k"===t.key||"K"===t.key)return t.preventDefault(),void(UI.openDayPanel&&UI.openDayPanel(U.today()))'),
    'K opens today without a sheet');
  assert.ok(source.includes("'#sheet [data-act=\"dayfreeze\"],#sheet [data-act=\"daytick\"]'"),
    'with a sheet open J/K follows the visible day');
  assert.ok(source.includes('<span>j / k</span>'), 'shortcut help lists J/K');
  assert.ok(source.includes('查看前一天 / 后一天'), 'about help lists J/K');
});

test('checking a habit offers the diary entry when today is still unwritten', () => {
  assert.ok(source.includes('window.Diary&&Diary.needsWrite(U.today())?{label:"写一句日记"'),
    'undo bar swaps to the diary action for an empty diary');
  assert.ok(source.includes('UI.setDiaryView&&UI.setDiaryView("write")'), 'action opens the diary write view');
  assert.ok(source.includes(':{label:"记一句",fn:()=>UI.openNoteSheet(t.id,e)}'), 'fallback keeps the habit note action');
});

test('version, cache and styles are bumped together', () => {
  assert.ok(source.includes('BUILD_ID:"64.21"'), 'bundle build id is 64.21');
  const sw = fs.readFileSync(path.join(root_, 'sw.js'), 'utf8');
  assert.ok(sw.includes("CACHE_PREFIX + '64.21'"), 'service worker cache is 64.21');
  const css = fs.readFileSync(path.join(root_, 'assets/v64.css'), 'utf8');
  assert.ok(css.includes('.rg-shield'), 'shield badge style exists');
  assert.ok(css.includes('.ld-d'), 'milestone date style exists');
});
