// Pictures on Nexy Cloud: made on a computer someone shares with it, through its model network
// (NEXY_SHARED_IMAGES_URL). Nexy offers them, asks once per picture with the gate's ticket for that ask
// (only behind the trusted gate), shows the picture, and says the network's refusal (a guest's daily
// limit) in its own words. Without the address, pictures are "not in Nexy Cloud yet", as before.
// Run after `npm run build`: PLAYWRIGHT_MODULE=<path to playwright> node --test tests/cloud-pictures.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const { spawn } = require('node:child_process');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

const ENTRY = path.join(__dirname, '..', 'dist', 'server', 'entry.mjs');
const TICKET = 'u01.9999999999.image.abcdefghijkl.0123456789abcdef';
const CAP = "You've made today's 3 free pictures. Sign in to make more.";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const listen = (srv) => new Promise((ok) => srv.listen(0, '127.0.0.1', () => ok(`http://127.0.0.1:${srv.address().port}`)));

function png() {
  const w = 64, h = 64, raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const o = y * (w * 3 + 1) + 1 + x * 3; raw[o] = x * 4; raw[o + 1] = y * 4; raw[o + 2] = 128; }
  const crc = (b) => { let c = ~0; for (const v of b) { c ^= v; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); } return ~c >>> 0; };
  const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]).toString('base64');
}

// the model network: pictures, with what each ask carried
async function network() {
  const s = { asks: [], refuse: null };
  const srv = http.createServer(async (req, res) => {
    let raw = ''; for await (const c of req) raw += c;
    const send = (code, body) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
    if (req.method === 'POST' && req.url === '/v1/images/generations') {
      s.asks.push({ ticket: req.headers['x-nexy-ticket'] || null, body: JSON.parse(raw || '{}') });
      if (s.refuse) return send(s.refuse[0], { error: { message: s.refuse[1] } });
      return send(200, { data: [{ b64_json: png() }] });
    }
    send(404, {});
  });
  s.url = await listen(srv);
  s.close = () => srv.close();
  return s;
}

async function start(env) {
  const port = 20000 + Math.floor(Math.random() * 20000);
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'nexy-cloudpic-'));
  const p = spawn(process.execPath, [ENTRY], { env: { ...process.env, HOST: '127.0.0.1', PORT: String(port), NEXY_DATA_DIR: data, NEXY_INSECURE_TRUST_ON_TCP: '1',
    NEXY_PLACE: 'cloud', NEXY_SCREEN: 'none', NEXY_STUDIOS: 'off', NEXY_ENGINE: 'gateway', NEXY_AGENT_URL: 'http://127.0.0.1:9', NEXY_AGENT_KEY: 'k', ...env }, stdio: 'ignore' });
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 80; i++) {
    try { await fetch(base + '/api/v1/health'); return { base, stop: () => { p.kill(); fs.rmSync(data, { recursive: true, force: true }); } }; }
    catch { await sleep(150); }
  }
  p.kill(); throw new Error('server did not start');
}

async function open(b, base) {
  const ctx = await b.newContext({ extraHTTPHeaders: { 'x-nexy-user': 'u01', 'x-nexy-ticket': TICKET } });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(base + '/');
  await page.locator('#input').waitFor({ timeout: 20000 });
  return { page, errors, ctx };
}
const say = async (page, text) => { await page.locator('#input').fill(text); await page.locator('#input').press('Enter'); };
const replies = (page) => page.locator('#thread .msg.ai .bub').allInnerTexts();

let n, b;
test.before(async () => {
  assert(fs.existsSync(ENTRY), 'build first: npm run build');
  n = await network();
  b = await chromium.launch();
});
test.after(async () => { await b?.close(); n?.close(); });

test('on Nexy Cloud a picture is asked once of the model network with the gate\'s ticket, and shown', { timeout: 120000 }, async () => {
  const s = await start({ NEXY_TRUST_GATE_USER: '1', NEXY_SHARED_IMAGES_URL: n.url });
  try {
    const { page, errors, ctx } = await open(b, s.base);
    assert.equal(await page.locator('html').getAttribute('data-place'), 'cloud');
    assert.match(await page.locator('html').getAttribute('data-apps'), /\bimages\b/);
    n.asks = [];
    await say(page, 'make an image of a lighthouse at dusk');
    await page.getByText(/^Done\. It is .*made on a shared computer/).waitFor({ timeout: 30000 });
    assert.equal(n.asks.length, 1, 'one ask');
    assert.equal(n.asks[0].ticket, TICKET, 'the gate\'s ticket goes with it, untouched');
    assert.deepEqual(Object.keys(n.asks[0].body).sort(), ['model', 'n', 'prompt', 'response_format', 'seed', 'size']);
    assert.equal(n.asks[0].body.size, '512x512');
    assert.match(await page.locator('.img img').first().getAttribute('src'), /^data:image\/png;base64,/);
    const all = (await replies(page)).join('\n');
    assert.doesNotMatch(all, /Own ?1|on this (Mac|PC)|Nexy Home|undefined/i, all);
    assert.deepEqual(errors, []);
    await ctx.close();
  } finally { s.stop(); }
});

test('the network\'s refusal (a guest\'s daily pictures) is said in its own words, asked once', { timeout: 90000 }, async () => {
  const s = await start({ NEXY_TRUST_GATE_USER: '1', NEXY_SHARED_IMAGES_URL: n.url });
  try {
    const { page, ctx } = await open(b, s.base);
    n.asks = []; n.refuse = [429, CAP];
    await say(page, 'make an image of a lighthouse at dusk');
    await page.getByText(CAP).first().waitFor({ timeout: 20000 });
    await sleep(1500);
    assert.equal(n.asks.length, 1, 'not asked again on its own');
    assert.doesNotMatch((await replies(page)).join('\n'), /\b429\b|[{}]/);
    await ctx.close();
  } finally { n.refuse = null; s.stop(); }
});

test('a ticket header counts only behind the trusted gate; with no address pictures are not offered', { timeout: 90000 }, async () => {
  let s = await start({ NEXY_SHARED_IMAGES_URL: n.url });
  try {
    n.asks = [];
    const r = await fetch(s.base + '/api/v1/image', { method: 'POST', headers: { 'content-type': 'application/json', 'x-nexy-ticket': TICKET, 'x-nexy-user': 'u01' }, body: JSON.stringify({ prompt: 'a cat' }) });
    await r.text();
    assert.ok(n.asks.every((a) => a.ticket === null), 'no ticket goes on when the gate is not trusted');
  } finally { s.stop(); }
  s = await start({ NEXY_TRUST_GATE_USER: '1' });
  try {
    const { page, ctx } = await open(b, s.base);
    const told = []; page.on('request', (r) => { if (new URL(r.url()).pathname === '/_auth/ux') told.push(JSON.parse(r.postData() || '{}')); });
    assert.doesNotMatch(await page.locator('html').getAttribute('data-apps') || '', /\bimages\b/);
    await say(page, 'make an image of a lighthouse at dusk');
    await page.getByText(/Making images isn't available in Nexy Cloud yet\./).waitFor({ timeout: 15000 });
    await say(page, 'build me a landing page for a coffee shop');
    await page.getByText(/Building websites and apps isn't available in Nexy Cloud yet\./).waitFor({ timeout: 15000 });
    await sleep(300);
    assert.deepEqual(told, [{ e: 'asked_image', p: 'chat' }, { e: 'asked_build', p: 'chat' }], 'the gate is told what was asked for and not offered: names only');
    await ctx.close();
  } finally { s.stop(); }
});
