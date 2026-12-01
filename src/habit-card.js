/* v64.22 · 单习惯分享卡：把一个习惯的坚持画成一张能保存/分享的图片。
 * 灵感来自 Loop Habit Tracker 的逐习惯统计与 HabitKit 的"让朋友看到你的格子"。
 * 只读不改：不写任何数据、不联网；图片在浏览器本地 canvas 生成；
 * 无动画，天然尊重 prefers-reduced-motion；弹层关闭即结束。
 */
(function (factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory;
  else { window.HabitCard = factory(window); window.HabitCard.install(); }
})(function (root) {
  'use strict';
  var CANVAS_W = 640, CANVAS_H = 760, GRID_COLS = 10, GRID_DAYS = 60;

  var prepared = new WeakMap();

  function U() { return root.U; }
  function esc(v) { return U().esc(v == null ? '' : v); }
  function state() { return root.Store && root.Store.s; }
  function item(id) {
    var s = state();
    return s && (s.items || []).find(function (it) { return it && it.id === id && !it.deleted && !it.archived; });
  }

  /* 纯数据模型：给测试与画布共用。days 控制网格天数（30-180，默认 60）。 */
  function buildModel(id, days) {
    var it = item(id);
    if (!it || !root.Engine || !U()) return null;
    var Engine = root.Engine, today = U().today();
    var span = Math.max(30, Math.min(180, days || GRID_DAYS));
    var start = U().shiftYmd(today, -(span - 1));
    var freezes = (state().freezes || {});
    var cells = [];
    for (var i = 0; i < span; i++) {
      var day = U().shiftYmd(start, i);
      var due = false, done = false, skip = false, rest = false;
      try {
        due = Engine.isDue(it, day);
        done = Engine.isDone(it, day);
        skip = Engine.isSkipped(day, it.id);
        rest = !!(Engine.isRestDay && Engine.isRestDay(it, day));
      } catch (_) { /* 读不了就按未安排画 */ }
      cells.push({
        date: day,
        future: day > today,
        today: day === today,
        done: !!(due && done && day <= today),
        skip: !!skip,
        frozen: !!freezes[day],
        off: !due || rest
      });
    }
    var streak = 0, best = 0, rate30 = null;
    try { streak = Engine.streakOf(it.id, today) || 0; } catch (_) { }
    try { best = Engine.bestStreak(it.id) || 0; } catch (_) { }
    var unit = Engine.streakUnit ? Engine.streakUnit(it) : '天';
    var rolling = Engine.isRolling ? Engine.isRolling(it, today) : it.schedule?.type === 'rolling';
    try {
      if (Engine.itemRate && (!Engine.dueDaysOf || Engine.dueDaysOf(it.id, 30) > 0)) rate30 = Engine.itemRate(it.id, 30);
    } catch (_) { }
    return {
      id: id,
      name: String(it.name || ''),
      color: String(it.color || '').trim() || '',
      unit: unit,
      rolling: rolling,
      streak: streak,
      best: Math.max(best, streak),
      rate30: rate30 == null ? null : Math.max(0, Math.min(100, Math.round(Number(rate30) || 0))),
      start: start,
      end: today,
      cells: cells
    };
  }

  function palette() {
    var doc = root.document;
    var values = {
      card: '#ffffff', bg2: '#eef0f6', txt: '#1b1d26', muted: '#8d92a5',
      line: '#e8eaf2', accent: '#3c5bcc', dark: false
    };
    try {
      if (!doc || typeof doc.getElementById !== 'function') return values;
      var html = doc.documentElement;
      if (!html || typeof getComputedStyle !== 'function') return values;
      var cs = getComputedStyle(html);
      function v(name, fallback) { var x = (cs.getPropertyValue(name) || '').trim(); return x || fallback; }
      values.card = v('--card', values.card);
      values.bg2 = v('--bg-2', values.bg2);
      values.txt = v('--txt', values.txt);
      values.muted = v('--txt-3', values.muted);
      values.line = v('--line', values.line);
      values.accent = v('--accent', values.accent);
      values.dark = html.getAttribute('data-theme') === 'dark';
    } catch (_) { /* 主题读不到就用浅色兜底 */ }
    return values;
  }

  /* 画布需要的具体颜色：习惯色可能是 var(--accent) 这类引用。 */
  function resolveColor(color, paletteValues) {
    var c = String(color || '').trim();
    if (c && c.indexOf('var(') !== 0 && c.indexOf('#') === 0) return c;
    return paletteValues.accent;
  }

  function rounded(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }

  /* 把模型画到 canvas 上；画失败不影响任何数据。 */
  function draw(canvas, model, colors) {
    if (!canvas || typeof canvas.getContext !== 'function' || !model) return false;
    try {
      var ctx = canvas.getContext('2d');
      if (!ctx) return false;
      var p = colors || palette();
      var habitColor = resolveColor(model.color, p);
      var w = canvas.width, h = canvas.height;
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = p.bg2;
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = p.card;
      rounded(ctx, 24, 24, w - 48, h - 48, 28);
      ctx.fill();
      ctx.fillStyle = habitColor;
      rounded(ctx, 24, 24, w - 48, 10, 5);
      ctx.fill();
      ctx.fillStyle = p.muted;
      ctx.font = '22px sans-serif';
      ctx.textBaseline = 'alphabetic';
      ctx.fillText('这个习惯，你坚持到了今天', 56, 92);
      ctx.fillStyle = p.txt;
      ctx.font = 'bold 40px sans-serif';
      ctx.fillText(model.name, 56, 146, w - 112);
      ctx.fillStyle = habitColor;
      ctx.font = 'bold 88px sans-serif';
      var streakText = String(model.streak);
      ctx.fillText(streakText, 56, 250);
      var streakW = ctx.measureText(streakText).width;
      ctx.fillStyle = p.txt;
      ctx.font = '26px sans-serif';
      ctx.fillText(model.rolling ? '连续达标天数' : '连续' + model.unit + '数', 56 + streakW + 14, 250);
      var statsY = 300;
      ctx.fillStyle = p.muted;
      ctx.font = '22px sans-serif';
      ctx.fillText(model.rolling ? '最长连续达标' : '历史最佳', 56, statsY);
      var rateLabel = model.rolling ? '近 30 天窗口达成率' : model.unit === '周' ? '近 5 周达成率' : '近 30 天完成率';
      ctx.fillText(rateLabel, 240, statsY, 176);
      ctx.fillText('近 60 天完成', 440, statsY);
      ctx.fillStyle = p.txt;
      ctx.font = 'bold 28px sans-serif';
      ctx.fillText(model.best + ' ' + model.unit, 56, statsY + 38);
      ctx.fillText(model.rate30 == null ? '—' : model.rate30 + '%', 240, statsY + 38);
      ctx.fillText(model.cells.filter(function (cell) { return cell.done; }).length + ' 天', 440, statsY + 38);
      /* 格子网格：一列一周太密，这里 10 列 × 6 行铺 60 天 */
      var cell = 40, gap = 8, gridX = 56, gridY = 396;
      model.cells.forEach(function (cellInfo, index) {
        var col = index % GRID_COLS, row = Math.floor(index / GRID_COLS);
        var x = gridX + col * (cell + gap), y = gridY + row * (cell + gap);
        if (cellInfo.done) ctx.fillStyle = habitColor;
        else if (cellInfo.skip) ctx.fillStyle = p.bg2;
        else if (cellInfo.frozen) ctx.fillStyle = p.bg2;
        else if (cellInfo.future) ctx.fillStyle = p.card;
        else if (cellInfo.off) ctx.fillStyle = p.bg2;
        else ctx.fillStyle = p.line;
        rounded(ctx, x, y, cell, cell, 9);
        ctx.fill();
        if (cellInfo.future && !cellInfo.off) {
          ctx.strokeStyle = p.line;
          ctx.lineWidth = 2;
          rounded(ctx, x + 1, y + 1, cell - 2, cell - 2, 9);
          ctx.stroke();
        }
        if (cellInfo.today) {
          ctx.strokeStyle = p.txt;
          ctx.lineWidth = 3;
          rounded(ctx, x - 2, y - 2, cell + 4, cell + 4, 11);
          ctx.stroke();
        }
      });
      ctx.fillStyle = p.muted;
      ctx.font = '20px sans-serif';
      ctx.fillText(U().prettyDate(model.start) + ' 至 ' + U().prettyDate(model.end), 56, 688);
      ctx.fillStyle = p.txt;
      ctx.font = 'bold 22px sans-serif';
      ctx.fillText('日拱一卒 · 每一天，向前一点', 56, 716);
      return true;
    } catch (_) {
      return false;
    }
  }

  function sheetHtml(model) {
    var shareable = root.navigator && typeof root.navigator.share === 'function' && typeof root.navigator.canShare === 'function';
    return '<div class="rg-hcard">' +
      '<canvas id="rgHcardCanvas" class="rg-hcard-canvas" width="' + CANVAS_W + '" height="' + CANVAS_H + '" role="img" aria-label="' +
      esc(model.name + '的坚持卡片：' + (model.rolling ? '连续达标 ' : '连续 ') + model.streak + ' ' + model.unit + '，历史最佳 ' + model.best + ' ' + model.unit) + '"></canvas>' +
      '<div class="row" style="margin-top:12px">' +
      '<button type="button" class="btn block" data-rg-hact="save" disabled>保存图片</button>' +
      (shareable ? '<button type="button" class="btn ghost block" data-rg-hact="share" style="display:none">系统分享</button>' : '') +
      '</div>' +
      '<p class="muted" style="margin-top:8px;font-size:12px">图片在你自己的设备上生成，不经过任何服务器。</p>' +
      '</div>';
  }

  function canvasOf() {
    return root.document ? root.document.getElementById('rgHcardCanvas') : null;
  }

  function paint() {
    var canvas = canvasOf();
    if (!canvas || !canvas.isConnected) return false;
    var id = canvas.getAttribute('data-habit-id');
    var model = buildModel(id);
    return !!model && draw(canvas, model);
  }

  function download() {
    var image = prepared.get(canvasOf());
    if (!image) return;
    var url = root.URL.createObjectURL(image.blob);
    var link = root.document.createElement('a');
    link.href = url;
    link.download = image.name;
    root.document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(function () { root.URL.revokeObjectURL(url); }, 1500);
  }

  function share() {
    var image = prepared.get(canvasOf());
    if (!image || !image.file) return;
    function failed(error) {
      if (!error || error.name !== 'AbortError') U().toast('系统分享未完成，可以先保存图片');
    }
    try {
      root.navigator.share({ files: [image.file], title: '日拱一卒' }).catch(failed);
    } catch (error) {
      failed(error);
    }
  }

  function prepareImage(canvas, model) {
    if (canvas !== canvasOf() || !canvas.isConnected) return;
    function failed() { U().toast('图片生成失败，请关闭卡片后重试'); }
    if (!draw(canvas, model) || typeof canvas.toBlob !== 'function') { failed(); return; }
    try {
      canvas.toBlob(function (blob) {
        if (canvas !== canvasOf() || !canvas.isConnected) return;
        if (!blob) { failed(); return; }
        var name = '习惯卡-' + model.name.slice(0, 20) + '-' + model.end + '.png';
        var card = canvas.parentElement;
        var shareButton = card.querySelector('[data-rg-hact="share"]');
        var image = { blob: blob, name: name, file: null };
        if (shareButton) {
          try {
            var file = new root.File([blob], name, { type: 'image/png' });
            if (root.navigator.canShare({ files: [file] })) {
              image.file = file;
              shareButton.style.display = '';
            }
          } catch (_) { /* 保存图片仍然可用 */ }
        }
        prepared.set(canvas, image);
        card.querySelector('[data-rg-hact="save"]').disabled = false;
      }, 'image/png');
    } catch (_) { failed(); }
  }

  function open(id) {
    var model = buildModel(id);
    if (!model || !root.UI || typeof root.UI.sheet !== 'function') return false;
    root.UI.sheet('分享坚持卡', sheetHtml(model));
    var canvas = canvasOf();
    if (canvas) {
      canvas.setAttribute('data-habit-id', id);
      var render = function () { prepareImage(canvas, model); };
      if (typeof root.requestAnimationFrame === 'function') root.requestAnimationFrame(render);
      else setTimeout(render, 16);
    }
    return true;
  }

  function onClick(event) {
    var target = event.target && event.target.closest && event.target.closest('[data-rg-hact]');
    if (target) {
      event.preventDefault();
      if (target.dataset.rgHact === 'save') download();
      else if (target.dataset.rgHact === 'share') share();
      return;
    }
    var menu = event.target.closest && event.target.closest('[data-rg-hcard]');
    if (menu) {
      event.preventDefault();
      open(menu.dataset.rgHcard);
    }
  }

  var installed = false;
  function install() {
    if (installed || !root.document || !root.UI || typeof root.UI.openHabitMenu !== 'function') return false;
    if (!root.Store || !root.Engine || !root.U) return false;
    installed = true;
    root.document.addEventListener('click', onClick, true);
    var originalMenu = root.UI.openHabitMenu;
    if (typeof originalMenu === 'function') {
      root.UI.openHabitMenu = function (id) {
        var result = originalMenu.apply(this, arguments);
        try {
          var it = item(id);
          if (it) {
            var body = root.document.getElementById('sheetBody');
            if (body) body.insertAdjacentHTML('beforeend',
              '<button type="button" class="btn block ghost rg-menu-share" data-rg-hcard="' + esc(id) + '">把这份坚持分享出去（生成图片）</button>');
          }
        } catch (_) { /* 菜单照常打开 */ }
        return result;
      };
    }
    return true;
  }

  return {
    GRID_COLS: GRID_COLS, GRID_DAYS: GRID_DAYS,
    buildModel: buildModel, sheetHtml: sheetHtml,
    draw: draw, resolveColor: resolveColor, palette: palette,
    open: open, paint: paint, install: install
  };
});
