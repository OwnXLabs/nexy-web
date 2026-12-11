// Nexy Cloud in the page: nothing about credits or buying; Settings has Manage account; the free daily limit's
// refusal is shown in the chat as it is, with no button and no retry. A turn the gate put in the paid lane (off
// today) asks the engine for cloud boost and carries the gate's ticket. Stand-in engine; the gate's refusal is
// stood in by the test.
// Run after `npm run build`: PLAYWRIGHT_MODULE=<path to playwright> node --test tests/cloud-lanes.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

const ENTRY = path.join(__dirname, '..', 'dist', 'server', 'entry.mjs');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function engine() {
  const asked = [];
  const srv = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      res.setHeader('content-type', 'application/json');
      if (!req.url.startsWith('/v1/chat/completions')) return res.end('{"data":[]}');
      const b = JSON.parse(body || '{}');
      if (b.stream) asked.push({ ...b, ticket: req.headers['x-nexy-ticket'] });
      if (!b.stream) return res.end(JSON.stringify({ choices: [{ message: { content: 'A title' }, finish_reason: 'stop' }] }));
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'hello there' }, finish_reason: 'stop' }], nexy: { tools: [] } })}\n\n`);
      res.end('data: [DONE]\n\n');
    });
  });
  return new Promise((r) => srv.listen(0, '127.0.0.1', () => r({ srv, asked, url: `http://127.0.0.1:${srv.address().port}` })));
}

async function start(env) {
  const port = 20000 + Math.floor(Math.random() * 20000);
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'nexy-lanes-'));
  const p = spawn(process.execPath, [ENTRY], { env: { ...process.env, HOST: '127.0.0.1', PORT: String(port), NEXY_DATA_DIR: data, NEXY_INSECURE_TRUST_ON_TCP: '1', ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; p.stdout.on('data', (d) => { log += d; }); p.stderr.on('data', (d) => { log += d; });
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 80; i++) { try { await fetch(base + '/api/v1/health'); return { p, base }; } catch { await sleep(150); } }
  p.kill(); throw new Error('server did not start\n' + log);
}

test('Nexy Cloud: no credits UI, Manage account, the free limit, and the paid lane', { timeout: 180000 }, async () => {
  assert(fs.existsSync(ENTRY), 'build first: npm run build');
  const e = await engine();
  const s = await start({
    NEXY_PLACE: 'cloud', NEXY_STUDIOS: 'off', NEXY_TRUST_GATE_USER: '1', NEXY_ENGINES: 'nexy-engine', NEXY_DEFAULT_ENGINE: 'nexy-engine',
    NEXY_ENGINE_NEXY_ENGINE_URL: e.url, NEXY_ENGINE_NEXY_ENGINE_KEY: 'k', NEXY_LLM_URL: e.url, NEXY_NETWORK_MODEL: 'qwen3-1.7b',
  });
  const b = await chromium.launch();
  const open = async (headers = {}, capped = false) => {
    const ctx = await b.newContext({ extraHTTPHeaders: { 'x-nexy-user': 't01', ...headers } });
    const page = await ctx.newPage();
    const errors = []; page.on('pageerror', (x) => errors.push(x.message));
    let chats = 0;
    if (capped) await page.route('**/api/v1/chat', (r) => {
      if (r.request().method() !== 'POST') return r.continue();
      chats++;
      return r.fulfill({ status: 429, json: { error: "You've used today's free messages. They come back at midnight UTC.", free_cap: true, cap: 50 } });
    });
    await page.goto(s.base + '/');
    await page.locator('#input').waitFor({ timeout: 20000 });
    return { page, ctx, errors, chats: () => chats };
  };
  try {
    let { page, ctx, errors, chats } = await open({}, true);
    const words = /gpu credits|top up|buy credits|balance/i;
    assert(!words.test(await page.locator('body').innerText()), 'nothing about credits on the page');
    assert.equal(await page.locator('#credits, [data-topup]').count(), 0);
    // the free limit: its words, the plans and the next step up; asked once
    await page.locator('#input').fill('one more question');
    await page.locator('#input').press('Enter');
    await page.locator('[data-free-cap]').filter({ hasText: "You've used today's free messages" }).waitFor({ timeout: 20000 });
    // the next step up instead of greyed-out buttons: GPU credits from OpenX Network, Premium not open to buy
    assert.equal(await page.locator('[data-free-cap] button').count(), 0, 'nothing greyed out to press');
    assert.equal(await page.locator('[data-free-cap] a', { hasText: 'GPU credits from OpenX Network' }).count(), 1);
    await sleep(1500);
    assert.equal(chats(), 1, 'the refusal is not retried');
    // Settings, Nexy Cloud: Manage account, nothing about credits
    // the profile menu: Billing & usage and Plans (Nexy Cloud only)
    assert.equal(await page.locator('#pmUsage').getAttribute('href'), '/_auth/usage');
    assert.equal(await page.locator('#pmPlans').getAttribute('href'), '/_auth/plans');
    await page.evaluate(() => { document.querySelector('#settingsBtn')?.click(); });
    await page.locator('#setNav [data-sec="cloud"]').click();
    await page.locator('#setBody').getByText('Manage account').waitFor();
    assert.equal(await page.locator('#setBody a', { hasText: 'Manage account' }).getAttribute('href'), '/_auth/account');
    assert.equal(await page.locator('#setBody a', { hasText: 'Billing & usage' }).getAttribute('href'), '/_auth/usage');
    assert.equal(await page.locator('#setBody a', { hasText: 'See plans' }).getAttribute('href'), '/_auth/plans');
    const text = await page.locator('#setBody').innerText();
    assert(!/top up|buy credits|wallet address|ethereum|web3|crypto/i.test(text), text);
    assert.deepEqual(errors, []);
    await ctx.close();

    // the paid lane (when a paid gateway is set up): cloud boost first, and the gate's ticket goes to the engine
    ({ page, ctx, errors } = await open({ 'x-nexy-lane': 'paid', 'x-nexy-ticket': 't01.1795.paid.Sig' }));
    await page.locator('#input').fill('a paid question');
    await page.locator('#input').press('Enter');
    await page.getByText('hello there').waitFor({ timeout: 20000 });
    assert.equal(e.asked.at(-1).upstream_model, 'qwen3-1.7b+boost+own1');
    assert.equal(e.asked.at(-1).ticket, 't01.1795.paid.Sig');
    await ctx.close();
  } finally { await b.close(); s.p.kill(); e.srv.close(); }
});

// On a phone the way to Premium is on the chat screen itself, and the account button says who is signed in.
test('Nexy Cloud on a phone: Premium one tap from the chat, Plans in the account menu, "Your account" or "Guest", never "Owner"', { timeout: 120000 }, async () => {
  assert(fs.existsSync(ENTRY), 'build first: npm run build');
  const e = await engine();
  const s = await start({
    NEXY_PLACE: 'cloud', NEXY_STUDIOS: 'off', NEXY_TRUST_GATE_USER: '1', NEXY_ENGINES: 'nexy-engine', NEXY_DEFAULT_ENGINE: 'nexy-engine',
    NEXY_ENGINE_NEXY_ENGINE_URL: e.url, NEXY_ENGINE_NEXY_ENGINE_KEY: 'k', NEXY_LLM_URL: e.url, NEXY_NETWORK_MODEL: 'qwen3-1.7b',
  });
  const b = await chromium.launch();
  const open = async (guest) => {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, extraHTTPHeaders: { 'x-nexy-user': guest ? 'g01' : 't01' } });
    const page = await ctx.newPage();
    const errors = []; page.on('pageerror', (x) => errors.push(x.message));
    const free = { used: 3, cap: guest ? 10 : 50, reset_at: Date.now() + 3600e3, ...(guest ? { signed_cap: 50 } : {}) };
    await page.route('**/_auth/me', (r) => r.fulfill({ json: { free, credits: { balance: 0, welcome: 0, fast: false, purchases: true } } }));
    await page.route('**/_auth/status', (r) => r.fulfill({ json: { guest, signed_in: !guest } }));
    await page.goto(s.base + '/');
    await page.locator('#input').waitFor({ timeout: 20000 });
    return { page, ctx, errors };
  };
  const onScreen = async (page, sel) => {
    const box = await page.locator(sel).boundingBox();
    assert(box && box.x >= 0 && box.y >= 0 && box.x + box.width <= 390 && box.y + box.height <= 844, `${sel} is on the screen: ${JSON.stringify(box)}`);
    assert(box.height >= 24, `${sel} is tall enough to tap: ${box.height}`);
  };
  try {
    // an account: the line under the composer goes to the plans
    let { page, ctx, errors } = await open(false);
    // notes never sit on the message box: the first-visit note, then the Work button's on an empty chat, which replaces it
    // the note follows the box as it grows (the plan line arrives after the page): settled within a moment, not a frame
    const clear = async (sel) => {
      let n, c;
      for (let i = 0; i < 20; i++) {
        if (!(await page.locator(sel).count())) return;   // the first-visit note is gone after a few seconds
        [n, c] = [await page.locator(sel).boundingBox(), await page.locator('.composer').boundingBox()];
        if (n && c && n.y + n.height <= c.y) return;
        await sleep(100);
      }
      assert.fail(`${sel} ends above the message box: ${JSON.stringify(n)} / ${JSON.stringify(c)}`);
    };
    await page.locator('.composer #usage a.ulink').waitFor({ timeout: 20000 });
    if (await page.locator('.welcome-toast').count()) await clear('.welcome-toast');
    await page.locator('#mWork').tap();
    await page.locator('#toast.show').waitFor({ timeout: 5000 });
    assert.match(await page.locator('#toast').innerText(), /Nothing here yet/);
    assert.equal(await page.locator('#toast.show').count(), 1); await clear('#toast');
    assert.equal(await page.locator('.welcome-toast').count(), 0, 'one note at a time');
    const link = page.locator('.composer #usage a.ulink');
    await link.waitFor({ timeout: 20000 });
    assert.match(await link.innerText(), /Go Premium/);
    assert.equal(await link.getAttribute('href'), '/_auth/plans');
    await onScreen(page, '.composer #usage a.ulink');
    // the menu: two taps to the account menu, Plans in it and on the screen
    await page.locator('#mMenu').tap();
    await page.locator('#profileBtn').tap();
    await page.locator('#pmenu.open #pmPlans').waitFor({ timeout: 5000 });
    await onScreen(page, '#pmPlans');
    const who = async () => `${(await page.locator('#profileBtn').innerText())} | ${(await page.locator('#pmenu .pm-h').innerText())}`.replace(/\s+/g, ' ');
    assert.match(await who(), /Your account.*Your account/);
    assert.doesNotMatch(await who(), /Owner/);
    assert.equal((await page.locator('#pmOut').innerText()).trim(), 'Sign out');
    assert.deepEqual(errors, []);
    await ctx.close();

    // a guest: Guest, Sign in, and the line offers the account's free messages before anything paid
    ({ page, ctx, errors } = await open(true));
    await page.locator('.composer #usage a.ulink').waitFor({ timeout: 20000 });
    assert.match(await page.locator('.composer #usage a.ulink').innerText(), /Sign in for 50 a day/);
    await page.locator('#pmOut', { hasText: 'Sign in' }).waitFor({ state: 'attached', timeout: 10000 });
    await page.locator('#mMenu').tap();
    await page.locator('#profileBtn').tap();
    const w = `${(await page.locator('#profileBtn').innerText())} | ${(await page.locator('#pmenu .pm-h').innerText())}`.replace(/\s+/g, ' ');
    assert.match(w, /Guest.*Guest/);
    assert.doesNotMatch(w, /Owner|Your account/);
    assert.deepEqual(errors, []);
    await ctx.close();
  } finally { await b.close(); s.p.kill(); e.srv.close(); }
});

test('Nexy Cloud: a Premium message is never passed to a shared computer unasked', { timeout: 180000 }, async () => {
  assert(fs.existsSync(ENTRY), 'build first: npm run build');
  const e = await engine();
  const s = await start({
    NEXY_PLACE: 'cloud', NEXY_STUDIOS: 'off', NEXY_TRUST_GATE_USER: '1', NEXY_ENGINES: 'nexy-engine', NEXY_DEFAULT_ENGINE: 'nexy-engine',
    NEXY_ENGINE_NEXY_ENGINE_URL: e.url, NEXY_ENGINE_NEXY_ENGINE_KEY: 'k', NEXY_LLM_URL: e.url, NEXY_NETWORK_MODEL: 'qwen3-1.7b',
  });
  const b = await chromium.launch();
  // the gate, stood in: it refuses a chat turn with the ask until the page sends the person's yes
  const open = async (why, purchases = true) => {
    const ctx = await b.newContext({ extraHTTPHeaders: { 'x-nexy-user': 't02' } });
    const page = await ctx.newPage();
    const errors = []; page.on('pageerror', (x) => errors.push(x.message));
    const seen = [];
    await page.route('**/api/v1/**', (r) => {
      const q = r.request();
      if (q.method() !== 'POST') return r.continue();
      const yes = q.headers()['x-nexy-shared'] === '1';
      seen.push({ path: new URL(q.url()).pathname, yes });
      if (new URL(q.url()).pathname !== '/api/v1/chat' || yes) return r.continue();
      const words = { out: 'Your Premium allowance is used up. Add more on the plans page to keep this chat private and fast.', away: "Premium can't answer right now. Try again in a moment." }[why];
      return r.fulfill({ status: 429, json: { error: words, premium_ask: why, purchases } });
    });
    await page.goto(s.base + '/');
    await page.locator('#input').waitFor({ timeout: 20000 });
    return { page, ctx, errors, seen };
  };
  const ask = async (page, text) => { await page.locator('#input').fill(text); await page.locator('#input').press('Enter'); };
  try {
    // the allowance is used up: said, with the way to more and the choice of shared computers, and nothing sent on
    let { page, ctx, errors, seen } = await open('out');
    await ask(page, 'a question for premium');
    const card = page.locator('[data-premium-ask="out"]');
    await card.waitFor({ timeout: 20000 });
    const words = await card.innerText();
    assert(/Your Premium allowance is used up/.test(words) && /slower, and they are not private/.test(words), words);
    assert(!/top up|credits|balance|fallback/i.test(words), words);
    assert.equal(await card.locator('a', { hasText: 'Get more Premium' }).getAttribute('href'), '/_auth/plans');
    await sleep(1200);
    assert.equal(seen.filter((x) => x.path === '/api/v1/chat').length, 1, 'the refusal is not retried');
    assert.equal(seen.filter((x) => x.yes).length, 0, 'no yes was sent before it was given');
    assert.equal(e.asked.length, 0, 'nothing reached a model');
    // the person says yes for this chat: asked again with the yes, and answered
    await card.locator('button', { hasText: 'Continue on shared computers' }).click();
    await page.getByText('hello there').waitFor({ timeout: 20000 });
    assert.equal(seen.filter((x) => x.path === '/api/v1/chat').at(-1).yes, true);
    // and the next message in the same chat carries it too, with the page's own calls for that chat
    await ask(page, 'and one more');
    await page.getByText('hello there').nth(1).waitFor({ timeout: 20000 });
    const later = seen.slice(seen.findIndex((x) => x.yes));
    assert(later.length >= 2 && later.every((x) => x.yes), JSON.stringify(later));
    assert.deepEqual(errors, []);
    await ctx.close();

    // Premium can't answer: try again or the shared computers; where buying is not open, the plans and no more
    ({ page, ctx, errors, seen } = await open('away', false));
    await ask(page, 'hello');
    const away = page.locator('[data-premium-ask="away"]');
    await away.waitFor({ timeout: 20000 });
    assert.equal(await away.locator('button', { hasText: 'Try again' }).count(), 1);
    assert.equal(await away.locator('button', { hasText: 'Continue on shared computers' }).count(), 1);
    await away.locator('button', { hasText: 'Try again' }).click();
    await sleep(1500);
    assert.equal(seen.filter((x) => x.path === '/api/v1/chat').length, 2, 'asked once more');
    assert.equal(seen.filter((x) => x.yes).length, 0, 'Try again is not a yes');
    assert.deepEqual(errors, []);
    await ctx.close();

    // a turn that had begun and could not be finished on Premium: the model network's no arrives as the reply,
    // and the page shows the same ask in its place
    const ctx3 = await b.newContext({ extraHTTPHeaders: { 'x-nexy-user': 't03' } });
    const p3 = await ctx3.newPage();
    const errors3 = []; p3.on('pageerror', (x) => errors3.push(x.message));
    let sent = 0;
    await p3.route('**/api/v1/chat', (r) => {
      if (r.request().method() !== 'POST') return r.continue();
      if (r.request().headers()['x-nexy-shared'] === '1') return r.continue();
      sent++;
      return r.fulfill({ status: 200, json: { choices: [{ message: { role: 'assistant', content: 'Your Premium allowance is used up.' } }], notice: 'model-unpaid' } });
    });
    await p3.goto(s.base + '/');
    await p3.locator('#input').waitFor({ timeout: 20000 });
    await ask(p3, 'a long question');
    const part = p3.locator('[data-premium-ask="out"]');
    await part.waitFor({ timeout: 20000 });
    assert.equal(await p3.locator('#thread .msg.ai .bub', { hasText: /^Your Premium allowance is used up\.$/ }).count(), 0, 'not shown as a reply');
    await part.locator('button', { hasText: 'Continue on shared computers' }).click();
    await p3.getByText('hello there').waitFor({ timeout: 20000 });
    assert.equal(sent, 1);
    assert.deepEqual(errors3, []);
    await ctx3.close();
  } finally { await b.close(); s.p.kill(); e.srv.close(); }
});
