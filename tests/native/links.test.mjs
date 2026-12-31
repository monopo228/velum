// Where a link opened in the background goes. The dot on its tab is painted by
// the browser itself; tests/native/ui.py can take a picture of it.
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {BUILT_IN, launch, sleep, until} from '../cdp.mjs';

const options = {skip: !BUILT_IN && 'needs our own build', timeout: 40000};
let browser, worker, server, root;
before(async () => {
  if (!BUILT_IN) return;
  // Every page has links to itself with one more digit in the name.
  server = createServer((request, response) => {
    const name = request.url.slice(1);
    const link = (text, top, more = '') => `<a ${more} style="position:absolute;left:20px;top:${top}px;font:30px sans-serif" href="/${name}${text}">link ${text}</a>`;
    response.writeHead(200, {'content-type': 'text/html'});
    response.end(`<title>${name}</title><body>${[1, 2, 3, 4].map(n => link(n, n * 50)).join('')}${link('w', 250, 'target=_blank')}`);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  root = `http://127.0.0.1:${server.address().port}/`;
  browser = await launch('links', {extension: false});
  const found = await until(async () => (await browser.targets()).find(t => t.type === 'service_worker' && t.url.includes('licifohjoibdhepofcjkfeopmfemedmi')), 'worker');
  worker = await browser.attach(found.targetId);
  for (const name of ['a', 'b', 'c']) await browser.open(root + name);
});
after(async () => { await browser?.close(); server?.close(); });

const order = async () => (await worker.eval('chrome.tabs.query({}).then(all => all.map(tab => tab.pendingUrl || tab.url))'))
    .filter(url => url.startsWith(root)).map(url => url.slice(root.length)).join(' ');
const show = name => worker.eval(`chrome.tabs.query({url: '${root}${name}'}).then(([tab]) => chrome.tabs.update(tab.id, {active: true})).then(() => 1)`);
const page = async name => browser.attach((await until(async () => (await browser.targets()).find(t => t.type === 'page' && t.url === root + name), name)).targetId);
async function click(name, number, how = {button: 'middle'}) {
  const at = await page(name);
  await until(() => at.eval('document.readyState === "complete" && document.visibilityState === "visible"'), `${name} is shown`);
  await sleep(150);
  for (const type of ['mousePressed', 'mouseReleased']) await at.cdp('Input.dispatchMouseEvent', {type, x: 50, y: number * 50 + 20, button: 'left', clickCount: 1, ...how});
}
const becomes = async expected => { await until(async () => await order() === expected, expected, 4000).catch(async () => assert.equal(await order(), expected)); };

test('links opened one after another keep their order next to their page', options, async () => {
  await show('a');
  await click('a', 1);
  await becomes('a a1 b c');
  await click('a', 2, {modifiers: 2});
  await becomes('a a1 a2 b c');
});

test('links that were read do not push a new one away', options, async () => {
  await show('a1');
  await show('a2');
  await show('a');
  await click('a', 3);
  await becomes('a a3 a1 a2 b c');
  await click('a', 4);
  await becomes('a a3 a4 a1 a2 b c');
});

test('a link of another page opens next to that page', options, async () => {
  await show('a4');
  await click('a4', 1);
  await becomes('a a3 a4 a41 a1 a2 b c');
  await show('c');
  await click('c', 1);
  await becomes('a a3 a4 a41 a1 a2 b c c1');
});

test('a link that opens in front goes next to its page too', options, async () => {
  await show('b');
  await click('b', 5, {});
  await becomes('a a3 a4 a41 a1 a2 b bw c c1');
});
