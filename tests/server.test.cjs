'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
function startServer(fileSystem = fs, dataPath = path.join(root, 'tests', 'missing-fixture-data.json')) {
  let handler;
  const fakeHttp = {createServer(callback) {handler=callback;return {listen() {}};}};
  const sandbox = {
    require(name) {return name==='node:http'?fakeHttp:name==='node:fs'?fileSystem:require(name);},
    __dirname:root, Buffer, URL,
    process:{env:{PORT:'3000',DATA_PATH:dataPath},uptime:()=>0},
    console:{log(){},error(){}},setTimeout,clearTimeout,setInterval(){return {unref(){}};}
  };
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(root,'server.js'),'utf8'),sandbox);
  return async (pathname, method = 'GET', body = '') => {
    let response;
    const req = require('node:stream').Readable.from(body ? [Buffer.from(body)] : []);
    Object.assign(req, {url:pathname,method,headers:{},socket:{remoteAddress:'127.0.0.1'}});
    const result=handler(req,{
      setHeader(){},
      writeHead(status,headers){response={status,headers};},
      end(body){response.body=Buffer.isBuffer(body)?body.toString('utf8'):String(body||'');}
    });
    await result;
    return response;
  };
}
test('server routes deliver the complete app without exposing runtime data', async () => {
  const request=startServer();
  const page=await request('/');
  assert.equal(page.status,200);
  const scripts=[...page.body.matchAll(/<script defer src="([^"]+)"/g)].map(match=>match[1]);
  assert.deepEqual(scripts,['src/history-engine.js?v=64','src/backup-confirm.js?v=64','src/diary-conflicts.js?v=64','src/notification-routing.js?v=64','src/rolling-schedule.js?v=64','src/app.bundle.js?v=64','src/interaction-feedback.js?v=64','src/habit-card.js?v=64','src/feature-loading.js?v=64','src/weekly-metrics.js?v=64','src/week-view.js?v=64', 'src/day-records.js?v=64','src/daily-focus.js?v=64','src/habit-drafts.js?v=64','src/sheet-navigation.js?v=64','src/habit-trash.js?v=64','src/relapse-reason.js?v=64','src/urge-relief.js?v=64','src/number-pulse.js?v=64','src/haptics-gate.js?v=64','src/about-link.js?v=64']);
  for(const resource of [...scripts,'assets/v63.css?v=64','assets/v64.css?v=64','assets/icon-192.png','manifest.webmanifest','sw.js',
  'privacy.html','terms.html','about.html','changelog.html']){
    const response=await request('/'+resource);
    assert.equal(response.status,200,resource+' is served');
    assert.ok(response.body.length>0,resource+' is nonempty');
  }
  assert.equal((await request('/data.json')).status,404);
  assert.equal((await request('/package.json')).status,404);
});

test('store-required policy pages are served as HTML and link back to the app', async () => {
  const request=startServer();
  for(const page of ['privacy.html','terms.html','about.html','changelog.html']){
    const response=await request('/'+page);
    assert.equal(response.status,200,page+' is reachable');
    assert.match(response.headers['Content-Type'],/^text\/html/,page+' is HTML');
    assert.match(response.body,/<html lang="zh-CN">/,page+' declares its language');
    assert.ok(response.body.includes('href="./index.html"'),page+' links back to the app');
    for(const other of ['privacy.html','terms.html','about.html','changelog.html']){
      if(other!==page) assert.ok(response.body.includes(other),page+' links to '+other);
    }
    assert.doesNotMatch(response.body,/token|pairs\s*[:=]/i,page+' carries no runtime data');
  }
});

test('documents carry the hardening headers and deny unused device features', async () => {
  const request=startServer();
  const page=await request('/');
  assert.equal(page.headers['Content-Security-Policy'],"script-src 'self' 'unsafe-inline'");
  assert.equal(page.headers['X-Content-Type-Options'],'nosniff');
  assert.equal(page.headers['X-Frame-Options'],'SAMEORIGIN');
  assert.equal(page.headers['Referrer-Policy'],'same-origin');
  assert.match(page.headers['Strict-Transport-Security'],/^max-age=31536000/,'HSTS is set for HTTPS deployments');
  const policy=page.headers['Permissions-Policy'];
  for(const denied of ['camera','payment','usb','browsing-topics']){
    assert.ok(policy.includes(denied+'=()'),denied+' is not used and therefore denied');
  }
  /* 语音打卡需要麦克风、天气兜底可能用到定位：不能一刀切禁掉 */
  assert.doesNotMatch(policy,/microphone=\(\)/,'microphone stays available for voice check-in');
  assert.doesNotMatch(policy,/geolocation=\(\)/,'geolocation stays available for the weather fallback');
});

test('health endpoint exposes only aggregate status', async () => {
  const request=startServer();
  const response=await request('/api/health');
  assert.equal(response.status,200);
  const body=JSON.parse(response.body);
  assert.equal(body.ok,true);
  assert.equal(typeof body.pairs,'number');
  assert.ok(!('code' in body)&&!('token' in body)&&!('data' in body));
});


test('malformed URL returns 400 and the server continues to respond', async () => {
  const request = startServer();
  assert.equal((await request('/%zz')).status, 400);
  assert.equal((await request('/')).status, 200);
});


test('failed persistence is reported and does not create an in-memory pair', async () => {
  const disk = Object.assign({}, fs, {writeFileSync() { throw new Error('disk failure'); }});
  const request = startServer(disk);
  const result = await request('/api/create', 'POST', '{}');
  assert.equal(result.status, 503);
  assert.equal(JSON.parse((await request('/api/health')).body).pairs, 0);
});


test('saved pair remains available after the server is restarted', async () => {
  const directory = fs.mkdtempSync(path.join(root, '.pair-test-'));
  try {
    const dataPath = path.join(directory, 'pairs.json');
    const first = startServer(fs, dataPath);
    const created = JSON.parse((await first('/api/create', 'POST', JSON.stringify({nick:'测试'}))).body);
    const second = startServer(fs, dataPath);
    const result = await second('/api/state?code=' + created.code + '&token=' + created.token);
    assert.equal(result.status,200);
    assert.equal(JSON.parse(result.body).me.nick, '测试');
  } finally { fs.rmSync(directory,{recursive:true,force:true}); }
});

test('corrupt stored data stops startup rather than silently replacing records', () => {
  const directory = fs.mkdtempSync(path.join(root, '.pair-test-'));
  try {
    const dataPath=path.join(directory,'pairs.json');
    fs.writeFileSync(dataPath, '{broken', 'utf8');
    assert.throws(() => startServer(fs,dataPath));
    assert.equal(fs.readFileSync(dataPath,'utf8'),'{broken');
  } finally { fs.rmSync(directory,{recursive:true,force:true}); }
});
