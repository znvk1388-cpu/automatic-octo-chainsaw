'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');

test('sale deployment kit ships docker, script, and four documents', () => {
  for (const f of ['Dockerfile', 'docker-compose.yml', '.dockerignore',
    'deploy/install.sh', 'deploy/DEPLOY.md', 'deploy/ACCEPTANCE.md',
    'deploy/REPORT.template.md', 'deploy/SERVICE-TERMS.md']) {
    assert.ok(fs.statSync(path.join(root, f)).isFile(), f + ' exists');
  }
});

test('docker image runs non-root node 22 with a healthcheck against /api/health', () => {
  const d = read('Dockerfile');
  assert.match(d, /FROM node:22/);
  assert.match(d, /USER node/);
  assert.match(d, /HEALTHCHECK[\s\S]*\/api\/health/);
  assert.match(d, /DATA_PATH=\/data\/data\.json/);
});

test('install script guards the environment and registers a hardened systemd unit', () => {
  const s = read('deploy/install.sh');
  assert.match(s, /set -euo pipefail/);
  assert.match(s, /Node\.js 22/);
  assert.match(s, /DATA_PATH/);
  assert.match(s, /ProtectSystem=strict/);
  assert.match(s, /api\/health/);
  assert.doesNotMatch(s, /¥/, 'deployment script must not carry pricing');
});

test('deployment guide covers three methods, proxy trust, backup, and upgrade', () => {
  const g = read('deploy/DEPLOY.md');
  for (const kw of ['宝塔', 'systemd', 'Docker', 'TRUSTED_PROXIES', 'data.json', '升级', '备份']) {
    assert.ok(g.includes(kw), kw + ' documented');
  }
  assert.doesNotMatch(g, /¥/, 'deployment guide must not carry pricing');
});

test('acceptance checklist and report template are fillable and complete', () => {
  const a = read('deploy/ACCEPTANCE.md');
  const items = (a.match(/- \[ \]/g) || []).length;
  assert.ok(items >= 14, 'acceptance items: ' + items);
  assert.ok(a.includes('/api/health'));
  assert.ok(a.includes('404'), 'data file must be verified unreachable');
  const r = read('deploy/REPORT.template.md');
  assert.ok(r.includes('部署报告') && r.includes('DATA_PATH'));
});

test('service terms state the repair window without prices', () => {
  const t = read('deploy/SERVICE-TERMS.md');
  assert.ok(t.includes('7 天修复期'));
  assert.ok(t.includes('30 天'));
  assert.ok(t.includes('退款'));
  assert.doesNotMatch(t, /¥/, 'service terms must not carry pricing');
});

test('deployment kit automates daily backup and ships an acceptance verifier', () => {
  const s = read('deploy/install.sh');
  assert.match(s, /rigongyizhu-backup\.timer/);
  assert.match(s, /OnCalendar=\*-\*-\* 03:30:00/);
  assert.match(s, /BACKUP_KEEP_DAYS/);
  const v = read('deploy/verify.sh');
  assert.match(v, /api\/health/);
  assert.match(v, /404/);
  assert.match(v, /0600/);
  const a = read('deploy/ACCEPTANCE.md');
  assert.ok(a.includes('verify.sh'), 'acceptance checklist references the verifier');
  const g = read('deploy/DEPLOY.md');
  assert.ok(g.includes('verify.sh'), 'deploy guide references the verifier');
});

test('store-review pages exist, stay offline-capable and keep one release version', () => {
  const pages = ['privacy.html', 'terms.html', 'about.html', 'changelog.html'];
  for (const page of pages) {
    const html = read(page);
    assert.match(html, /<html lang="zh-CN">/, page + ' declares Chinese');
    assert.match(html, /href="\.\/index\.html"/, page + ' links back to the app');
    assert.match(html, /prefers-color-scheme:dark/, page + ' supports the system dark theme');
    assert.doesNotMatch(html, /<script[^>]*src=/, page + ' loads no scripts');
  }
  /* 隐私政策必须如实：写明本地存储、无 Cookie、房间数据的范围 */
  const privacy = read('privacy.html');
  for (const fact of ['IndexedDB', 'Cookie', '昵称', '90 天', 'wttr', '麦克风']) {
    assert.ok(privacy.includes(fact), 'privacy policy states: ' + fact);
  }
  const sw = read('sw.js');
  for (const page of pages) {
    assert.ok(sw.includes("'./" + page + "'"), page + ' is precached for offline');
  }
  assert.ok(read('src/about-link.js').length > 0, 'in-app entry point exists');
});

test('the manifest is valid, installable and does not invent assets', () => {
  const m = JSON.parse(read('manifest.webmanifest'));
  for (const required of ['name', 'short_name', 'start_url', 'display', 'icons', 'lang', 'description']) {
    assert.ok(m[required], 'manifest.' + required + ' is present');
  }
  assert.equal(m.lang, 'zh-CN');
  assert.ok(m.icons.some(i => i.sizes === '512x512') && m.icons.some(i => i.sizes === '192x192'), 'install icons');
  assert.ok(m.icons.some(i => /maskable/.test(i.purpose || '')), 'maskable icon for Android');
  /* 不编造：清单里引用的每个文件都要真实存在 */
  for (const icon of m.icons) assert.ok(fs.existsSync(path.join(root, icon.src)), icon.src + ' exists');
  for (const sc of m.shortcuts || []) {
    assert.ok(fs.existsSync(path.join(root, sc.icons[0].src)), sc.icons[0].src + ' exists');
    assert.ok(sc.url.startsWith('./'), 'shortcut stays inside the app scope');
  }
  /* 没有 screenshots 字段，因为没有真实截图；宁缺毋滥 */
  assert.equal(m.screenshots, undefined);
  assert.ok(!('id' in m), 'no id: it would change the identity of already-installed apps');
});

test('structured data describes facts only and never declares a price', () => {
  const html = read('index.html');
  const block = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  assert.ok(block, 'index.html carries structured data');
  const data = JSON.parse(block[1]);
  assert.equal(data['@type'], 'WebApplication');
  assert.equal(data.name, '日拱一卒');
  assert.equal(data.inLanguage, 'zh-CN');
  /* 定价由售卖页面决定，页面元数据不得替它声明免费或具体价格 */
  assert.equal(data.offers, undefined, 'no offers block');
  assert.equal(data.isAccessibleForFree, undefined, 'no free-of-charge claim');
  assert.equal(data.aggregateRating, undefined, 'no invented ratings');
  assert.doesNotMatch(html, /<link rel="canonical"/, 'no canonical: the deployment domain is unknown');
});
