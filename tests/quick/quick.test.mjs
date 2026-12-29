// The native side is replaced here; tests/native checks the button itself.
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {writeFileSync} from 'node:fs';
import {launch, until} from '../cdp.mjs';

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10" fill="#0a0"/></svg>';
let browser, server, page;
before(async () => {
  server = createServer((q, r) => {
    if (q.url === '/icon.svg') return r.setHeader('content-type', 'image/svg+xml').end(SVG);
    if (q.url === '/none') return r.end('<title>x</title>');
    if (q.url !== '/') return r.writeHead(404).end();
    r.setHeader('content-type', 'text/html').end('<link rel=icon type="image/svg+xml" href="/icon.svg">');
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  browser = await launch('quick');
  page = await browser.open('chrome-extension://licifohjoibdhepofcjkfeopmfemedmi/options/index.html');
  await page.eval(`{
    globalThis.saved = {visible: true, url: 'https://www.google.com/', title: '', png: '', iconUrl: ''};
    chrome.velaPrivate = {getQuickButton: async () => ({...saved}), setQuickButton: async o => {
      if ('visible' in o) saved.visible = o.visible;
      if (o.url) Object.assign(saved, {url: o.url, iconUrl: o.url, title: o.title ?? '', png: o.png ?? ''});
    }};
  } 0`);
  // The settings page inside this document, so that it sees the fake API.
  await page.eval(`fetch('/quick/settings.html').then(r => r.text()).then(html => {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    doc.querySelectorAll('script').forEach(s => s.remove());
    document.body.replaceChildren(...doc.body.childNodes);
  })`);
  await page.eval(`history.replaceState(null, '', '/quick/settings.html'); import('/quick/settings.js').then(() => 0)`);
});
after(async () => { await browser?.close(); server.close(); });
const saved = () => page.eval('saved');
const pixel = () => page.eval(`(async () => { const i = new Image(); i.src = 'data:image/png;base64,' + saved.png; await i.decode();
  const c = document.createElement('canvas').getContext('2d'); c.drawImage(i, 0, 0); return [i.width, ...c.getImageData(32, 32, 1, 1).data]; })()`);

test('a custom site gets its own icon', async () => {
  const address = `http://127.0.0.1:${server.address().port}/`;
  await page.eval(`site.value = 'custom'; site.dispatchEvent(new Event('change')); url.value = '${address}';
    document.getElementById('title').value = 'Мой'; custom.requestSubmit()`);
  await until(async () => (await saved()).png, 'icon');
  const {url, title} = await saved();
  assert.deepEqual([url, title], [address, 'Мой']);
  assert.deepEqual(await pixel(), [64, 0, 170, 0, 255]);
});
test('a site without an icon still becomes the target', async () => {
  const address = `http://127.0.0.1:${server.address().port}/none`;
  await page.eval(`url.value = '${address}'; custom.requestSubmit()`);
  await until(() => page.eval(`document.getElementById('status').textContent.includes('значок')`), 'message');
  assert.equal((await saved()).url, address);
});
test('Google has a bundled icon; the button can be hidden', async () => {
  await page.eval(`site.value = 'google'; site.dispatchEvent(new Event('change'))`);
  await until(async () => (await saved()).png, 'icon');
  if (process.env.SAVE_ICON) writeFileSync(process.env.SAVE_ICON, Buffer.from((await saved()).png, 'base64'));
  await page.eval('visible.click()');
  await until(async () => !(await saved()).visible, 'hidden');
});
