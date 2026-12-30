// Building on Nexy Cloud: the engine's builder writes one page in the asking account's own engine.
// The page offers it only where the place says so (NEXY_BUILDS=1); the ask goes to the builder under the
// account's own name with the gate's ticket for that ask; two people build at once, one person one at a
// time; the page that comes back is shown and named as built on Nexy Cloud. With building off, the ask is
// answered by the page and reported to the gate by name. The engine is a stand-in.
// Run after `npm run build`: PLAYWRIGHT_MODULE=<path to playwright> node --test tests/cloud-build.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

const ENTRY = path.join(__dirname, '..', 'dist', 'server', 'entry.mjs');
const KEY = 'stand-in-key';
const TICKET = 'u01.9999999999.paid.abcdefghijkl.0123456789abcdef';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PAGE = '<!doctype html><html><head><title>Bean There Coffee</title><style>body{background:#fff;color:#222;font-family:sans-serif}h1{font-size:2em}</style></head><body><h1>Bean There Coffee</h1><p>A small coffee shop with good coffee, fresh pastries and a quiet corner to read in. Come by for a flat white, an espresso or a filter coffee, and stay as long as you like.</p><p>[Your address] · [Opening hours]</p><button onclick="this.textContent=\'See you soon\'">Say hello</button></body></html>';

function engine() {
  const s = { asks: [], sessions: new Map(), delay: 300 };
  const srv = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', async () => {
      res.setHeader('content-type', 'application/json');
      if (req.headers.authorization !== `Bearer ${KEY}`) { res.statusCode = 401; return res.end('{"error":"wrong key"}'); }
      const m = /^\/p\/builder\/api\/sessions\/([^/]+)\/messages/.exec(req.url);
      if (m) {
        const html = s.sessions.get(decodeURIComponent(m[1]));
        return res.end(JSON.stringify({ data: html == null ? [] : [{ role: 'tool', tool_name: 'write_file', content: JSON.stringify({ args: { path: 'index.html', content: html }, result: 'wrote index.html' }) }] }));
      }
      if (req.url === '/p/builder/v1/chat/completions') {
        s.asks.push({ user: req.headers['x-nexy-user'], ticket: req.headers['x-nexy-ticket'] || null, session: req.headers['x-session-id'], model: JSON.parse(body).upstream_model || null, prompt: String(JSON.parse(body).messages?.[0]?.content || '') });
        s.sessions.set(req.headers['x-session-id'], s.page || PAGE);
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        await sleep(s.delay);
        res.write(': tool write_file\n\n');
        res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'I built it.' }, finish_reason: null }] })}\n\n`);
        res.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`);
        return res.end();
      }
      s.other = (s.other || 0) + 1;
      res.statusCode = 404; res.end('{}');
    });
  });
  return new Promise((ok) => srv.listen(0, '127.0.0.1', () => { s.url = `http://127.0.0.1:${srv.address().port}`; s.close = () => srv.close(); ok(s); }));
}

async function start(env) {
  const port = 20000 + Math.floor(Math.random() * 20000);
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'nexy-cloudbuild-'));
  const p = spawn(process.execPath, [ENTRY], { env: { ...process.env, HOST: '127.0.0.1', PORT: String(port), NEXY_DATA_DIR: data, NEXY_INSECURE_TRUST_ON_TCP: '1',
    NEXY_TRUST_GATE_USER: '1', NEXY_PLACE: 'cloud', NEXY_SCREEN: 'none', NEXY_STUDIOS: 'off', NEXY_ENGINES: 'nexy-engine', NEXY_DEFAULT_ENGINE: 'nexy-engine', NEXY_ENGINE_NEXY_ENGINE_KEY: KEY, NEXY_NETWORK_MODEL: 'qwen3-1.7b', ...env }, stdio: 'ignore' });
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 80; i++) {
    try { await fetch(base + '/api/v1/health'); return { base, stop: () => { p.kill(); fs.rmSync(data, { recursive: true, force: true }); } }; }
    catch { await sleep(150); }
  }
  p.kill(); throw new Error('server did not start');
}
const as = (user, extra = {}) => ({ 'content-type': 'application/json', 'x-nexy-user': user, ...extra });

let e, b;
test.before(async () => { assert(fs.existsSync(ENTRY), 'build first: npm run build'); e = await engine(); b = await chromium.launch(); });
test.after(async () => { await b?.close(); e?.close(); });

test('a build on Nexy Cloud runs in the asking account\'s own engine with the gate\'s ticket, and is shown', { timeout: 120000 }, async () => {
  const s = await start({ NEXY_BUILDS: '1', NEXY_ENGINE_NEXY_ENGINE_URL: e.url + '/p/nexy' });
  try {
    const ctx = await b.newContext({ extraHTTPHeaders: { 'x-nexy-user': 'u01', 'x-nexy-ticket': TICKET } });
    const page = await ctx.newPage();
    const errors = []; page.on('pageerror', (x) => errors.push(x.message));
    // as on the live site: the gate keeps the across-your-devices route out (403), and the page must not ask it
    const swarm = []; await page.route('**/api/v1/swarm**', (r) => { swarm.push(r.request().method()); r.fulfill({ status: 403, contentType: 'application/json', body: '{"error":"not here"}' }); });
    await page.goto(s.base + '/');
    await page.locator('#input').waitFor({ timeout: 20000 });
    assert.match(await page.locator('html').getAttribute('data-apps'), /\bbuilder\b/);
    e.asks = []; e.other = 0;
    await page.locator('#input').fill('Build me a landing page for a coffee shop called Bean There Coffee');
    await page.locator('#input').press('Enter');
    await page.getByText(/Built on Nexy Cloud in \d+s/).waitFor({ timeout: 60000 });
    assert.equal(e.asks.length, 1, 'one ask of the builder');
    assert.deepEqual([e.asks[0].user, e.asks[0].ticket], ['u01', TICKET], 'under the account\'s own name, with the ticket untouched');
    assert.equal(e.asks[0].model, 'qwen3-1.7b+boost', 'and the model network is asked for its paid lane by name');
    assert.equal(e.other, 0, 'no health call that would start an engine for nobody');
    assert.deepEqual(swarm, [], 'the across-your-devices route is never asked on Nexy Cloud');
    assert.equal(await page.locator('.swarm').count(), 0);
    const all = (await page.locator('#thread .msg.ai .bub').allInnerTexts()).join('\n');
    assert.doesNotMatch(all, /this computer|Own ?1|undefined/i, all);
    assert.deepEqual(errors, []);
    await ctx.close();
  } finally { s.stop(); }
});

const DIAGRAM = '<!doctype html><html><head><title>Elephant life</title></head><body><h1>The life of an elephant</h1><svg viewBox="0 0 600 120" width="100%"><rect x="10" y="30" width="160" height="60" fill="#dfe"/><text x="30" y="65">Calf</text><line x1="170" y1="60" x2="220" y2="60" stroke="#333"/><rect x="220" y="30" width="160" height="60" fill="#dfe"/><text x="240" y="65">Juvenile elephant</text><line x1="380" y1="60" x2="430" y2="60" stroke="#333"/><rect x="430" y="30" width="160" height="60" fill="#dfe"/><text x="450" y="65">Adult</text></svg><p>Read left to right.</p></body></html>';

test('a diagram on Nexy Cloud is drawn by the builder as one page, asked for as a diagram, and never refused with another place named', { timeout: 120000 }, async () => {
  const s = await start({ NEXY_BUILDS: '1', NEXY_ENGINE_NEXY_ENGINE_URL: e.url + '/p/nexy' });
  try {
    const ctx = await b.newContext({ extraHTTPHeaders: { 'x-nexy-user': 'u01', 'x-nexy-ticket': TICKET } });
    const page = await ctx.newPage();
    const errors = []; page.on('pageerror', (x) => errors.push(x.message));
    const told = []; page.on('request', (r) => { if (new URL(r.url()).pathname === '/_auth/ux') told.push(r.postData()); });
    await page.goto(s.base + '/');
    await page.locator('#input').waitFor({ timeout: 20000 });
    e.asks = []; e.page = DIAGRAM;
    await page.locator('#input').fill('design a diagram of elephant life');
    await page.locator('#input').press('Enter');
    await page.getByText(/Drawn on Nexy Cloud in \d+s/).waitFor({ timeout: 60000 });
    assert.equal(e.asks.length, 1, 'one ask of the builder');
    assert.match(e.asks[0].prompt, /^design a diagram of elephant life\./);
    assert.match(e.asks[0].prompt, /ONE diagram[\s\S]*inline <svg>/, 'asked for as a drawing');
    assert.doesNotMatch(e.asks[0].prompt, /testimonials|\[Your address\]/, 'not as a website');
    assert.deepEqual([e.asks[0].user, e.asks[0].ticket], ['u01', TICKET]);
    const all = (await page.locator('#thread .msg.ai .bub').allInnerTexts()).join('\n');
    assert.doesNotMatch(all, /isn't available|this computer|Own ?1|GPU|undefined/i, all);
    assert.deepEqual(told, [], 'nothing was "asked and not offered"');
    assert.deepEqual(errors, []);
    // a page with no drawing in it is not passed off as a diagram: shown as paid for, and said plainly
    e.asks = []; e.page = undefined;
    await page.locator('#input').fill('draw a flowchart of how coffee is made');
    await page.locator('#input').press('Enter');
    await page.getByText(/it may not work fully: it drew no diagram with labels/).waitFor({ timeout: 60000 });
    assert.equal(e.asks.length, 1, 'tried once: the plan paid for it');
    await ctx.close();
  } finally { e.page = undefined; s.stop(); }
});

test('a paid build is tried once: a version that does not pass is shown and said plainly, not built again', { timeout: 120000 }, async () => {
  const s = await start({ NEXY_BUILDS: '1', NEXY_ENGINE_NEXY_ENGINE_URL: e.url + '/p/nexy' });
  try {
    const ctx = await b.newContext({ extraHTTPHeaders: { 'x-nexy-user': 'u04', 'x-nexy-ticket': TICKET } });
    const page = await ctx.newPage();
    await page.goto(s.base + '/');
    await page.locator('#input').waitFor({ timeout: 20000 });
    e.asks = []; e.page = '<!doctype html><html><body><h1>Bean There Coffee</h1></body></html>';
    await page.locator('#input').fill('Build me a landing page for a coffee shop called Bean There Coffee');
    await page.locator('#input').press('Enter');
    await page.getByText(/it may not work fully/).waitFor({ timeout: 60000 });
    await sleep(2500);
    assert.equal(e.asks.length, 1, 'one paid ask, no second try on its own');
    assert.match((await page.locator('#thread .msg.ai .bub').allInnerTexts()).join('\n'), /uses your plan/);
    await ctx.close();
  } finally { e.page = null; s.stop(); }
});

test('an account without Premium: the reason and the way to the plans in the chat, no "did not work" pane over it on a phone', { timeout: 60000 }, async () => {
  const s = await start({ NEXY_BUILDS: '1', NEXY_ENGINE_NEXY_ENGINE_URL: e.url + '/p/nexy' });
  try {
    const ctx = await b.newContext({ extraHTTPHeaders: { 'x-nexy-user': 'u05', 'x-nexy-ticket': TICKET }, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const page = await ctx.newPage();
    await page.goto(s.base + '/');
    await page.locator('#input').waitFor({ timeout: 20000 });
    await page.route('**/api/v1/build', (r) => r.request().method() === 'POST'
      ? r.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ error: 'Building websites and games comes with Premium, which is opening soon.', plans: false }) }) : r.continue());
    e.asks = [];
    await page.locator('#input').fill('Build me a landing page for a coffee shop called Bean There Coffee');
    await page.locator('#input').press('Enter');
    await page.getByText('Building websites and games comes with Premium').waitFor({ timeout: 20000 });
    await sleep(800);
    assert.equal(await page.locator('#thread a', { hasText: 'See plans' }).last().getAttribute('href'), '/_auth/plans');
    assert.equal(await page.evaluate(() => document.body.classList.contains('canvas-open')), false, 'no work pane left open');
    assert.equal(await page.locator('#input').isVisible(), true, 'the chat is what shows');
    assert.equal(await page.getByText('It did not work this time').count(), 0);
    assert.equal(e.asks.length, 0, 'the builder was never asked');
    await ctx.close();
  } finally { s.stop(); }
});

test('a seat that ended is said as that, and "Try again" still works after the page is loaded again', { timeout: 120000 }, async () => {
  const s = await start({ NEXY_BUILDS: '1', NEXY_ENGINE_NEXY_ENGINE_URL: e.url + '/p/nexy' });
  try {
    const ctx = await b.newContext({ extraHTTPHeaders: { 'x-nexy-user': 'u03', 'x-nexy-ticket': TICKET } });
    const page = await ctx.newPage();
    await page.goto(s.base + '/');
    await page.locator('#input').waitFor({ timeout: 20000 });
    // the gate's sign-in page where the build's answer was expected
    await page.route('**/api/v1/build', (r) => r.request().method() === 'POST'
      ? r.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><html><body><form action="/_auth/login">Sign in</form></body></html>' }) : r.continue());
    await page.locator('#input').fill('Build me a landing page for a coffee shop called Bean There Coffee');
    await page.locator('#input').press('Enter');
    await page.getByText('You were signed out. Sign in, then ask again.').first().waitFor({ timeout: 20000 });
    let all = (await page.locator('#thread .msg.ai .bub').allInnerTexts()).join('\n');
    assert.doesNotMatch(all, /Unexpected token|not valid JSON|did not finish/i, all);
    assert.equal(await page.locator('#thread [data-retry]').count(), 0, 'nothing to press that would only repeat it');
    // a build that really failed keeps its Try again, and the button still works after a reload
    await page.unroute('**/api/v1/build');
    await page.route('**/api/v1/build', (r) => r.request().method() === 'POST' ? r.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"boom"}' }) : r.continue());
    await page.locator('#input').fill('Build me a landing page for a coffee shop called Bean There Coffee');
    await page.locator('#input').press('Enter');
    await page.locator('#thread [data-retry]').first().waitFor({ timeout: 30000 });
    await sleep(1500);
    await page.unroute('**/api/v1/build');
    await page.reload();
    await page.locator('#thread [data-retry]').first().waitFor({ timeout: 30000 });
    e.asks = [];
    await page.locator('#thread [data-retry]').first().click();
    await page.getByText(/Built on Nexy Cloud in \d+s/).waitFor({ timeout: 60000 });
    assert.equal(e.asks.length, 1, 'the restored button asked again');
    // the round Retry beside a message works on a chat brought back too (it did nothing there, 6 Dec 2026)
    await sleep(1500);
    await page.reload();
    const round = page.locator('#thread .msg.me .macts [data-a="retry"]').last();
    await round.waitFor({ timeout: 30000 });
    assert.equal(await round.isDisabled(), false, 'not greyed out as "from an earlier visit"');
    e.asks = [];
    await round.click();
    await page.getByText(/Built on Nexy Cloud in \d+s/).nth(1).waitFor({ timeout: 60000 });
    assert.equal(e.asks.length, 1, 'the round Retry asked again');
    await ctx.close();
  } finally { s.stop(); }
});

test('one build at a time for one person; two people at once; someone else\'s build is not theirs to read', { timeout: 60000 }, async () => {
  const s = await start({ NEXY_BUILDS: '1', NEXY_ENGINE_NEXY_ENGINE_URL: e.url + '/p/nexy' });
  try {
    e.asks = []; e.delay = 2500;
    const post = (user) => fetch(s.base + '/api/v1/build', { method: 'POST', headers: as(user, { 'x-nexy-ticket': TICKET }), body: JSON.stringify({ brief: 'a landing page for a coffee shop' }) });
    const a = await post('u01'); const ja = await a.json();
    assert.equal(a.status, 200, JSON.stringify(ja));
    const again = await post('u01');
    assert.equal(again.status, 429);
    assert.match((await again.json()).error, /One build at a time/);
    const other = await post('u02');
    assert.equal(other.status, 200, 'another person is not held up');
    const theirs = await fetch(s.base + `/api/v1/build?id=${ja.id}`, { headers: as('u02') });
    assert.equal(theirs.status, 404, 'a build is its owner\'s');
    await sleep(3200);
    assert.deepEqual(e.asks.map((x) => x.user).sort(), ['u01', 'u02']);
  } finally { e.delay = 300; s.stop(); }
});

test('with building off the page answers the ask itself and tells the gate by name; no ticket goes on without the trusted gate', { timeout: 60000 }, async () => {
  let s = await start({ NEXY_ENGINE_NEXY_ENGINE_URL: e.url + '/p/nexy' });
  try {
    const ctx = await b.newContext({ extraHTTPHeaders: { 'x-nexy-user': 'u01' } });
    const page = await ctx.newPage();
    const told = []; page.on('request', (r) => { if (new URL(r.url()).pathname === '/_auth/ux') told.push(JSON.parse(r.postData() || '{}')); });
    await page.goto(s.base + '/');
    await page.locator('#input').waitFor({ timeout: 20000 });
    assert.doesNotMatch(await page.locator('html').getAttribute('data-apps') || '', /\bbuilder\b/);
    await page.locator('#input').fill('Build me a landing page for a coffee shop');
    await page.locator('#input').press('Enter');
    await page.getByText(/Building websites and apps isn't available in Nexy Cloud yet\./).waitFor({ timeout: 15000 });
    await sleep(300);
    assert.deepEqual(told, [{ e: 'asked_build', p: 'chat' }]);
    const r = await fetch(s.base + '/api/v1/build', { method: 'POST', headers: as('u01'), body: JSON.stringify({ brief: 'a page' }) });
    assert.equal(r.status, 404);
    await ctx.close();
  } finally { s.stop(); }
});
