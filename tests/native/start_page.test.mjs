// Behaviour of the browser itself, so it runs only in our own build.
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {BUILT_IN, launch, sleep, until} from '../cdp.mjs';

const options = {skip: !BUILT_IN && 'needs our own build', timeout: 40000};
let browser, site;
before(async () => {
  if (!BUILT_IN) return;
  browser = await launch('start-page', {extension: false});
  site = await browser.open('data:text/html,<title>site</title>');
});
after(() => browser?.close());

const ids = async () => (await browser.targets()).filter(t => t.type === 'page').map(t => t.targetId);
const startPage = async () => {
  const {targetId} = await browser.send('Target.createTarget', {url: 'chrome://newtab'});
  await until(async () => (await browser.attach(targetId)).eval(
      `performance.getEntriesByName('ntp-ready').length > 0`).catch(() => false), 'start page');
  return targetId;
};
const leave = () => browser.send('Target.activateTarget', {targetId: site.targetId});

test('an unused start page closes every time the user leaves it', options, async () => {
  for (let i = 0; i < 6; i++) {
    const id = await startPage();
    assert.ok((await ids()).includes(id));
    await leave();
    await until(async () => !(await ids()).includes(id), `closed, round ${i + 1}`, 3000);
  }
});

test('a start page that led to a site stays', options, async () => {
  const id = await startPage();
  const page = await browser.attach(id);
  await page.cdp('Page.navigate', {url: 'data:text/html,<title>used</title>'});
  await sleep(500);
  await leave();
  await sleep(1000);
  assert.ok((await ids()).includes(id));
  await browser.send('Target.closeTarget', {targetId: id});
});

// A site that answers when the test says so.
const slowSite = async () => {
  const waiting = [];
  const server = createServer((request, response) => {
    waiting.push(() => { response.writeHead(200, {'content-type': 'text/html'}); response.end('<title>slow</title>site'); });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return {url: `http://127.0.0.1:${server.address().port}/`, asked: () => waiting.length, answer: () => waiting.splice(0).forEach(each => each()), close: () => server.close()};
};

test('the start page goes blank at once and is not in the history afterwards', options, async () => {
  const slow = await slowSite();
  const id = await startPage();
  const page = await browser.attach(id);
  // DevTools does not answer while a page is on its way, so the page keeps notes.
  await page.eval(`window.notes = []; new MutationObserver(() => notes.push([performance.now() - asked,
    document.documentElement.hasAttribute('data-blank'), getComputedStyle(document.body).display]))
    .observe(document.documentElement, {attributeFilter: ['data-blank']}); window.asked = performance.now()`);
  await page.eval(`location.href = ${JSON.stringify(slow.url)}`);
  await until(() => slow.asked() === 1, 'asked');
  await sleep(300);
  await page.cdp('Page.stopLoading');
  await until(() => page.eval('notes.length === 2').catch(() => false), 'blank and back');
  const [[after, ...gone], [, ...back]] = await page.eval('notes');
  assert.ok(after < 250, `blank after ${after} ms`);
  assert.deepEqual([gone, back], [[true, 'none'], [false, 'block']]);
  page.cdp('Page.navigate', {url: slow.url}).catch(() => {});
  await until(() => slow.asked() > 1, 'asked again');
  slow.answer();
  await until(async () => (await page.eval('document.title').catch(() => '')) === 'slow', 'site');
  const {entries, currentIndex} = await page.cdp('Page.getNavigationHistory');
  assert.deepEqual([entries.map(entry => entry.url), currentIndex], [[slow.url], 0]);
  await page.eval(`location.href = 'data:text/html,no'; location.hash = 'more'`);
  await until(async () => (await page.cdp('Page.getNavigationHistory')).entries.length === 2, 'history goes on');
  await browser.send('Target.closeTarget', {targetId: id});
  slow.close();
});

test('closing the last tab leaves the window with a start page', options, async () => {
  const alone = await launch('last-tab', {extension: false});
  const pages = async () => (await alone.targets()).filter(t => t.type === 'page');
  try {
    const {targetId} = await alone.send('Target.createTarget', {url: 'data:text/html,<title>only</title>'});
    for (const page of await pages()) if (page.targetId !== targetId) await alone.send('Target.closeTarget', {targetId: page.targetId});
    await until(async () => (await pages()).length === 1, 'one tab');
    await alone.send('Target.closeTarget', {targetId});
    await until(async () => { const left = await pages(); return left.length === 1 && left[0].targetId !== targetId; }, 'start page instead of the tab');
    const start = (await pages())[0];
    assert.match(start.url, /newtab|ntp/);
    // Without tabs there is nothing to close.
    await alone.send('Target.closeTarget', {targetId: start.targetId});
    await sleep(700);
    assert.deepEqual((await pages()).map(t => t.targetId), [start.targetId]);
  } finally { await alone.close(); }
});

const PAGES = {
  'chrome://bookmarks/': 'Закладки', 'chrome://downloads/': 'Загрузки', 'chrome://history/': 'История',
  'chrome://extensions/': 'Расширения', 'chrome://password-manager/passwords': 'Пароли',
  'chrome://settings/privacy': 'Безопасность', 'chrome://settings/': 'Настройки',
};
for (const [url, name] of Object.entries(PAGES)) {
  test(`sections above ${url}`, options, async () => {
    const page = await browser.open(url);
    await until(() => page.eval(`!!document.querySelector('#vela-sections a')`), 'sections');
    await sleep(300);
    const state = await page.eval(`(() => { const nav = document.querySelector('#vela-sections'); const app = nav.nextElementSibling;
      return {current: nav.querySelector('[aria-current]')?.textContent, links: nav.children.length,
        bottom: Math.round([...document.body.children].findLast(e => e.offsetHeight > 200).getBoundingClientRect().bottom), height: innerHeight,
        overflow: document.documentElement.scrollHeight - innerHeight}; })()`);
    assert.equal(state.current, name);
    assert.equal(state.links, 7);
    assert.equal(state.bottom, state.height, 'the page fills the rest of the window');
    assert.equal(state.overflow, 0);
    await browser.send('Target.closeTarget', {targetId: page.targetId});
  });
}

test('a page of Velum has the sections too, and the old page of functions leads to the settings', options, async () => {
  const page = await browser.open('chrome-extension://licifohjoibdhepofcjkfeopmfemedmi/sync/settings.html');
  await until(() => page.eval(`document.querySelectorAll('#sections a').length === 7`), 'sections');
  await sleep(300);
  await browser.send('Target.activateTarget', {targetId: page.targetId});
  await page.eval(`[...document.querySelectorAll('#sections a')].at(-1).click()`);
  await until(() => page.eval(`location.href === 'chrome://settings/'`).catch(() => false), 'settings');
  await page.eval(`location.href = 'chrome-extension://licifohjoibdhepofcjkfeopmfemedmi/options/index.html'`);
  await sleep(1500);
  assert.equal(await page.eval('location.href'), 'chrome://settings/');
});
