/* A calendar-week overview that shares the app's existing record rules. */
(function (factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory;
  else factory(window).install();
})(function (root) {
  'use strict';
  const labels = {
    done: '完成', mini: '轻量', partial: '部分', skip: '请假', slip: '破戒',
    protected: '保护', rest: '休息', flexible: '未记', today: '待做',
    miss: '漏记', future: '未到', unscheduled: '未排',
  };

  function stateFor(item, day, today, freezes) {
    if (day > today) return 'future';
    const engine = root.Engine;
    if (!engine.isAlive(item, day)) return 'unscheduled';
    if (engine.isSkipped(day, item.id)) return 'skip';
    const plan = engine.itemAtDate(item, day);
    if (plan.archived) return 'unscheduled';
    if (plan.type === 'avoid' && engine.slipped(item, day)) return 'slip';
    if (engine.isDone(item, day)) return engine.getLog(day, item.id)?.mini ? 'mini' : 'done';
    if (engine.progress(item, day) > 0) return 'partial';
    if (!engine.isDue(item, day)) return 'unscheduled';
    if (freezes[day]) return 'protected';
    if (engine.isRestDay(item, day)) return 'rest';
    if (plan.schedule?.type === 'timesPerWeek' || plan.schedule?.type === 'rolling') return 'flexible';
    return day === today ? 'today' : 'miss';
  }

  function build(anchor) {
    const {U, Engine, Store} = root;
    const today = U.today();
    const start = U.weekStartOf(anchor && anchor < today ? anchor : today);
    const days = Array.from({length:7}, (_, index) => U.shiftYmd(start, index));
    const freezes = Store.s.freezes || {};
    const elapsedDays = days.filter(day => day <= today).reverse();
    const activeOn = (item, day) => Engine.isAlive(item, day) && !Engine.itemAtDate(item, day).archived;
    const items = Store.s.items.filter(item => !item.deleted && elapsedDays.some(day => activeOn(item, day)));
    const rows = items.sort((a, b) => (a.sort || 0) - (b.sort || 0)).map(item => {
      const goalDay = elapsedDays.find(day => {
        if (!activeOn(item, day)) return false;
        const type = Engine.itemAtDate(item, day).schedule?.type;
        return type === 'timesPerWeek' || type === 'rolling';
      });
      const goalType = goalDay && Engine.itemAtDate(item, goalDay).schedule?.type;
      let goal = null;
      if (goalType === 'rolling') goal = Engine.rollingProgress?.(item, goalDay) || null;
      else if (goalType === 'timesPerWeek') goal = Engine.weekProgress(item, goalDay);
      return {
        id: item.id,
        name: item.name,
        goal,
        goalType,
        historicalGoal: Boolean(goalDay && goalDay !== today),
        states: days.map(day => stateFor(item, day, today, freezes)),
      };
    });
    return {today, days, rows};
  }

  function render(week = build()) {
    const {U} = root;
    const shortDate = day => {
      const date = U.parseYmd(day);
      return (date.getMonth() + 1) + '/' + date.getDate();
    };
    const dates = week.days.map(day => {
      const content = '<span>' + (day === week.today ? '今天' : U.WEEK[U.weekdayOf(day)]) +
        '</span><b>' + shortDate(day) + '</b>';
      if (day > week.today) return '<span class="rg-week-day future">' + content + '</span>';
      return '<button type="button" class="rg-week-day' + (day === week.today ? ' current' : '') +
        '" data-product="history" data-date="' + day + '" aria-label="' +
        U.esc('查看' + U.prettyDate(day) + '的记录') + '">' + content + '</button>';
    }).join('');

    const rows = week.rows.map(row => {
      let goal = '';
      if (row.goal?.target) {
        let label = row.historicalGoal ? '周频 ' : '本周 ';
        if (row.goalType === 'rolling') {
          label = (row.historicalGoal ? '截至 ' + shortDate(row.goal.to) + ' · ' : '') +
            '近 ' + row.goal.days + ' 天 ';
        }
        goal = '<span class="rg-week-goal">' + U.esc(label) + row.goal.done + '/' + row.goal.target + ' 次</span>';
      }
      const states = row.states.map((state, index) => {
        const day = week.days[index];
        const label = U.esc(row.name + '，' + U.prettyDate(day) + '，' + labels[state]);
        if (state === 'future' || state === 'unscheduled') {
          return '<span class="rg-week-state ' + state + '"><span aria-hidden="true">' + labels[state] +
            '</span><span class="rg-week-sr">' + label + '</span></span>';
        }
        return '<button type="button" class="rg-week-state ' + state + '" data-date="' + day +
          '" data-habit="' + U.esc(row.id) + '" aria-label="' + label + '">' + labels[state] + '</button>';
      }).join('');
      return '<section class="rg-week-habit"><div class="rg-week-habit-head"><h4>' + U.esc(row.name) +
        '</h4>' + goal + '</div><div class="rg-week-columns">' + states + '</div></section>';
    }).join('');

    const current = week.days.includes(week.today);
    const locked = current ? ' disabled' : '';
    return '<div class="rg-week-view" data-start="' + week.days[0] + '">' +
      '<nav class="rg-record-nav" aria-label="选择周">' +
      '<button type="button" data-week-shift="-1">上一周</button>' +
      '<button type="button" data-week-shift="0"' + locked + '>本周</button>' +
      '<button type="button" data-week-shift="1"' + locked + '>下一周</button></nav>' +
      '<div class="rg-week-columns rg-week-dates">' + dates + '</div>' +
      (rows || '<p class="rg-week-empty">这一周还没有习惯记录。</p>') + '</div>';
  }

  function open(anchor) {
    const {U, UI} = root;
    const week = build(anchor);
    const [start, end] = [week.days[0], week.days[6]];
    const label = day => (day.slice(0,4) === week.today.slice(0,4) ? '' : day.slice(0,4) + '/') +
      (U.parseYmd(day).getMonth() + 1) + '/' + U.parseYmd(day).getDate();
    UI.sheet((week.days.includes(week.today) ? '本周' : '周记录') + ' · ' + label(start) + ' – ' + label(end), render(week));
  }

  function install() {
    root.document.addEventListener('click', event => {
      const button = event.target.closest('[data-week-records], [data-week-shift], button.rg-week-state');
      if (!button) return;
      if (button.hasAttribute('data-week-records')) return open(button.dataset.weekDate);
      if (button.hasAttribute('data-week-shift')) {
        const step = Number(button.dataset.weekShift);
        const first = button.closest('.rg-week-view').dataset.start;
        return open(step ? root.U.shiftYmd(first, step * 7) : root.U.today());
      }
      root.UI.openDayPanel(button.dataset.date, button.dataset.habit);
    });
  }

  return {build, render, install};
});
