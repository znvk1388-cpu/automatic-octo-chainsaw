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
