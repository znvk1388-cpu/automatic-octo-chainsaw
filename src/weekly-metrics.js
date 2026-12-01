/* Calendar-week and rolling goal metrics. Load after history-engine.js and app.bundle.js.
 * Daily completion counts elapsed dates. A weekly goal is a plan for the whole
 * calendar week (settings.weekStart), capped by the eligible dates in its plan.
 * An unfinished current week does not break the previous weekly streak.
 */
(function (root) {
  'use strict';

  function install() {
    var E = root.Engine, U = root.U, S = root.Store;
    if (!E || !U || !S || E.__weeklyMetricsV63) return;
    E.__weeklyMetricsV63 = true;
    var original = {};
    ['weekProgress', 'streakOf', 'bestStreak', 'itemRate', 'dueDaysOf', 'rateLabel', 'yearly'].forEach(function (name) {
      original[name] = E[name];
    });

    function resolve(item, date) {
      return root.HistoryModel && root.HistoryModel.resolve ? root.HistoryModel.resolve(item, date) : item;
    }
    function weekly(item, date) {
      var at = resolve(item, date || U.today());
      return !!at && (at.schedule || {}).type === 'timesPerWeek';
    }
    function rolling(item, date) {
      return !!(root.RollingSchedule && root.RollingSchedule.ruleAt(item, date || U.today(), root));
    }
    E.isRolling = rolling;
    E.rollingProgress = function (item, date) {
      date = date || U.today();
      if (!rolling(item, date)) return null;
      return E.memo('rolling:progress:' + item.id + ':' + date + ':' + U.today(), function () {
        return root.RollingSchedule.progress(item, date, root);
      });
    };
    E.rollingLabel = function (item, date) {
      var goal = E.rollingProgress(item, date);
      if (!goal) return '';
      var state = goal.ok ? '已达标' : goal.neutral ? '本窗口暂不计入' : '还差 ' + goal.left + ' 次';
      return '近 ' + goal.days + ' 天 ' + goal.done + '/' + goal.target + ' 次 · ' + state;
    };
    function countsRollingWindow(progress, day) {
      return !!progress && progress.ready && !progress.neutral && (day < U.today() || progress.ok);
    }
    function rollingStreak(item, through, best) {
      var born = E.bornOn(item) || through;
      var run = 0, longest = 0, previousRule = '';
      for (var day = through, guard = 0; day >= born && guard < 3650; day = U.shiftYmd(day, -1), guard++) {
        var progress = E.rollingProgress(item, day);
        var signature = progress ? progress.days + ':' + progress.target : '';
        if (!progress || (previousRule && signature !== previousRule)) {
          if (!best) break;
          run = 0;
        }
        previousRule = signature;
        if (!countsRollingWindow(progress, day)) {
          // Today's unfinished window and protected days don't end a streak.
          if (!best && progress && !progress.ready && !progress.neutral) break;
          continue;
        }
        if (!progress.ok) {
          if (!best) break;
          run = 0;
          continue;
        }
        run++;
        longest = Math.max(longest, run);
      }
      return best ? longest : run;
    }
    function rollingLookback(item, days) {
      var today = U.today();
      var span = Math.max(1, Math.min(3650, Number(days) || 30));
      var rate = itemRange(item, U.shiftYmd(today, 1 - span), today);
      return {done: rate.rollingDone || 0, total: rate.rollingTotal || 0, pct: percent(rate.rollingDone, rate.rollingTotal), windows: true};
    }
    function items() { return ((S.s || {}).items || []).filter(function (item) { return item && !item.deleted; }); }
    function find(id) { return items().find(function (item) { return item.id === id; }); }
    function min(a, b) { return a < b ? a : b; }
    function max(a, b) { return a > b ? a : b; }
    function dates(from, to, visit) {
      for (var day = from, guard = 0; day <= to && guard < 5000; guard++, day = U.shiftYmd(day, 1)) visit(day);
    }
    function percent(done, total) { return total ? Math.round(100 * done / total) : 0; }
    function eligible(item, date) {
      if (!E.isDue(item, date) || E.isSkipped(date, item.id)) return false;
      if ((S.s.freezes || {})[date]) return false;
      return !(E.isRestDay && E.isRestDay(item, date));
    }

    /* Counts a single weekly quota. planEnd includes remaining days in an open
     * week, so a Monday goal of 3 remains 3 rather than becoming a daily goal.
     * The actual done count is always limited to the requested elapsed dates.
     */
    function weeklyPeriod(item, weekStart, from, through, planEnd) {
      var count = 0, available = 0, elapsed = 0, quota = 0;
      dates(max(weekStart, from), planEnd, function (day) {
        var at = resolve(item, day);
        if (!weekly(item, day) || !eligible(item, day)) return;
        available++;
        quota = Math.max(quota, Math.max(1, Math.min(7, Number((at.schedule || {}).n) || 1)));
        if (day <= through) {
          elapsed++;
          if (E.isDone(item, day)) count++;
        }
      });
      var target = Math.min(quota, available);
      return {from: weekStart, to: U.shiftYmd(weekStart, 6), done: count, target: target,
        alive: elapsed, eligible: available, ok: target > 0 && count >= target,
        left: Math.max(0, target - count), pct: percent(Math.min(count, target), target), unit: '次'};
    }

    function itemRange(item, from, through) {
      through = min(through, U.today());
      var done = 0, total = 0, actual = 0, periods = 0, elapsedDays = 0, buckets = {};
      var rollingDone = 0, rollingTotal = 0, hasRolling = false;
      if (!item || through < from) return {done: 0, total: 0, actualDone: 0, pct: 0, periods: 0, days: 0};
      dates(from, through, function (day) {
        if (rolling(item, day)) {
          hasRolling = true;
          if (E.isDue(item, day) && !E.isSkipped(day, item.id) && E.isDone(item, day)) actual++;
          var progress = E.rollingProgress(item, day);
          if (countsRollingWindow(progress, day)) {
            rollingTotal++;
            if (progress.ok) rollingDone++;
          }
          return;
        }
        if (weekly(item, day)) { buckets[U.weekStartOf(day)] = true; return; }
        if (!eligible(item, day)) return;
        total++; elapsedDays++;
        if (E.isDone(item, day)) { done++; actual++; }
      });
      Object.keys(buckets).sort().forEach(function (start) {
        var end = U.shiftYmd(start, 6);
        var planEnd = end > through && U.weekStartOf(through) === start ? end : min(end, through);
        var part = weeklyPeriod(item, start, from, min(end, through), planEnd);
        if (part.target) periods++;
        done += Math.min(part.done, part.target); total += part.target;
        actual += part.done; elapsedDays += part.alive;
      });
      var result = {done: done, total: total, actualDone: actual, pct: percent(done, total), periods: periods, days: elapsedDays};
      if (hasRolling) Object.assign(result, {rollingDone: rollingDone, rollingTotal: rollingTotal});
      return result;
    }

    function periodRate(from, through, selected) {
      var summary = {from: from, to: min(through, U.today()), done: 0, total: 0, actualDone: 0, pct: 0};
      (selected || items()).forEach(function (item) {
        var rate = itemRange(item, from, through);
        summary.done += rate.done; summary.total += rate.total; summary.actualDone += rate.actualDone;
      });
      summary.pct = percent(summary.done, summary.total);
      return summary;
    }
    E.periodRate = periodRate;
    E.itemPeriodRate = itemRange;
    // Insight windows compare complete calendar-week plans for weekly habits;
    // cutting a flexible week into arbitrary weekdays would invent failures.
    E.insightPeriodRate = function (from, through, selected) {
      var summary = {done: 0, total: 0, actualDone: 0, pct: 0};
      var span = Math.max(1, U.daysBetween(from, through) + 1);
      (selected || items()).forEach(function (item) {
        var start = weekly(item, through) ? U.shiftYmd(U.weekStartOf(through), -7 * (Math.ceil(span / 7) - 1)) : from;
        var rate = itemRange(item, start, through);
        summary.done += rate.done; summary.total += rate.total; summary.actualDone += rate.actualDone;
      });
      summary.pct = percent(summary.done, summary.total);
      return summary;
    };

    E.weekProgress = function (item, date) {
      date = min(date || U.today(), U.today());
      if (!weekly(item, date)) return null;
      var from = U.weekStartOf(date);
      return weeklyPeriod(item, from, from, date, U.shiftYmd(from, 6));
    };

    function periodStarts(item, through) {
      var born = E.bornOn(item) || through;
      var first = U.weekStartOf(born), last = U.weekStartOf(through), result = [];
      for (var start = last, guard = 0; start >= first && guard < 520; guard++, start = U.shiftYmd(start, -7)) result.push(start);
      return result;
    }
    function weeklyStreak(item, through, best) {
      var run = 0, highest = 0;
      var starts = periodStarts(item, through);
      if (best) starts.reverse();
      for (var index = 0; index < starts.length; index++) {
        var start = starts[index], end = U.shiftYmd(start, 6);
        var period = weeklyPeriod(item, start, start, min(end, through), end);
        if (!period.target) continue;
        if (period.ok) { run++; highest = Math.max(highest, run); }
        else if (end > through) { /* This calendar week has not ended yet. */ }
        else if (best) run = 0;
        else break;
      }
      return best ? highest : run;
    }
    E.streakOf = function (id, date) {
      var item = find(id), through = min(date || U.today(), U.today());
      if (item && rolling(item, through)) return E.memo('rolling:streak:' + id + ':' + through + ':' + U.today(), function () { return rollingStreak(item, through, false); });
      if (!item || !weekly(item, through)) return original.streakOf.apply(E, arguments);
      return E.memo('weekly63:streak:' + id + ':' + through + ':' + U.weekStart(), function () { return weeklyStreak(item, through, false); });
    };
    E.bestStreak = function (id) {
      var item = find(id), today = U.today();
      if (item && rolling(item, today)) return E.memo('rolling:best:' + id + ':' + today, function () { return rollingStreak(item, today, true); });
      if (!item || !weekly(item, today)) return original.bestStreak.apply(E, arguments);
      return E.memo('weekly63:best:' + id + ':' + today + ':' + U.weekStart(), function () { return weeklyStreak(item, today, true); });
    };

    function weeklyLookback(item, days) {
      var weeks = Math.max(1, Math.ceil((Number(days) || 7) / 7));
      var start = U.shiftYmd(U.weekStartOf(U.today()), -(weeks - 1) * 7);
      var rate = itemRange(item, start, U.today());
      rate.weeks = weeks; rate.from = start; rate.to = U.today();
      return rate;
    }
    E.itemRate = function (id, days) {
      var item = find(id);
      if (item && rolling(item)) return rollingLookback(item, days).pct;
      return item && weekly(item) ? weeklyLookback(item, days).pct : original.itemRate.apply(E, arguments);
    };
    E.dueDaysOf = function (id, days) {
      var item = find(id);
      if (item && rolling(item)) return rollingLookback(item, days).total;
      return item && weekly(item) ? weeklyLookback(item, days).total : original.dueDaysOf.apply(E, arguments);
    };
    E.rateLabel = function (id, days) {
      var item = find(id);
      if (item && rolling(item)) {
        var rollingRate = rollingLookback(item, days);
        return Object.assign(rollingRate, {enough: rollingRate.total > 0, days: rollingRate.total,
          text: rollingRate.total ? '近 ' + days + ' 天窗口达成率 ' + rollingRate.pct + '%' : '窗口数据积累中'});
      }
      if (!item || !weekly(item)) return original.rateLabel.apply(E, arguments);
      var rate = weeklyLookback(item, days);
      return {enough: rate.total > 0, days: rate.total, periods: rate.periods, pct: rate.pct, unit: '次',
        text: (rate.weeks === 1 ? '本周' : '近 ' + rate.weeks + ' 周') + '目标达成率 ' + rate.pct + '%'};
    };
    E.rateTooltip = function (item, days) {
      if (rolling(item)) return E.rateLabel(item.id, days).text + '。每个已满周期的滚动窗口各计一次';
      if (weekly(item)) {
        var metric = weeklyLookback(item, days);
        return E.rateLabel(item.id, days).text + '；已完成 ' + metric.done + '/' + metric.total + ' 次，按设置的周起始日统计';
      }
      return '近 ' + days + ' 天里，该做且没请假的日子里完成了 ' + original.itemRate.call(E, item.id, days) + '%';
    };
    E.isDailyMiss = function (item, date) {
      return date < U.today() && !weekly(item, date) && !rolling(item, date) && eligible(item, date) && !E.isDone(item, date) && !(E.isPartial && E.isPartial(item, date));
    };
    E.needsDailyNudge = function (item, date) {
      return !weekly(item, date) && !rolling(item, date) && eligible(item, date) && !E.isDone(item, date);
    };
    E.needsHabitReminder = function (item, date) {
      if (!eligible(item, date) || E.isDone(item, date)) return false;
      if (rolling(item, date)) {
        var progress = E.rollingProgress(item, date);
        return !!progress && !progress.ok && !progress.neutral;
      }
      return !weekly(item, date) || !E.weekProgress(item, date).ok;
    };
    E.weeklyTrend = function (count) {
      var today = U.today(), current = U.weekStartOf(today), result = [];
      for (var index = Math.max(1, Number(count) || 1) - 1; index >= 0; index--) {
        var start = U.shiftYmd(current, -7 * index), end = min(U.shiftYmd(start, 6), today);
        var rate = periodRate(start, end);
        result.push({label: (U.parseYmd(start).getMonth() + 1) + '/' + U.parseYmd(start).getDate(),
          pct: rate.pct, done: rate.done, total: rate.total, from: start, to: end});
      }
      return result;
    };

    E.yearly = function (year) {
      var value = original.yearly.apply(E, arguments), from = (year || new Date().getFullYear()) + '-01-01';
      var to = min(from.slice(0, 4) + '-12-31', U.today()), rate = periodRate(from, to);
      value = Object.assign({}, value, {rate: rate.pct, totalDone: rate.done, totalDue: rate.total});
      value.top = items().map(function (item) {
        var result = itemRange(item, from, to);
        return {name: item.name, color: item.color, rate: result.pct, total: result.total};
      }).filter(function (item) { return item.total; }).sort(function (a, b) { return b.rate - a.rate; }).slice(0, 5);
      return value;
    };

    var X = root.Extra;
    if (X) {
      var oldRateOf = X.rateOf, oldMonth = X.monthReport, oldDots = X.weekDots, oldDetail = X.habitDetail;
      X.rateOf = function (item, days) {
        if (rolling(item)) return rollingLookback(item, days);
        return weekly(item) ? weeklyLookback(item, days) : oldRateOf.apply(X, arguments);
      };
      X.weekDots = function (id) {
        var result = oldDots.apply(X, arguments), item = find(id);
        if (!item) return result;
        return result.map(function (day) {
          if (day.state !== 'miss' || !(weekly(item, day.date) || rolling(item, day.date))) return day;
          // A flexible weekly plan has no obligation on a particular weekday.
          return Object.assign({}, day, {state: 'rest'});
        });
      };
      X.habitDetail = function (id) {
        var detail = oldDetail.apply(X, arguments), item = find(id);
        if (!detail || !item) return detail;
        if (rolling(item)) {
          var history = itemRange(item, E.bornOn(item) || U.today(), U.today());
          var allWindows = {done: history.rollingDone || 0, total: history.rollingTotal || 0,
            pct: percent(history.rollingDone, history.rollingTotal), windows: true};
          return Object.assign({}, detail, {rate30: rollingLookback(item, 30), rateAll: allWindows, dueCount: allWindows.total,
            rolling: E.rollingProgress(item, U.today())});
        }
        if (!weekly(item)) return detail;
        var all = itemRange(item, E.bornOn(item) || U.today(), U.today());
        return Object.assign({}, detail, {rate30: weeklyLookback(item, 30), rateAll: all, dueCount: all.total});
      };
      function review(kind, end, label, previousLabel) {
        end = min(end || U.today(), U.today());
        var from = kind === 'week' ? U.weekStartOf(end) : U.shiftYmd(end, -29);
        var span = U.daysBetween(from, end) + 1;
        var previousFrom = kind === 'week' ? U.shiftYmd(from, -7) : U.shiftYmd(from, -30);
        var previousTo = U.shiftYmd(previousFrom, span - 1);
        var rate = periodRate(from, end), previous = periodRate(previousFrom, previousTo);
        label = label || (kind === 'week' ? '本周' : '近 30 天');
        previousLabel = previousLabel || (kind === 'week' ? '上周同期' : '前 30 天');
        var list = items().map(function (item) {
          var metric = itemRange(item, from, end);
          return {name: item.name, pct: metric.pct, done: metric.done, total: metric.total, score: X.scoreOf ? X.scoreOf(item.id) : 0};
        }).filter(function (item) { return item.total; }).sort(function (a, b) { return b.pct - a.pct; });
        var bullets = [label + '完成目标 ' + rate.done + ' / ' + rate.total + ' 次，达成率 ' + rate.pct + '%'];
        if (previous.total) bullets.push('比' + previousLabel + (rate.pct >= previous.pct ? '提升 ' : '下降 ') + Math.abs(rate.pct - previous.pct) + ' 个百分点');
        if (list.length) bullets.push('最稳的是「' + list[0].name + '」' + list[0].pct + '%');
        bullets.push('全站连续 ' + E.globalStreak() + ' 天');
        var mini = {mini: 0, full: 0, miniDays: 0, days: span};
        dates(from, end, function (day) {
          var hasMini = false;
          items().forEach(function (item) {
            if (!eligible(item, day) || !E.isDone(item, day)) return;
            if (E.isMiniDone(item, day)) { mini.mini++; hasMini = true; } else mini.full++;
          });
          if (hasMini) mini.miniDays++;
        });
        if (mini.mini) bullets.push('其中 ' + mini.mini + ' 次是轻量完成');
        return {kind: kind, label: label, from: from, to: end, pct: rate.pct, prevPct: previous.pct,
          done: rate.done, total: rate.total, actualDone: rate.actualDone, items: list, bullets: bullets, mini: mini, text: bullets.join('\n')};
      }
      X.review = function (kind) { return review(kind); };
      X.lastWeekReport = function () { return review('week', U.shiftYmd(U.weekStartOf(U.today()), -1), '上周', '上上周'); };
      X.weekCard = function () {
        var report = review('week'), list = report.items;
        return {range: U.prettyDate(report.from) + ' – ' + U.prettyDate(report.to), pct: report.pct,
          prevPct: report.prevPct, done: report.done, total: report.total, best: list[0] || null,
          worst: list.length ? list[list.length - 1] : null, top3: list.slice(0, 3),
          streak: X.streakDelta ? X.streakDelta() : {now: E.globalStreak(), delta: 0},
          checkins: report.actualDone, bullets: report.bullets};
      };
      if (oldMonth) X.monthReport = function (ym) {
        var value = oldMonth.apply(X, arguments), from = (ym || U.today().slice(0, 7)) + '-01';
        var date = U.parseYmd(from), end = U.ymd(new Date(date.getFullYear(), date.getMonth() + 1, 0));
        var rate = periodRate(from, min(end, U.today()));
        var list = items().map(function (item) {
          var metric = itemRange(item, from, min(end, U.today()));
          return {name: item.name, color: item.color, done: metric.done, total: metric.total, pct: metric.pct};
        }).filter(function (item) { return item.total; }).sort(function (a, b) { return b.pct - a.pct || b.done - a.done; });
        var previousDate = new Date(date.getFullYear(), date.getMonth() - 1, 1), previousFrom = U.ymd(previousDate);
        var elapsed = Math.max(0, U.daysBetween(from, min(end, U.today())));
        var previousEnd = min(U.shiftYmd(previousFrom, elapsed), U.ymd(new Date(date.getFullYear(), date.getMonth(), 0)));
        var previous = periodRate(previousFrom, previousEnd);
        return Object.assign({}, value, {pct: rate.pct, done: rate.done, total: rate.total,
          prevPct: previous.pct, hasPrev: previous.total > 0, best: list[0] || null,
          worst: list.length > 1 ? list[list.length - 1] : null, list: list, items: list.slice(0, 3)});
      };
    }

    var P = root.Product;
    if (P && P.todayHeader) {
      var oldTodayHeader = P.todayHeader;
      P.todayHeader = function () {
        return oldTodayHeader.apply(P, arguments)
          .replace('aria-label="今日完成率"', 'aria-label="今日打卡率，滚动或周目标进度请看习惯与回顾"')
          .replace('<div class="p-progress-line">', '<div class="p-progress-line" title="今日打卡率只统计今天的记录。滚动或周目标进度请看习惯与回顾">');
      };
    }
    function breakdown(from, today) {
      var rows = items().map(function (item) {
        var metric = itemRange(item, from, today), skipped = 0;
        dates(from, today, function (day) {
          if (E.isDue(item, day) && E.isSkipped(day, item.id)) skipped++;
        });
        var rollingGoal = E.rollingProgress(item, today);
        if (rollingGoal) {
          var windowState = rollingGoal.ok ? '已达标' : rollingGoal.neutral ? '本窗口暂不计入' : '还差 ' + rollingGoal.left + ' 次';
          return '<div class="line-cell" style="flex-wrap:wrap;gap:8px">' +
            '<div style="flex:1;min-width:140px;overflow-wrap:anywhere"><strong>' + U.esc(item.name) + '</strong>' +
            '<p class="muted">最近 ' + rollingGoal.days + ' 天 ' + rollingGoal.done + ' / ' + rollingGoal.target +
            ' 次 · ' + windowState + '</p><p class="muted">本周打卡 ' + metric.actualDone + ' 次</p></div>' +
            '<button class="btn sm ghost" data-act="habitdetail" data-id="' + U.esc(item.id) +
            '" aria-label="查看' + U.esc(item.name) + '详情">查看详情</button></div>';
        }
        if (!metric.total && !metric.actualDone && !skipped) return '';
        var label = weekly(item, today) ? '周目标：' : '截至今日计划：';
        var state = !metric.total ? '本周暂无计入的计划' : metric.done >= metric.total ? (weekly(item, today) ? '本周目标已达成' : '已过去的计划均已完成') : '本周还在继续';
        return '<div class="line-cell" style="flex-wrap:wrap;gap:8px">' +
          '<div style="flex:1;min-width:140px;overflow-wrap:anywhere"><strong>' + U.esc(item.name) + '</strong>' +
          '<p class="muted">' + label + metric.done + ' / ' + metric.total + ' 次 · 实际完成 ' + metric.actualDone + ' 次</p>' +
          '<progress style="width:100%" max="100" value="' + metric.pct + '" aria-label="' + U.esc(item.name) + '本周目标进度 ' + metric.pct + '%"></progress>' +
          '<p class="muted">' + state + (skipped ? ' · 请假 ' + skipped + ' 天（不计未完成）' : '') + '</p></div>' +
          '<button class="btn sm ghost" data-act="habitdetail" data-id="' + U.esc(item.id) + '" aria-label="查看' + U.esc(item.name) + '详情">查看详情</button></div>';
      }).filter(Boolean);
      if (!rows.length) return '';
      return '<details class="p-chart-card v63-week-breakdown" data-fold="weekbreakdown"' + (P.foldOpen('weekbreakdown', true) ? ' open' : '') + '><summary>本周逐项进度</summary><p class="muted">日计划只计算到今天，周目标覆盖本周，滚动目标包含今天及之前的日期。请假与休息不算失败。</p>' + rows.join('') + '</details>';
    }
    if (P) P.insights = function () {
      var today = U.today(), from = U.weekStartOf(today), span = U.daysBetween(from, today) + 1;
      var current = periodRate(from, today), previousFrom = U.shiftYmd(from, -7);
      var previous = periodRate(previousFrom, U.shiftYmd(previousFrom, span - 1));
      var delta = current.pct - previous.pct, active = 0, rows = [];
      dates(from, today, function (day) {
        if (items().some(function (item) { return eligible(item, day) && E.isDone(item, day); })) active++;
      });
      dates(U.shiftYmd(today, -6), today, function (day) {
        var total = 0, done = 0;
        E.itemsForDate(day).forEach(function (item) {
          if (!eligible(item, day)) return;
          var checked = E.isDone(item, day);
          if (rolling(item, day) && !checked) return;
          total++;
          if (checked) done++;
        });
        rows.push({date: day, pct: percent(done, total), done: done, total: total});
      });
      var comparison = previous.total ? '比上周同期' + (delta > 0 ? '提高 ' + delta : delta < 0 ? '下降 ' + Math.abs(delta) : '持平，变化 0') + ' 个百分点' : '积累记录后，可以查看与上周同期的变化';
      var esc = U.esc, icon = function (name) { return '<svg class="p-icon" aria-hidden="true"><use href="assets/icons.svg#' + name + '"></use></svg>'; };
      return '<div class="p-page-heading"><div><h1>进度回顾</h1>' +
        '<p class="p-intro">日计划按已过去的应做日统计，周目标按日历周统计。滚动目标单列在逐项进度，实际打卡仍计入本周。</p></div>' +
        '<div class="p-heading-actions"><button class="btn ghost" data-act="printsheet">' + icon('clipboard') + '打印这个月</button>' +
        '<button class="btn ghost" data-act="fixdates">' + icon('calendar-dots') + '查看日历</button></div></div>' +
        '<div class="p-review-summary"><div><span>本周目标达成率</span><b>' + (current.total ? current.pct + '<small>%</small>' : '—') + '</b><p>' +
        (current.total ? comparison : '暂无日计划或周目标') + '</p></div>' +
        '<div><span>本周实际打卡</span><b>' + current.actualDone + '</b><p>' +
        (current.total ? '本周目标进度 ' + current.done + ' / ' + current.total + ' 次' : items().some(function (item) { return rolling(item, today); }) ? '滚动进度见逐项回顾' : '暂无目标进度') + '</p></div>' +
        '<div><span>本周有行动的日子</span><b>' + active + '<small> / ' + span + ' 天</small></b><p>至少完成一项计为一天</p></div></div>' +
        '<section class="p-chart-card"><div class="p-card-title"><h3>最近 7 天</h3><span>每日打卡率 · 点击查看当天记录</span></div><div class="p-bars">' +
        rows.map(function (row) {
          var neutral = !row.total && !row.done;
          var label = neutral ? '无计划，点击查看当天记录' : '当天打卡 ' + row.done + '/' + row.total + '，打卡率 ' + row.pct + '%';
          return '<button class="p-bar-column' + (neutral ? ' v63-no-plan' : '') + '" data-product="history" data-date="' + row.date + '" aria-label="' + esc(U.prettyDate(row.date)) + '，' + label + '">' +
            '<span>' + (neutral ? '—' : row.pct + '%') + '</span><div class="p-bar-track"><i style="height:' + row.pct + '%"></i></div><small>' + U.parseYmd(row.date).getDate() + '日</small></button>';
        }).join('') + '</div></section>' + breakdown(from, today);
    };
    E.bustCache();
    if (S.isHydrated && S.isHydrated() && root.UI && root.UI.render) {
      Promise.resolve().then(function () {
        var active = root.document && root.document.activeElement;
        if (!active || !active.matches || !active.matches('input,textarea,[contenteditable="true"]')) root.UI.render();
      });
    }
  }

  if (root.Engine) install();
  else root.addEventListener('rgz:core', install, {once: true});
})(window);
