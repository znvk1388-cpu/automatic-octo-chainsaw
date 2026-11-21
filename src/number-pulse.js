/* v64.17 · 数字有了重量：连续天数、本月天数、之前最长、完成率变化时轻弹一下。
 * 顶部完成率环复用 bundle 自带的 ringBump 动画（原设计定义了但从未接线）。
 * 只做视觉反馈，不写任何数据；尊重系统「减弱动态效果」设置，页面隐藏时不播。
 */
(function (factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory;
  else { window.NumberPulse = factory(window); window.NumberPulse.install(); }
})(function (root) {
  'use strict';
  var installed = false;
  var watched = typeof WeakMap === 'function' ? new WeakMap() : null;
  var media = root.matchMedia ? root.matchMedia('(prefers-reduced-motion: reduce)') : null;

  function reduced() { return !!(media && media.matches); }

  function popElement(element, frames, duration) {
    if (!element || typeof element.animate !== 'function') return;
    try {
      element.animate(frames, {
        id: 'rgz-num-pulse',
        duration: duration,
        easing: 'cubic-bezier(.3,1,.4,1)',
        fill: 'none'
      });
    } catch (_) { /* 数字照常更新，只是没有动画 */ }
  }

  function pop(element) {
    if (!element) return;
    if (reduced() || (root.document && root.document.hidden)) return;
    /* 完成率环：bump 加在 .ring-txt 容器上（ringBump 的原设计作用点） */
    var host = element.id === 'ringPct' && element.closest ? element.closest('.ring-txt') : null;
    if (host && root.FX && typeof root.FX.bump === 'function') {
      try { root.FX.bump(host, 'bump'); } catch (_) {}
      return;
    }
    popElement(element, [
      {transform: 'scale(1)'},
      {transform: 'scale(1.16)', offset: .4},
      {transform: 'scale(1)'}
    ], 320);
  }

  /* 文本变化后的统一入口：值真正变了才弹。观察器与测试共用。 */
  function onTextChange(element) {
    if (!watched || !element) return false;
    if (!watched.has(element)) {
      watched.set(element, element.textContent);
      return false;
    }
    var current = element.textContent;
    if (current === watched.get(element)) return false;
    watched.set(element, current);
    pop(element);
    return true;
  }

  function watch(element) {
    if (!watched || !element || watched.has(element)) return;
    watched.set(element, element.textContent);
    if (typeof MutationObserver !== 'function') return;
    try {
      var observer = new MutationObserver(function () { onTextChange(element); });
      observer.observe(element, {childList: true, characterData: true, subtree: true});
    } catch (_) { /* 观察失败时数字照常更新 */ }
  }

  function scan() {
    if (!watched || !root.document || typeof root.document.getElementById !== 'function') return 0;
    var ids = ['streakNum', 'monthNum', 'bestNum', 'pPercent', 'ringPct'];
    var found = 0;
    ids.forEach(function (id) {
      var element = root.document.getElementById(id);
      if (element) { watch(element); found++; }
    });
    return found;
  }

  function install() {
    if (installed) return;
    installed = true;
    scan();
    /* 渲染会整块替换节点，渲染后重扫一遍把新节点接上。 */
    if (typeof MutationObserver !== 'function' || !root.document || !root.document.documentElement) return;
    var scheduled = false;
    var observer;
    try {
      observer = new MutationObserver(function () {
        if (scheduled) return;
        scheduled = true;
        var run = function () { scheduled = false; scan(); };
        if (typeof root.requestAnimationFrame === 'function') root.requestAnimationFrame(run);
        else setTimeout(run, 16);
      });
      observer.observe(root.document.documentElement, {childList: true, subtree: true});
    } catch (_) { /* 首屏渲染已由 install 里的 scan 覆盖 */ }
  }

  return {install: install, scan: scan, pop: pop, onTextChange: onTextChange};
});
