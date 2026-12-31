// Nexy Teams on Nexy Cloud: projects are each person's own, only on the gate's word (x-nexy-teams), and the work is
// done one task at a time when the gate's clock asks (projects/step), on the person's plan. The engine is a stand-in
// with the "planner" and "teammate" packs; this file plays the clock.
// Run after `npm run build`: PLAYWRIGHT_MODULE=<path to playwright> node --test tests/cloud-teams.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

const ENTRY = path.join(__dirname, '..', 'dist', 'server', 'entry.mjs');
const PLAN = { title: 'Bakery launch', goals: [{ title: 'Open the bakery', milestones: [
  { title: 'Learn', tasks: [{ title: 'Study the rivals', owner: 'ai', role: 'Market researcher' }, { title: 'Name the bakery', owner: 'ai', role: 'Copywriter' }, { title: 'Sign the lease', owner: 'human', role: 'You' }] },
  { title: 'Tell', tasks: [{ title: 'Write the flyer', owner: 'ai', role: 'Copywriter' }] }] }] };

function engine() {
  const seen = [], say = { plan: '```json\n' + JSON.stringify(PLAN) + '\n```', fail: null, slow: 0, now: 0, most: 0 };
  const srv = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', async () => {
      const send = (status, body) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
      const bot = /^\/p\/(\w+)\/v1\/chat\/completions$/.exec(req.url)?.[1];
      if (!bot) return send(200, {});
      const b = JSON.parse(raw), ask = b.messages.at(-1).content;
      seen.push({ bot, user: req.headers['x-nexy-user'], ticket: req.headers['x-nexy-ticket'], keep: req.headers['x-nexy-keep'], model: b.upstream_model, ask, system: b.messages[0].content });
      say.now++; say.most = Math.max(say.most, say.now);
      if (say.slow) await new Promise((r) => setTimeout(r, say.slow));
      say.now--;
      if (say.fail) return send(say.fail[0], say.fail[1]);
      const content = bot === 'planner' ? say.plan : `Work on ${/Your task: "([^"]+)"/.exec(ask)?.[1]}.`;
      send(200, { choices: [{ message: { role: 'assistant', content }, finish_reason: 'stop' }] });
    });
  });
  return new Promise((r) => srv.listen(0, '127.0.0.1', () => r({ srv, seen, say, url: `http://127.0.0.1:${srv.address().port}` })));
}

async function start(e, env = {}) {
  const port = 20000 + Math.floor(Math.random() * 20000);
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'nexy-teams-'));
  const p = spawn(process.execPath, [ENTRY], { env: { ...process.env, NEXY_EVAL: '', NEXY_BOX_FEATURES: '', HOST: '127.0.0.1', PORT: String(port), NEXY_DATA_DIR: data,
    NEXY_INSECURE_TRUST_ON_TCP: '1', NEXY_PLACE: 'cloud', NEXY_STUDIOS: 'off', NEXY_TRUST_GATE_USER: '1', NEXY_ENGINES: 'nexy-engine', NEXY_DEFAULT_ENGINE: 'nexy-engine',
    NEXY_ENGINE_NEXY_ENGINE_URL: e.url + '/p/nexy', NEXY_ENGINE_NEXY_ENGINE_KEY: 'k', NEXY_LLM_URL: e.url, NEXY_NETWORK_MODEL: 'net', NEXY_TEAMS: '1', ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; p.stdout.on('data', (d) => { log += d; }); p.stderr.on('data', (d) => { log += d; });
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 80; i++) { try { await fetch(base + '/api/v1/health'); return { p, base, data }; } catch { await new Promise((r) => setTimeout(r, 150)); } }
  p.kill(); throw new Error('server did not start\n' + log);
}
const P = '/api/v1/projects';
const as = (s, user, word = 'yes', paid = true) => async (method, pathq, body) => {
  const r = await fetch(s.base + P + pathq, { method, headers: { 'content-type': 'application/json', ...(user ? { 'x-nexy-user': user } : {}), ...(word ? { 'x-nexy-teams': word } : {}),
    ...(paid ? { 'x-nexy-ticket': `${user}.1.paid.t.m`, 'x-nexy-lane': 'paid' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  return { status: r.status, body: await r.json().catch(() => null) };   // an address that is not a call gets the site's own 404 page
};
const tasks = (p) => p.goals.flatMap((g) => g.milestones.flatMap((m) => m.tasks));

test('a project is planned and worked through on the plan, step by step, and is its owner\'s alone', { timeout: 60000 }, async () => {
  assert(fs.existsSync(ENTRY), 'build first: npm run build');
  const e = await engine(), s = await start(e);
  try {
    const a = as(s, 'u01'), clock = as(s, 'u01', 'clock'), b = as(s, 'u02');
    const made = await a('POST', '', { objective: 'Open a bakery' });
    assert.equal(made.status, 200, JSON.stringify(made.body));
    const id = made.body.project.id;
    assert.deepEqual([e.seen[0].bot, e.seen[0].user, e.seen[0].ticket, e.seen[0].keep, e.seen[0].model], ['planner', 'u01', 'u01.1.paid.t.m', 'no', 'net+boost']);
    assert.deepEqual((await clock('POST', '/step', {})).body, { ran: false, more: false }, 'nothing starts by itself');
    assert.equal((await a('POST', `/${id}/autopilot`, { action: 'start', skip: [] })).body.project.autopilot.state, 'running');

    e.say.slow = 300;
    const two = await Promise.all([clock('POST', '/step', {}), clock('POST', '/step', {}), clock('POST', '/step', {})]);
    assert.equal(two.filter((x) => x.body.ran).length, 2, 'the two tasks of the first milestone, at once');
    assert.deepEqual(two.find((x) => !x.body.ran).body, { ran: false, more: true, wait: 15 });
    assert.equal(e.say.most, 2);
    assert.equal((await clock('POST', '/step', {})).body.ran, true);
    assert.deepEqual((await clock('POST', '/step', {})).body, { ran: false, more: false });
    const p = (await a('GET', `/${id}`)).body.project;
    assert.equal(p.autopilot.state, 'done');
    assert.deepEqual(tasks(p).map((t) => [t.status, t.review ?? '']), [['done', 'pending'], ['done', 'pending'], ['todo', ''], ['done', 'pending']]);
    const flyer = e.seen.find((x) => /Your task: "Write the flyer"/.test(x.ask));
    assert.match(flyer.ask, /Work on Study the rivals\./); assert.match(flyer.system, /You are the Copywriter/);
    assert(e.seen.every((x) => x.user === 'u01' && x.keep === 'no' && x.model === 'net+boost'));

    // sent back with a note, done again by hand
    const t = tasks(p)[0].id;
    assert.equal((await a('POST', `/${id}/review`, { taskId: t, verdict: 'redo', note: 'Add prices' })).status, 200);
    assert.equal((await a('POST', `/${id}/run`, { taskId: t })).body.task.result, 'Work on Study the rivals.');
    assert.match(e.seen.at(-1).ask, /Add prices/);
    assert.equal((await a('POST', `/${id}/run`, { taskId: tasks(p)[2].id })).status, 409, 'the person\'s own task is not run');

    // nobody else's
    assert.deepEqual((await b('GET', '')).body.projects, []);
    for (const [m, q, body] of [['GET', `/${id}`], ['PUT', `/${id}`, { title: 'x' }], ['DELETE', `/${id}`], ['POST', `/${id}/run`, { taskId: t }], ['POST', `/${id}/autopilot`, { action: 'start' }],
      ['PATCH', `/${id}/tasks/${t}`, { status: 'todo' }], ['POST', `/${id}/tasks`, { title: 'x' }], ['GET', '/..%2f..%2fx'], ['GET', `/../${'a'.repeat(32)}`]])
      assert.equal((await b(m, q, body)).status, 404, `${m} ${q}`);
    assert.equal((await a('PUT', `/${id}`, { title: 'My bakery', goals: [] })).body.project.goals.length, 1, 'a rename changes the name only');
    assert.deepEqual((await a('GET', '')).body.projects.map((x) => [x.title, x.taskCount, x.doneCount]), [['My bakery', 4, 3]]);
    assert.equal((await a('DELETE', `/${id}`)).status, 200);
    assert.deepEqual((await a('GET', '')).body.projects, []);
  } finally { s.p.kill(); e.srv.close(); }
});

test('busy waits and goes on; used up stops the team and says so; a plan nobody can read is an error, not a made-up plan', { timeout: 60000 }, async () => {
  const e = await engine(), s = await start(e);
  try {
    const a = as(s, 'u01'), clock = as(s, 'u01', 'clock');
    const id = (await a('POST', '', { objective: 'Open a bakery' })).body.project.id;
    await a('POST', `/${id}/autopilot`, { action: 'start' });
    e.say.fail = [503, { error: 'busy: no engine free, try again shortly' }];
    assert.deepEqual((await clock('POST', '/step', {})).body, { ran: true, more: true, wait: 60 });
    let p = (await a('GET', `/${id}`)).body.project;
    assert.deepEqual([p.autopilot.state, tasks(p)[0].status, tasks(p)[0].tries], ['running', 'todo', 1]);
    assert.equal((await clock('POST', '/step', { halt: 'Your Premium allowance is used up.' })).status, 200);
    p = (await a('GET', `/${id}`)).body.project;
    assert.deepEqual([p.autopilot.state, p.autopilot.error], ['stopped', 'Your Premium allowance is used up.']);
    e.say.fail = [500, { error: 'model said {"secret":"http://10.0.0.1"}' }];
    const bad = await a('POST', `/${id}/run`, { taskId: tasks(p)[0].id });
    assert.equal(bad.status, 502); assert.equal(bad.body.error, 'the work did not finish');
    e.say.fail = null; e.say.plan = 'I would love to help you plan!';
    const no = await a('POST', '', { objective: 'x' });
    assert.deepEqual([no.status, no.body.error], [502, 'the plan came back unusable']);
    assert.equal((await a('GET', '')).body.projects.length, 1);
  } finally { s.p.kill(); e.srv.close(); }
});

test('only on the gate\'s word, a step only on the clock\'s, a run only with a ticket, off without the switch', { timeout: 60000 }, async () => {
  const e = await engine(), s = await start(e), off = await start(e, { NEXY_TEAMS: '0' }), open = await start(e, { NEXY_TRUST_GATE_USER: '' });
  try {
    const cases = { 'no word': as(s, 'u01', ''), 'no plan': as(s, 'u01', 'plan'), 'other word': as(s, 'u01', '1'), 'no person': as(s, ''), 'clock elsewhere': as(s, 'u01', 'clock'), 'switched off': as(off, 'u01'), 'no gate': as(open, 'u01') };
    for (const [name, who] of Object.entries(cases)) for (const [m, q, b] of [['GET', ''], ['POST', '', { objective: 'x' }], ['GET', '/' + 'a'.repeat(32)]])
      assert.equal((await who(m, q, b)).status, 403, `${name}: ${m} ${q}`);
    assert.equal((await as(s, 'u01', 'yes')('POST', '/step', {})).status, 403, 'a person cannot play the clock');
    assert.equal((await as(s, 'u01', 'yes', false)('POST', '', { objective: 'x' })).status, 403, 'no ticket, no plan made');
    assert.equal((await as(s, 'u01', 'clock', false)('POST', '/step', {})).status, 403);
    assert.equal(e.seen.length, 0, 'the engine was never asked');
  } finally { s.p.kill(); off.p.kill(); open.p.kill(); e.srv.close(); }
});

test('in the page: a project planned, worked through and shown as it goes; without a plan it is said to be Premium', { timeout: 120000 }, async () => {
  const e = await engine(), s = await start(e), b = await chromium.launch();
  const visit = async (user, word) => {
    const page = await (await b.newContext({ extraHTTPHeaders: { 'x-nexy-user': user, 'x-nexy-teams': word, 'x-nexy-ticket': `${user}.1.paid.t.m`, 'x-nexy-lane': 'paid' } })).newPage();
    const errs = [], calls = []; page.on('pageerror', (x) => errs.push(String(x))); page.on('request', (r) => calls.push(new URL(r.url()).pathname));
    await page.goto(s.base + '/'); await page.locator('#input').waitFor({ timeout: 20000 });
    const team = async () => {
      await page.evaluate(() => document.querySelector('#settingsBtn')?.click());
      await page.locator('#setNav [data-sec="team"]').click(); await page.waitForTimeout(400);
      const t = await page.locator('#setBody').innerText(); await page.keyboard.press('Escape'); return t;
    };
    return { page, errs, calls, team };
  };
  let ticking = true;
  try {
    const clock = as(s, 'u01', 'clock');
    const loop = (async () => { while (ticking) { await clock('POST', '/step', {}).catch(() => {}); await new Promise((r) => setTimeout(r, 400)); } })();
    const v = await visit('u01', 'yes');
    await v.page.fill('#input', 'start a project to open a bakery in Lisbon'); await v.page.press('#input', 'Enter');
    await v.page.locator('#thread', { hasText: 'Work on Write the flyer.' }).waitFor({ timeout: 60000 });
    await v.page.locator('#thread', { hasText: 'Everything Nexy can do is done' }).waitFor({ timeout: 20000 });
    const all = await v.page.locator('body').innerText();
    assert.match(all, /Bakery launch/);
    assert.doesNotMatch(all, /Own Startup|on this machine|on device|datacentre|Own ?1\b/);
    assert.doesNotMatch(await v.team(), /Own Startup|this machine|nothing is paid/);
    assert(!v.calls.some((c) => c.startsWith('/api/apps/')), 'no studio of an Own1 is asked: ' + v.calls.filter((c) => c.startsWith('/api/apps/')).join(' '));
    await v.page.reload(); await v.page.locator('#projList .proj', { hasText: 'Bakery launch' }).waitFor({ timeout: 20000 });
    assert.deepEqual(v.errs, []);
    ticking = false; await loop;

    const n = e.seen.length, w = await visit('u02', 'plan');
    await w.page.fill('#input', 'start a project to open a bakery in Lisbon'); await w.page.press('#input', 'Enter');
    await w.page.locator('#thread', { hasText: 'comes with Premium' }).waitFor({ timeout: 20000 });
    assert.equal(await w.page.locator('#thread a[href="/_auth/plans"]').count(), 1);
    assert.match(await w.team(), /Teams come with Premium/);
    assert.equal(await w.page.locator('#newProject').isVisible(), false);
    assert.equal(e.seen.slice(n).filter((x) => x.bot !== 'nexy').length, 0);
    assert.deepEqual(w.errs, []);
  } finally { ticking = false; await b.close(); s.p.kill(); e.srv.close(); }
});
