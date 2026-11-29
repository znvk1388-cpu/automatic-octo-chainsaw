'use strict';
/* v64.22 单习惯分享卡：模型、HTML、菜单接线与点击打开。画布绘制不做单测（浏览器能力）。 */
const test = require('node:test');
const assert = require('node:assert/strict');
const createHabitCard = require('../src/habit-card.js');

function shiftYmd(date, delta) {
  const [y, m, d] = date.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + delta);
  const p = n => String(n).padStart(2, '0');
  return dt.getFullYear() + '-' + p(dt.getMonth() + 1) + '-' + p(dt.getDate());
}

function fixture(options) {
  options = options || {};
  const sheetCalls = [], menuHtml = [], handlers = {};
  const items = [Object.assign({ id: 'habit', name: '睡前读书', color: '#7F77DD', type: 'check', target: 1, createdAt: '2026-10-15' }, options.item || {})];
  const logs = {};
  (options.done || ['2026-11-25', '2026-11-26', '2026-11-27', '2026-11-28', '2026-11-29']).forEach(date => {
    logs[date] = logs[date] || {};
    logs[date].habit = { d: true, v: 1 };
  });
  const root = {
    document: {
      addEventListener(name, fn) { handlers[name] = fn; },
      getElementById(id) {
        if (id === 'sheetBody') return { insertAdjacentHTML(pos, html) { menuHtml.push(html); } };
        return null;
      },
      createElement() { return { setAttribute() {}, click() {} }; },
      body: { appendChild() {} },
      documentElement: null
    },
    navigator: options.navigator || {},
    requestAnimationFrame(fn) { fn(); },
    Store: { s: { items, logs, freezes: options.freezes || {}, settings: {} }, commit() { throw Error('HabitCard must not write data'); } },
    Engine: {
      isDue(it, day) { return day >= it.createdAt && day <= '2026-11-29'; },
      isDone(it, day) { return !!(logs[day] && logs[day][it.id] && logs[day][it.id].d); },
      isSkipped(day, id) { return !!(logs[day] && logs[day][id] && logs[day][id].s); },
      isRestDay() { return false; },
      streakOf() { return 5; },
      bestStreak() { return 9; },
      itemRate() { return 62.5; }
    },
    U: {
      today() { return '2026-11-29'; },
      shiftYmd,
      esc(v) { return String(v == null ? '' : v); },
      prettyDate(d) { return d; }
    },
    UI: {
      openHabitMenu() { menuHtml.push('menu-opened'); },
      sheet(title, html) { sheetCalls.push({ title, html }); },
      closeSheet() {}
    }
  };
  return { root, card: createHabitCard(root), sheetCalls, menuHtml, handlers, items, logs };
}

test('buildModel reads the habit, streaks, rate and a fixed grid of cells', () => {
  const f = fixture();
  const m = f.card.buildModel('habit');
  assert.ok(m, 'model exists for a live habit');
  assert.equal(m.name, '睡前读书');
  assert.equal(m.color, '#7F77DD');
  assert.equal(m.streak, 5);
  assert.equal(m.best, 9, 'best never below current streak');
  assert.equal(m.rate30, 63);
  assert.equal(m.cells.length, f.card.GRID_DAYS);
  assert.equal(m.start, shiftYmd('2026-11-29', -(f.card.GRID_DAYS - 1)));
  const doneCell = m.cells.find(c => c.date === '2026-11-27');
  assert.equal(doneCell.done, true);
  assert.equal(doneCell.off, false);
  const earlyCell = m.cells.find(c => c.date === '2026-10-10');
  assert.equal(earlyCell.off, true, 'days before the habit existed render as off');
  assert.equal(m.cells[m.cells.length - 1].today, true, 'last cell is today');
  assert.equal(f.card.buildModel('missing'), null);
});

test('frozen and skipped days surface on their cells without changing counts', () => {
  const f = fixture({ freezes: { '2026-11-20': 1 }, done: ['2026-11-25', '2026-11-29'] });
  const m = f.card.buildModel('habit');
  assert.equal(m.cells.find(c => c.date === '2026-11-20').frozen, true);
  assert.equal(m.cells.find(c => c.date === '2026-11-26').done, false);
});

test('sheet HTML hides system sharing until a PNG is ready', () => {
  const f = fixture();
  const html = f.card.sheetHtml(f.card.buildModel('habit'));
  assert.match(html, /rg-hcard-canvas/);
  assert.match(html, /data-rg-hact="save"/);
  assert.match(html, /保存图片/);
  assert.doesNotMatch(html, /系统分享/, 'no share button without navigator.share');
  const shareable = fixture({ navigator: { share() {}, canShare() { return true; } } });
  assert.match(shareable.card.sheetHtml(shareable.card.buildModel('habit')), /data-rg-hact="share" style="display:none"/);
});

test('resolveColor passes hex through and falls back to the accent for var() colors', () => {
  const f = fixture();
  const p = { accent: '#3c5bcc' };
  assert.equal(f.card.resolveColor('#FF8800', p), '#FF8800');
  assert.equal(f.card.resolveColor('var(--accent)', p), '#3c5bcc');
  assert.equal(f.card.resolveColor('', p), '#3c5bcc');
});

test('install wraps the habit menu and a tap on the entry opens the card sheet', () => {
  const f = fixture();
  assert.equal(f.card.install(), true);
  assert.equal(f.card.install(), false, 'install is one-shot');
  f.root.UI.openHabitMenu('habit');
  const button = f.menuHtml.find(html => html.indexOf('data-rg-hcard') >= 0);
  assert.ok(button, 'menu gains a share entry');
  assert.match(button, /把这份坚持分享出去/);
  f.handlers.click({ target: { closest(sel) { return sel === '[data-rg-hcard]' ? { dataset: { rgHcard: 'habit' } } : null; } }, preventDefault() {} });
  assert.equal(f.sheetCalls.length, 1, 'tapping the entry opens the card sheet');
  assert.equal(f.sheetCalls[0].title, '分享坚持卡');
  assert.match(f.sheetCalls[0].html, /rg-hcard-canvas/);
});

test('tapping a non-matching target leaves the sheet alone', () => {
  const f = fixture();
  f.card.install();
  f.handlers.click({ target: { closest() { return null; } }, preventDefault() {} });
  assert.equal(f.sheetCalls.length, 0);
});

test('weekly card uses weeks and does not print a 0% rate for an unscheduled period', () => {
  const f = fixture({item: {schedule: {type: 'timesPerWeek', n: 3}}});
  f.root.Engine.streakUnit = () => '周';
  f.root.Engine.dueDaysOf = () => 0;
  const model = f.card.buildModel('habit');
  assert.equal(model.unit, '周');
  assert.equal(model.rate30, null);
  assert.match(f.card.sheetHtml(model), /连续 5 周，历史最佳 9 周/);
});
