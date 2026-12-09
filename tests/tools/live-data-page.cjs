// A real check with the real internet (not in the suite): a small page that asks Binance for candles, prepared
// as a built page is (its no-network policy with the price feeds allowed), passes the page check and shows
// prices; the same page asking another site is kept back.
//   PLAYWRIGHT_MODULE=<path to playwright> node tests/tools/live-data-page.cjs
const path = require('node:path');
const { buildSync } = require('esbuild');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const bundle = (f, g) => buildSync({ entryPoints: [path.join(__dirname, '..', '..', 'src', f)], bundle: true, write: false, format: 'iife', globalName: g, platform: 'browser', target: ['chrome91'], define: { 'process.env': '{}' } }).outputFiles[0].text;
const page = (url) => `<!doctype html><html><head><title>BTC</title></head><body><h1>BTC 1h</h1><p id="s">Loading…</p><script>
fetch("${url}").then(function(r){return r.json()}).then(function(k){document.getElementById("s").textContent="Last close "+Number(k[k.length-1][4]).toFixed(2)+" from "+k.length+" candles"}).catch(function(e){document.getElementById("s").textContent="Could not load prices: "+e.message});
</script></body></html>`;
(async () => {
  const b = await chromium.launch(), p = await b.newPage();
  await p.setContent('<!doctype html><html><body></body></html>');
  await p.addScriptTag({ content: bundle('client/build-gate.ts', 'NexyGate') });
  const { offline } = await import(path.join(__dirname, '..', '..', 'src', 'lib', 'local-build.ts'));
  let bad = 0;
  for (const [name, url, want] of [['Binance candles', 'https://api.binance.com/api/v3/klines?symbol=BTCUSDT&interval=1h&limit=50', true], ['another site', 'https://example.com/data.json', false]]) {
    const built = offline(page(url));
    const r = await p.evaluate(([h]) => window.NexyGate.renderGate(h, 'app'), [built]);
    const shown = await p.evaluate(async ([h]) => { const f = document.createElement('iframe'); f.setAttribute('sandbox', 'allow-scripts'); f.srcdoc = h.replace('</body>', '<script>setTimeout(function(){parent.postMessage({said:document.getElementById("s").textContent},"*")},4000)</script></body>'); document.body.appendChild(f); return await new Promise((ok) => addEventListener('message', (e) => e.data && e.data.said && ok(e.data.said))); }, [built]);
    const pass = r.ok === want && (want ? /^Last close \d/.test(shown) : true);
    if (!pass) bad++;
    console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}: check ${r.ok ? 'passed' : 'kept back (' + r.why + ')'}; the page says "${shown}"`);
  }
  await b.close();
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(String(e).slice(0, 400)); process.exit(2); });
