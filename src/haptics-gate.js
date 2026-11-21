/* v64.17 · 震动反馈开关。bundle 里 U.vibrate 直接调 navigator.vibrate，用户关不掉；
 * 这里包一层读取偏好（localStorage：rgz.haptics，'0' 关闭，缺省开启，行为与原来一致），
 * 并在「我的 → 设置与提醒」的「打卡音效」下面补一行同样的开关。
 * 只影响振动，不改任何打卡数据；iOS Safari 等没有 vibrate API 的环境整行不出现。
 */
(function (factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory;
  else { window.HapticsGate = factory(window); window.HapticsGate.install(); }
})(function (root) {
  'use strict';
  var KEY = 'rgz.haptics';
  var installed = false, wrapped = false, original = null;

  function supported() {
    var nav = root.navigator;
    return !!(nav && typeof nav.vibrate === 'function');
  }

  function pref() {
    try { return root.localStorage.getItem(KEY) !== '0'; }
    catch (_) { return true; }
  }

  function enabled() { return supported() && pref(); }

  function setEnabled(value) {
    try { root.localStorage.setItem(KEY, value ? '1' : '0'); } catch (_) { /* 无痕模式等：仅本次会话生效 */ }
  }

  /* 包一层：关掉时所有 U.vibrate 调用静默为无振动，数据流程不受影响。 */
  function wrap() {
    var nav = root.navigator;
    if (wrapped || !nav || typeof Object.defineProperty !== 'function' || typeof nav.vibrate !== 'function') return;
    try {
      original = nav.vibrate;
      Object.defineProperty(nav, 'vibrate', {
        configurable: true,
        value: function (pattern) { return pref() ? original.call(nav, pattern) : false; }
      });
      wrapped = true;
    } catch (_) { original = null; /* 包不上时保持默认开启，不破坏原有振动 */ }
  }

  /* 模块自身的确认振动：自检偏好后再调，不依赖 wrap 是否成功。 */
  function buzz(pattern) {
    if (!pref()) return false;
    try {
      var nav = root.navigator;
      if (nav && typeof nav.vibrate === 'function') { nav.vibrate(pattern); return true; }
    } catch (_) {}
    return false;
  }

  function toast(message) {
    try { if (root.U && typeof root.U.toast === 'function') root.U.toast(message); } catch (_) {}
  }

  function findSoundRow(doc) {
    if (!doc || typeof doc.querySelectorAll !== 'function') return null;
    var cells = doc.querySelectorAll('.line-cell');
    for (var i = 0; i < cells.length; i++) {
      var cell = cells[i];
      var k = cell.querySelector && cell.querySelector('.k');
      if (k && k.textContent === '打卡音效') return cell;
    }
    return null;
  }

  function buildRow(doc, on) {
    var cell = doc.createElement('div');
    cell.className = 'line-cell rgz-haptic-cell';
    var text = doc.createElement('div');
    var k = doc.createElement('div'); k.className = 'k'; k.textContent = '震动反馈';
    var s = doc.createElement('div'); s.className = 's'; s.textContent = '打卡时的轻微振动，只在支持的安卓浏览器生效';
    text.appendChild(k); text.appendChild(s);
    var btn = doc.createElement('button');
    btn.type = 'button';
    btn.className = 'sw rgz-haptic-sw' + (on ? ' on' : '');
    btn.setAttribute('role', 'switch');
    btn.setAttribute('aria-checked', String(on));
    btn.setAttribute('aria-label', '震动反馈');
    btn.appendChild(doc.createElement('i'));
    btn.addEventListener('click', function (event) {
      if (event && typeof event.preventDefault === 'function') event.preventDefault();
      if (event && typeof event.stopPropagation === 'function') event.stopPropagation();
      var next = !pref();
      setEnabled(next);
      btn.classList.toggle('on', next);
      btn.setAttribute('aria-checked', String(next));
      if (next) buzz(12);
      toast(next ? '震动反馈已开启 · 打卡时会有轻微振动' : '震动反馈已关闭');
    });
    cell.appendChild(text);
    cell.appendChild(btn);
    return cell;
  }

  function ensureRow(doc) {
    var sound = findSoundRow(doc);
    if (!sound || !sound.parentNode) return false;
    var next = sound.nextElementSibling;
    if (next && next.classList && next.classList.contains('rgz-haptic-cell')) return true;
    var row = buildRow(doc, pref());
    if (sound.nextSibling) sound.parentNode.insertBefore(row, sound.nextSibling);
    else sound.parentNode.appendChild(row);
    return true;
  }

  var scheduled = false;
  function scheduleCheck() {
    if (scheduled) return;
    scheduled = true;
    var run = function () { scheduled = false; try { ensureRow(root.document); } catch (_) {} };
    if (typeof root.requestAnimationFrame === 'function') root.requestAnimationFrame(run);
    else setTimeout(run, 16);
  }

  function install() {
    if (installed) return;
    installed = true;
    if (!supported()) return; /* 没有振动 API 的设备：不包、不注入、不碍事 */
    wrap();
    if (!root.document || !root.document.documentElement) return;
    scheduleCheck();
    if (typeof MutationObserver !== 'function') return;
    try {
      var observer = new MutationObserver(scheduleCheck);
      observer.observe(root.document.documentElement, {childList: true, subtree: true});
    } catch (_) { /* 首屏已由 install 里的 scheduleCheck 覆盖 */ }
  }

  return {
    install: install, enabled: enabled, setEnabled: setEnabled,
    pref: pref, buzz: buzz, ensureRow: ensureRow, findSoundRow: findSoundRow
  };
});
