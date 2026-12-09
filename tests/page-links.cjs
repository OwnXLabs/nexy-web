// Links inside a page Nexy built, as it is shown in its frame. A tester's tabs did nothing (9 Dec 2026): the
// frame's address is the app's, so "#menu" was a link to the app. Checked in Chromium and WebKit with the page
// prepared as the app prepares it (src/client/content-view.ts withProbe).
//   PLAYWRIGHT_MODULE=<path to playwright> node --test tests/page-links.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { buildSync } = require('esbuild');
const pw = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

const VIEW = buildSync({ entryPoints: [path.join(__dirname, '..', 'src', 'client', 'content-view.ts')], bundle: true, write: false, format: 'iife', globalName: 'NexyView', target: ['chrome91', 'safari15'], minify: true }).outputFiles[0].text;
const CSP = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval'; style-src 'unsafe-inline'; img-src data: blob:">`;
const PAGE = `<!doctype html><html><head>${CSP}</head><body><nav><a id="tab" href="#menu">Our Pizza</a> <a id="file" href="contact.html">Contact</a> <a id="own" href="#x">Mine</a></nav>` +
  `<div style="height:3000px">Home</div><h2 id="menu">Our Pizza</h2><div style="height:2000px"></div><script>var own=0;document.getElementById("own").addEventListener("click",function(e){e.preventDefault();own++;document.title="own "+own})</script></body></html>`;

for (const name of ['chromium', 'webkit']) {
  test(`${name}: a tab link scrolls to its part, a link to a missing file does nothing, the page's own handler still runs`, async () => {
    const b = await pw[name].launch();
    try {
      const p = await b.newPage({ viewport: { width: 900, height: 700 } });
      await p.setContent('<!doctype html><html><body><iframe id="f" sandbox="allow-scripts allow-forms" style="width:800px;height:500px"></iframe></body></html>');
      await p.addScriptTag({ content: VIEW });
      await p.evaluate((h) => { document.getElementById('f').srcdoc = window.NexyView.withProbe(h); }, PAGE);
      await p.waitForTimeout(600);
      const f = () => p.frames()[1];
      assert.equal(await f().evaluate(() => scrollY), 0);
      await f().click('#tab');
      await p.waitForTimeout(1200);
      assert.ok(await f().evaluate(() => scrollY) > 2000, 'the page moved down to "Our Pizza"');
      await f().click('#file');
      await p.waitForTimeout(500);
      assert.match(await f().evaluate(() => document.body.innerText), /Our Pizza/, 'the page is still there');
      await f().click('#own');
      assert.equal(await f().evaluate(() => document.title), 'own 1');
    } finally { await b.close(); }
  });
}
