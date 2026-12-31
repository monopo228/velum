// Where a link opened in the background goes. The dot on its tab is painted by
// the browser itself; tests/native/ui.py can take a picture of it.
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {readdirSync, readFileSync, statSync} from 'node:fs';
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
  await start();
  for (const name of ['a', 'b', 'c']) await browser.open(root + name);
});
async function start(more) {
  browser = await launch('links', {extension: false, ...more});
  const found = await until(async () => (await browser.targets()).find(t => t.type === 'service_worker' && t.url.includes('licifohjoibdhepofcjkfeopmfemedmi')), 'worker');
  worker = await browser.attach(found.targetId);
  await until(() => worker.eval('!!chrome.tabs').catch(() => false), 'worker is ready');
}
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

// How many tabs the closed browser left written down as not looked at.
function unseen() {
  const folder = 'E:/BrowserSSD/profiles/test-links/profile/Default/Sessions/';
  const [last] = readdirSync(folder).filter(name => name.startsWith('Session_')).sort((a, b) => statSync(folder + b).mtimeMs - statSync(folder + a).mtimeMs);
  const tabs = new Map();
  for (const [, tab, value] of readFileSync(folder + last, 'latin1').matchAll(/([^]{4})\x0b\0\0\0vela\.unseen\0([\0\x01])\0\0\0/g)) tabs.set(tab, value === '\x01');
  return [...tabs.values()].filter(Boolean).length;
}

test('the browser remembers after a restart which tabs were not looked at', options, async () => {
  await until(() => worker.eval("chrome.tabs.query({status: 'loading'}).then(all => !all.length)"), 'everything is loaded');
  const restart = async () => {
    await start({keep: true, args: ['--restore-last-session']});
    await until(async () => await order() === 'a a3 a4 a41 a1 a2 b bw c c1', 'the tabs are back');
  };
  // a3, a41 and c1 have been waiting since the tests above.
  await browser.close();
  assert.equal(unseen(), 3);
  // Every start writes a new file, so the marks in it are those of the restored tabs.
  await restart();
  await browser.close();
  assert.equal(unseen(), 3, 'after a restart');
  await restart();
  await show('c1');
  await browser.close();
  assert.equal(unseen(), 2, 'one of them was seen');
  await restart();
  await browser.close();
  assert.equal(unseen(), 2, 'and it stays seen');
});
