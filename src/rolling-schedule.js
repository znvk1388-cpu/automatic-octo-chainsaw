/* Rolling habit goals use calendar dates and the habit rules in effect on each date. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(root);
  else root.RollingSchedule = factory(root);
})(typeof window === 'object' ? window : globalThis, function (defaultRoot) {
  'use strict';

  function valid(schedule) {
    return !!schedule && schedule.type === 'rolling' &&
      Number.isInteger(schedule.days) && schedule.days >= 2 && schedule.days <= 30 &&
      Number.isInteger(schedule.n) && schedule.n >= 1 && schedule.n <= schedule.days;
  }

  function ruleAt(item, date, root = defaultRoot) {
    if (!item || item.deleted) return null;
    const at = root.Engine.itemAtDate(item, date || root.U.today());
    return at && valid(at.schedule) ? at.schedule : null;
  }

  function progress(item, date, root = defaultRoot) {
    const {U, Engine, Store} = root;
    const today = U.today();
    const to = date || today;
    if (!item || to > today) return null;
    const born = Engine.bornOn(item);
    if (born && to < born) return null;
    const rule = ruleAt(item, to, root);
    if (!rule) return null;

    const {days, n: target} = rule;
    const from = U.shiftYmd(to, 1 - days);
    const freezes = Store.s.freezes || {};
    let done = 0;
    let eligible = 0;
    let active = 0;
    let eligibleAtEnd = false;
    for (let day = to; day >= from; day = U.shiftYmd(day, -1)) {
      const previous = day === to ? rule : ruleAt(item, day, root);
      if (!previous || previous.days !== days || previous.n !== target || !Engine.isDue(item, day)) break;
      active++;
      if (Engine.isSkipped(day, item.id)) continue;
      const completed = Engine.isDone(item, day);
      if (!completed && (freezes[day] || Engine.isRestDay(item, day))) continue;
      if (completed) done++;
      eligible++;
      if (day === to) eligibleAtEnd = true;
    }
    const left = Math.max(0, target - done);
    const ready = active === days;
    return {
      from, to, days, done, target, left, ok: left === 0, ready, eligible,
      neutral: !eligibleAtEnd || (ready && eligible < target)
    };
  }

  return { valid, ruleAt, progress };
});
