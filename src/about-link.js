/* v64.20 · 「我的」页的「关于与反馈」入口。
 * 商店审核都要求应用内有可达的隐私政策、服务条款、版本信息与支持渠道；
 * 这里在「我的」页分组列表末尾补一张同款卡片，点击打开 about.html。
 * 只加一个链接，不写任何打卡数据；页面不存在（旧缓存）时静默跳过。
 */
(function (factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory;
  else { window.AboutLink = factory(window); window.AboutLink.install(); }
})(function (root) {
  'use strict';
  var CLASS = 'rgz-about-link';
  var HREF = 'about.html';
  var installed = false;

  function build(doc) {
    var link = doc.createElement('a');
    link.className = 'me-group ' + CLASS;
    link.setAttribute('href', HREF);
    /* 同标签页打开：返回键能回应用，也避免新开窗口打断正在编辑的内容 */
    var icon = doc.createElement('span');
    icon.className = 'me-group-ico';
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = 'ℹ';
    var text = doc.createElement('span');
    text.className = 'me-group-txt';
    var title = doc.createElement('b');
    title.textContent = '关于与反馈';
    var sub = doc.createElement('span');
    sub.textContent = '版本信息 · 隐私政策 · 服务条款 · 更新日志';
    text.appendChild(title);
    text.appendChild(sub);
    var arrow = doc.createElement('span');
    arrow.className = 'me-group-arrow';
    arrow.setAttribute('aria-hidden', 'true');
    arrow.textContent = '›';
    link.appendChild(icon);
    link.appendChild(text);
    link.appendChild(arrow);
    return link;
  }

  /* 「我的」页用 .me-groups 承载分组卡片；找到就追加，找不到什么都不做 */
  function ensure(doc) {
    if (!doc || typeof doc.querySelectorAll !== 'function') return 0;
    var groups = doc.querySelectorAll('.me-groups');
    var added = 0;
    for (var i = 0; i < groups.length; i++) {
      var host = groups[i];
      if (host.querySelector('.' + CLASS)) continue;
      /* 只在含「设置与提醒」等分组卡片的容器里加，避免误伤别处的同名容器 */
      if (!host.querySelector('.me-group')) continue;
      host.appendChild(build(doc));
      added++;
    }
    return added;
  }

  var scheduled = false;
  function schedule() {
    if (scheduled) return;
    scheduled = true;
    var run = function () { scheduled = false; try { ensure(root.document); } catch (_) { /* 入口失败不影响应用 */ } };
    if (typeof root.requestAnimationFrame === 'function') root.requestAnimationFrame(run);
    else setTimeout(run, 16);
  }

  function install() {
    if (installed) return;
    installed = true;
    if (!root.document) return;
    schedule();
    if (typeof MutationObserver !== 'function' || !root.document.documentElement) return;
    try {
      var observer = new MutationObserver(schedule);
      observer.observe(root.document.documentElement, {childList: true, subtree: true});
    } catch (_) { /* 首屏由 schedule 覆盖 */ }
  }

  return {install: install, ensure: ensure, CLASS: CLASS, HREF: HREF};
});
