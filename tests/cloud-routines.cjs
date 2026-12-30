// Nexy Cloud: memory and routines are each signed-in person's own. The gate says who may keep them; every call to
// the engine names that person and carries the gate's ticket; a guest is asked for an account; without the gate's
// word nothing changes. The engine is a stand-in that keeps each person's jobs apart by x-nexy-user.
// Run after `npm run build`: PLAYWRIGHT_MODULE=<path to playwright> node --test tests/cloud-routines.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

const ENTRY = path.join(__dirname, '..', 'dist', 'server', 'entry.mjs');

function engine() {
  const seen = [], jobs = {}, sessions = {};
  let id = 0;
  const srv = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      const user = req.headers['x-nexy-user'] ?? 'NOBODY', b = raw ? JSON.parse(raw) : {}, p = req.url.split('?')[0];
      seen.push({ method: req.method, path: p, user, ticket: req.headers['x-nexy-ticket'], body: b });
      const send = (status, body) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
      const mine = (jobs[user] ??= []), kept = (sessions[user] ??= []);
      const m = /^\/api\/jobs\/(\d+)(?:\/(\w+))?$/.exec(p), j = m && mine.find((x) => String(x.id) === m[1]);
      if (p === '/api/jobs' && req.method === 'GET') return send(200, { jobs: mine });
      if (p === '/api/jobs') {
        if (mine.length >= 3) return send(409, { error: 'this bot holds its limit of 3 routines: delete one first' });
        const job = { id: ++id, name: b.name, prompt: b.prompt, schedule: b.schedule, tz: b.tz, enabled: true, next_run_at: Math.floor(Date.now() / 1000) + 3600 };
        mine.push(job); return send(200, { job });
      }
      if (m && !j) return send(404, { error: 'no such routine' });
      if (m && m[2] === 'run') {
        kept.push({ id: `cron-${j.id}-1`, title: j.name, source: 'cron', started_at: Math.floor(Date.now() / 1000), message_count: 2 });
        j.last_status = 'ok'; j.last_run_at = Math.floor(Date.now() / 1000);
        return send(200, { run: { reply: `ran for ${user}` } });
      }
      if (m && (m[2] === 'pause' || m[2] === 'resume')) { j.enabled = m[2] === 'resume'; return send(200, { job: j }); }
      if (m && req.method === 'DELETE') { jobs[user] = mine.filter((x) => x !== j); return send(200, {}); }
      if (p === '/api/sessions') return send(200, { data: kept });
      if (/^\/api\/sessions\/[^/]+\/messages$/.test(p)) return send(200, { data: [{ role: 'assistant', content: `kept for ${user}` }] });
      if (p.startsWith('/api/sessions/') && req.method === 'DELETE') { sessions[user] = kept.filter((x) => `/api/sessions/${x.id}` !== p); return send(200, {}); }
      if (p === '/v1/chat/completions') return send(200, { choices: [{ message: { role: 'assistant', content: 'Engine answered.' }, finish_reason: 'stop' }] });
      send(200, {});
    });
  });
  return new Promise((r) => srv.listen(0, '127.0.0.1', () => r({ srv, seen, url: `http://127.0.0.1:${srv.address().port}` })));
}

async function start(e, env = {}) {
  const port = 20000 + Math.floor(Math.random() * 20000);
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'nexy-cloudbots-'));
  const p = spawn(process.execPath, [ENTRY], { env: { ...process.env, NEXY_EVAL: '', NEXY_BOX_FEATURES: '', HOST: '127.0.0.1', PORT: String(port), NEXY_DATA_DIR: data,
    NEXY_INSECURE_TRUST_ON_TCP: '1', NEXY_PLACE: 'cloud', NEXY_STUDIOS: 'off', NEXY_TRUST_GATE_USER: '1', NEXY_ENGINES: 'nexy-engine', NEXY_DEFAULT_ENGINE: 'nexy-engine',
    NEXY_ENGINE_NEXY_ENGINE_URL: e.url, NEXY_ENGINE_NEXY_ENGINE_KEY: 'k', NEXY_LLM_URL: e.url, NEXY_NETWORK_MODEL: 'net', ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; p.stdout.on('data', (d) => { log += d; }); p.stderr.on('data', (d) => { log += d; });
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 80; i++) { try { await fetch(base + '/api/v1/health'); return { p, base }; } catch { await new Promise((r) => setTimeout(r, 150)); } }
  p.kill(); throw new Error('server did not start\n' + log);
}
const as = (s, user, headers = {}) => async (method, pathq, body) => {
  const r = await fetch(s.base + pathq, { method, headers: { 'content-type': 'application/json', ...(user ? { 'x-nexy-user': user } : {}), 'x-nexy-keeps': 'yes', ...headers }, ...(body ? { body: JSON.stringify(body) } : {}) });
  return { status: r.status, body: await r.json() };
};
const MAKE = { name: 'brief', schedule: '0 8 * * *', prompt: 'coffee news', tz: 'Asia/Manila' };

test('each person has their own routines and memory; the ticket and model go with a run', { timeout: 60000 }, async () => {
  assert(fs.existsSync(ENTRY), 'build first: npm run build');
  const e = await engine(), s = await start(e);
  try {
    const a = as(s, 'u01', { 'x-nexy-lane': 'free', 'x-nexy-ticket': 'u01.1.free.t.m' }), b = as(s, 'u02');
    const made = await a('POST', '/api/v1/routines', MAKE);
    assert.equal(made.status, 200);
    const id = made.body.routine.id;
    assert.equal((await a('PATCH', '/api/v1/routines', { id, action: 'run', due: true })).body.run.reply, 'ran for u01');
    const run = e.seen.find((x) => x.path.endsWith('/run'));
    assert.deepEqual([run.user, run.ticket, run.body], ['u01', 'u01.1.free.t.m', { due: true, upstream_model: 'net+own1' }]);
    const paid = as(s, 'u01', { 'x-nexy-lane': 'paid', 'x-nexy-ticket': 'u01.1.paid.t.m' });
    await paid('PATCH', '/api/v1/routines', { id, action: 'run' });
    assert.deepEqual(e.seen.filter((x) => x.path.endsWith('/run')).at(-1).body, { upstream_model: 'net+boost+own1' }, 'a plan asks for the fast lane');

    // the other person sees none of it and can change none of it
    assert.deepEqual((await b('GET', '/api/v1/routines')).body.routines, []);
    assert.deepEqual((await b('GET', '/api/v1/memory')).body.items, []);
    assert.deepEqual((await b('GET', '/api/v1/memory?export=1')).body.sessions, []);
    for (const action of ['run', 'pause', 'resume']) assert.equal((await b('PATCH', '/api/v1/routines', { id, action })).status, 502, action);
    assert.equal((await b('DELETE', `/api/v1/routines?id=${id}`)).status, 502);
    assert.equal((await b('DELETE', '/api/v1/memory?all=1')).body.forgotten, 0);

    const list = (await a('GET', '/api/v1/routines')).body.routines;
    assert.equal(list.length, 1);
    assert.equal(list[0].lastResult, 'kept for u01');
    assert.equal((await a('GET', '/api/v1/memory')).body.items.length, 2);
    await a('POST', '/api/v1/routines', MAKE); await a('POST', '/api/v1/routines', MAKE);
    assert.match((await a('POST', '/api/v1/routines', MAKE)).body.error, /limit of 3 routines: delete one first/, 'the engine\'s limit in its words');
    assert.equal(e.seen.filter((x) => x.user === 'NOBODY' && x.path.startsWith('/api/')).length, 0, 'every call names its person');
  } finally { s.p.kill(); e.srv.close(); }
});

test('only on the gate\'s word: refused for a guest, with no word, with no person, and where no gate is trusted', { timeout: 60000 }, async () => {
  const e = await engine(), s = await start(e), open = await start(e, { NEXY_TRUST_GATE_USER: '' });
  try {
    const cases = { guest: as(s, 'gabc', { 'x-nexy-keeps': 'signin' }), 'no word': as(s, 'u01', { 'x-nexy-keeps': '' }), 'other word': as(s, 'u01', { 'x-nexy-keeps': '1' }),
      'no person': as(s, ''), 'odd name': as(s, '../u01'), 'no gate': as(open, 'u01') };
    for (const [name, who] of Object.entries(cases)) for (const [m, p, b] of [['GET', '/api/v1/routines'], ['POST', '/api/v1/routines', MAKE],
      ['PATCH', '/api/v1/routines', { id: '1', action: 'run' }], ['DELETE', '/api/v1/routines?id=1'], ['GET', '/api/v1/memory'], ['DELETE', '/api/v1/memory?all=1']])
      assert.equal((await who(m, p, b)).status, 403, `${name}: ${m} ${p}`);
    assert.equal((await as(s, 'u01')('GET', '/api/v1/voice/status')).status, 403, 'the machine\'s other features stay off');
    assert(!e.seen.some((x) => x.path.startsWith('/api/')), 'the engine was never asked');
  } finally { s.p.kill(); open.p.kill(); e.srv.close(); }
});

test('in the page: set, run, listed and remembered for an account; a guest is asked to make one', { timeout: 120000 }, async () => {
  const e = await engine(), s = await start(e), b = await chromium.launch();
  const visit = async (user, keeps) => {
    const page = await (await b.newContext({ extraHTTPHeaders: { 'x-nexy-user': user, ...(keeps ? { 'x-nexy-keeps': keeps } : {}) } })).newPage();
    const errs = []; page.on('pageerror', (x) => errs.push(String(x)));
    await page.goto(s.base + '/'); await page.locator('#input').waitFor({ timeout: 20000 });
    const say = async (text, expect) => {
      await page.fill('#input', text); await page.press('#input', 'Enter');
      await page.locator('#thread', { hasText: expect }).waitFor({ timeout: 20000 });
    };
    const nexy = async () => {
      await page.evaluate(() => document.querySelector('#settingsBtn')?.click());
      await page.locator('#setNav [data-sec="nexy"]').click(); await page.waitForTimeout(500);
      const t = await page.locator('#setBody').innerText(); await page.keyboard.press('Escape'); return t;
    };
    return { page, say, nexy, errs };
  };
  try {
    const v = await visit('u07', 'yes');
    await v.say('every weekday at 8am, give me coffee news', 'ran for u07');
    const thread = await v.page.locator('#thread').innerText();
    assert.match(thread, /even when Nexy is closed/); assert.match(thread, /Each run counts as one message/);
    assert.doesNotMatch(thread, /on this machine/);
    await v.say('show my routines', 'in your Nexy Cloud account');
    await v.say('what do you remember', 'What I remember');
    await v.say('remind me every day at 8 to count the stock', 'Start with when');
    assert.match(await v.nexy(), /Show routines/);
    assert.deepEqual(v.errs, []);

    const g = await visit('gabc', 'signin');
    await g.say('every weekday at 8am, give me coffee news', 'Routines need an account');
    await g.say('what do you remember', 'needs an account');
    await g.say('remind me every day at 8 to count the stock', 'Routines need an account');
    assert.match(await g.nexy(), /Needs an account/);
    assert.deepEqual(g.errs, []);

    const off = await visit('u08', '');
    await off.say('every weekday at 8am, give me coffee news', 'Routines need your own Nexy');
    assert(!e.seen.some((x) => x.path.startsWith('/api/') && x.user !== 'u07'), 'only the account\'s own engine calls');
  } finally { await b.close(); s.p.kill(); e.srv.close(); }
});
