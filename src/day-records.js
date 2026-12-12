/* Single-day records use the same dated plans, rewards and sync path as Today. */
(function (factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory;
  else window.DayRecords = factory(window);
})(function (root) {
  'use strict';
  const {U, Engine, Store, Extra} = root;
  const esc = U.esc;
  const icon = name => '<svg class="p-icon" aria-hidden="true"><use href="assets/icons.svg#' + name + '"></use></svg>';
  const measured = plan => !plan.steps?.length && (plan.type === 'number' || plan.type === 'duration');
  const unit = plan => plan.unit || (plan.type === 'duration' ? '分钟' : '次');

  function validDay(day) {
    return /^\d{4}-\d{2}-\d{2}$/.test(day) && day <= U.today() && U.ymd(U.parseYmd(day)) === day;
  }

  function itemsOn(day) {
    return Engine.itemsForDate(day).filter(item => Engine.isAlive(item, day));
  }

  function saveAmount(day, id, text) {
    if (!validDay(day) || !Engine.canBackfill(day)) throw new Error('该日期已无法修改');
    const item = itemsOn(day).find(entry => entry.id === id);
    if (!item || !measured(Engine.itemAtDate(item, day)) || Engine.isSkipped(day, id)) {
      throw new Error('习惯状态已变动，请重新打开记录');
    }
    const value = String(text).trim();
    if (!/^(?:\d+(?:\.\d{1,2})?|\.\d{1,2})$/.test(value) || !Number.isFinite(Number(value))) {
      throw new Error('请填写非负数，最多两位小数');
    }
    // Re-saving a legacy or mini log must not recalculate its recorded outcome.
    if (Number(value) === (Number(Engine.getLog(day, id)?.v) || 0)) return false;
    Engine.setValue(item, day, Number(value));
    Store.commit();
    return true;
  }

  function rowHTML(item, day, editable) {
    const plan = Engine.itemAtDate(item, day);
    const log = Engine.getLog(day, item.id);
    const skipped = Engine.isSkipped(day, item.id);
    const done = Engine.isDone(item, day);
    const numeric = measured(plan);
    const amount = Number(log?.v) || 0;
    const note = Engine.noteOf(item.id, day);
    const id = esc(item.id);
    const name = esc(item.name);
    const attributes = ' data-id="' + id + '" data-d="' + day + '"';
    const meta = [];
    if (skipped) meta.push('已请假');
    else if (plan.type === 'avoid' && Engine.slipped(item, day)) meta.push('已破戒');
    else if (log?.mini) meta.push('轻量完成');
    else if (done) meta.push('已完成');
    else if (!Engine.isDue(item, day)) meta.push('当天未安排');
    else if (Engine.isRestDay(item, day)) meta.push('休息日');
    else if (!numeric) meta.push(Engine.progress(item, day) > 0 ? '部分完成' : '未打卡');
    if (numeric) meta.push(amount + ' / ' + esc(plan.target || 1) + ' ' + esc(unit(plan)));
    if (plan.steps?.length) meta.push(plan.steps.filter((_, i) => log?.steps?.[i]).length + ' / ' + plan.steps.length + ' 步');

    function action(act, label, kind = '') {
      return '<button type="button" class="rg-day-action ' + kind + '" data-act="' + act + '"' +
        attributes + ' aria-label="' + label + '，' + name + '">' + label + '</button>';
    }
    let controls = '';
    if (editable && skipped) controls = action('dayskip', '取消请假');
    else if (editable) {
      const label = amount || done ? '修改' : '记录';
      controls = numeric ?
        '<button type="button" class="rg-day-action" data-edit-value aria-label="' + label + name + '的总量">' + label + '</button>' :
        action('daytick', done ? '撤销' : '打卡', done ? 'quiet' : '');
      controls += '<button type="button" class="rg-day-more" aria-label="' + name +
        '的更多操作" data-day-more aria-expanded="false">' + icon('dots-three') + '</button>';
    }
    const more = editable && !skipped ? '<div class="rg-day-options" hidden>' +
      ((done || note || amount > 0) ? action('daynote', note ? '改备注' : '记一句') : '') +
      (numeric && log?.mini ? action('daytick', '撤销轻量') : '') + action('dayskip', '请假') + '</div>' : '';
    return '<article class="rg-day-row' + (done && !skipped ? ' is-done' : '') + '" data-habit="' + id + '" tabindex="-1">' +
      '<div class="rg-day-line">' + root.Product.habitIcon(plan) +
      '<div class="rg-day-copy"><h4>' + name + '</h4><p>' + meta.join(' · ') + '</p></div>' + controls + '</div>' +
      (note ? '<p class="rg-day-note">' + esc(note) + '</p>' : '') + more + '</article>';
  }

  function render(day) {
    const editable = Engine.canBackfill(day);
    const today = day === U.today();
    const items = itemsOn(day).sort((a, b) => (a.sort || 0) - (b.sort || 0));
    const rate = Engine.todayRate(day);
    const protectedDay = !!Store.s.freezes?.[day];
    const left = Extra.freezeInfo().left;
    const nav = '<nav class="rg-record-nav" aria-label="选择记录日期">' +
      '<button type="button" data-step-day="-1">' + icon('arrow-right') + '前一天</button>' +
      '<button type="button" data-step-day="0"' + (today ? ' disabled' : '') + '>今天</button>' +
      '<button type="button" data-step-day="1"' + (today ? ' disabled' : '') + '>后一天' + icon('arrow-right') + '</button>' +
      '<button type="button" data-day-week data-week-records data-week-date="' + day + '">' + icon('calendar-dots') + '整周</button></nav>';
    let summary = '';
    if (rate.total) summary = '<div class="rg-day-summary">计划内已完成 <strong>' + rate.done + ' / ' + rate.total +
      '</strong><progress aria-label="当日计划完成情况" max="' + rate.total + '" value="' + rate.done + '"></progress></div>';
    if (!editable) summary += '<p class="rg-day-info">只读 · 可补录最近 ' + Engine.backfillDays() + ' 天，在「我的 → 设置与提醒」调整。</p>';
    let footer = '';
    if (protectedDay) footer = '<p class="rg-day-info">' + icon('shield-check') + '这一天已使用保护券</p>';
    else if (editable && items.length && left > 0 && rate.done < rate.total) {
      footer = '<div class="rg-day-freeze">' + icon('shield-check') + '保护券剩余 ' + left +
        ' 张<button type="button" class="rg-day-action quiet" data-act="dayfreeze" data-d="' + day + '">保护这天</button></div>';
    }
    return '<div class="rg-day" data-d="' + day + '">' + nav + summary +
      (items.map(item => rowHTML(item, day, editable)).join('') || '<p class="rg-day-info">这一天还没有习惯记录。</p>') +
      footer + '</div>';
  }

  function editAmount(row, day) {
    const id = row.dataset.habit;
    const item = itemsOn(day).find(entry => entry.id === id);
    if (!item || !Engine.canBackfill(day)) return open(day);
    const plan = Engine.itemAtDate(item, day);
    const log = Engine.getLog(day, id);
    const initial = Number(log?.v) || 0;
    const initialDone = log?.d;
    const initialMini = !!log?.mini;
    const form = root.document.createElement('form');
    form.className = 'rg-day-editor';
    form.innerHTML = '<label for="dayAmount">当天总量（' + esc(unit(plan)) + '）</label>' +
      '<div class="rg-day-fields"><input id="dayAmount" class="input" type="text" inputmode="decimal" autocapitalize="off" autocomplete="off" aria-describedby="dayError">' +
      '<button type="button" data-fill-goal>填入目标</button></div>' +
      '<p id="dayError" class="rg-day-error" role="alert"></p><div class="rg-day-fields">' +
      '<button type="button" data-cancel-value>取消</button><button type="submit" data-save-value>保存</button></div>';
    row.appendChild(form);
    const input = form.querySelector('input');
    const error = form.querySelector('[role="alert"]');
    input.value = String(initial);
    input.oninput = () => { error.textContent = ''; input.removeAttribute('aria-invalid'); };
    form.querySelector('[data-fill-goal]').onclick = () => {
      input.value = String(plan.target || 1);
      input.oninput();
    };
    form.onsubmit = event => {
      event.preventDefault();
      let changed;
      try {
        const latest = Engine.getLog(day, id);
        const current = itemsOn(day).find(entry => entry.id === id);
        const currentPlan = current && Engine.itemAtDate(current, day);
        if (!currentPlan || currentPlan.type !== plan.type || currentPlan.target !== plan.target ||
            currentPlan.unit !== plan.unit || (Number(latest?.v) || 0) !== initial ||
            latest?.d !== initialDone || !!latest?.mini !== initialMini) {
          throw new Error('这条记录已更新，请取消后重新打开');
        }
        changed = saveAmount(day, id, input.value);
      } catch (err) {
        error.textContent = err.message;
        input.setAttribute('aria-invalid', 'true');
        input.focus();
        return;
      }
      open(day, id);
      if (changed) {
        root.UX?.sfx('tap');
        root.UI.render();
        U.toast(U.prettyDate(day) + ' 已更新');
      }
    };
    input.focus({preventScroll:true});
    input.select();
    form.scrollIntoView({block:'nearest'});
  }

  function bind(panel, day) {
    // Start on the content, away from native back gestures and editable controls.
    let touch = null;
    panel.addEventListener('touchstart', event => {
      const point = event.touches[0];
      touch = null;
      if (event.touches.length !== 1 || event.target.closest('button, form') ||
          panel.querySelector('form') || point.clientX < 28 || point.clientX > root.innerWidth - 28) return;
      touch = point;
    }, {passive:true});
    panel.addEventListener('touchcancel', () => { touch = null; }, {passive:true});
    panel.addEventListener('touchend', event => {
      const start = touch;
      touch = null;
      const end = event.changedTouches[0];
      if (!start || event.touches.length || start.identifier !== end.identifier) return;
      const dx = end.clientX - start.clientX;
      if (Math.abs(dx) < 65 || Math.abs(dx) < 2 * Math.abs(end.clientY - start.clientY)) return;
      open(U.shiftYmd(day, dx > 0 ? -1 : 1));
    }, {passive:true});

    panel.onclick = event => {
      const button = event.target.closest('button');
      if (!button) return;
      if (button.hasAttribute('data-step-day')) {
        const step = Number(button.dataset.stepDay);
        open(step ? U.shiftYmd(day, step) : U.today());
        return;
      }
      const row = button.closest('.rg-day-row');
      if (!row || button.closest('form') && !button.hasAttribute('data-cancel-value')) return;
      const editor = panel.querySelector('.rg-day-editor');
      const expanded = panel.querySelector('[data-day-more][aria-expanded="true"]');
      if (expanded) {
        expanded.setAttribute('aria-expanded', 'false');
        expanded.closest('.rg-day-row').querySelector('.rg-day-options').hidden = true;
      }
      const closeEditor = editor && row.contains(editor);
      if (editor) editor.remove();
      if (button.hasAttribute('data-cancel-value') || (closeEditor && button.hasAttribute('data-edit-value'))) {
        row.querySelector('[data-edit-value]').focus({preventScroll:true});
        return;
      }
      if (button.hasAttribute('data-edit-value')) {
        editAmount(row, day);
      } else if (button.hasAttribute('data-day-more') && button !== expanded) {
        button.setAttribute('aria-expanded', 'true');
        const options = row.querySelector('.rg-day-options');
        options.hidden = false;
        options.scrollIntoView({block:'nearest'});
      }
    };
  }

  function open(day, targetId) {
    if (!validDay(day)) return;
    const sheet = root.document.getElementById('sheet');
    const same = sheet.querySelector('.rg-day')?.dataset.d === day;
    const pos = same ? sheet.scrollTop : 0;
    const title = (day.slice(0,4) === U.today().slice(0,4) ? '' : day.slice(0,4) + '年') + U.prettyDate(day);
    root.UI.sheet(title, render(day));
    const panel = sheet.querySelector('.rg-day');
    if (!same) panel.classList.add('is-new-day');
    bind(panel, day);
    sheet.scrollTop = pos;
    if (targetId) {
      const row = Array.from(panel.querySelectorAll('.rg-day-row')).find(entry => entry.dataset.habit === targetId);
      if (row) {
        row.classList.add('is-target');
        row.scrollIntoView({block:'nearest'});
        row.focus({preventScroll:true});
      }
    }
  }

  return {open, render, saveAmount};
});
