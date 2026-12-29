// Moving data from made-up browsers. Real ones are not read: the test build
// looks for them in the folder that is given to it.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync, readdirSync, writeFileSync} from 'node:fs';
import test, {after, before} from 'node:test';
import {BUILT_IN, launch, until} from '../cdp.mjs';
import {clean, profile} from './support.mjs';

const ID = 'chrome-extension://licifohjoibdhepofcjkfeopmfemedmi';
const ROOT = 'E:/BrowserSSD/profiles/test-import-root';
const YANDEX = `${ROOT}/Yandex/YandexBrowser/User Data`, CHROME = `${ROOT}/Google/Chrome/User Data`;
const url = (name, address) => ({type: 'url', name, url: address});
const folder = (name, ...children) => ({type: 'folder', name, children});
const skip = !BUILT_IN;
let browser, page;
const sums = () => Object.fromEntries(readdirSync(ROOT, {recursive: true, withFileTypes: true}).filter(each => each.isFile())
    .map(each => [`${each.parentPath}/${each.name}`, createHash('sha256').update(readFileSync(`${each.parentPath}/${each.name}`)).digest('hex')]));

before(async () => {
  if (skip) return;
  clean(ROOT);
  profile(YANDEX, {
    bookmarks: {bookmark_bar: folder('bar', url('Один', 'https://one.example/'), folder('Папка', url('Два', 'https://two.example/x'))), collections: folder('collections', url('Три', 'https://three.example/'))},
    tiles: ['https://one.example/', 'https://www.tile.example/', 'browser://settings'],
    pages: [['https://one.example/', 'Один', 1, 7], ['https://old.example/', 'Старая', 200], ['https://hidden.example/', 'Скрытая', 1, 1, 1], ['https://three.example/page', 'Страница', 30, 2], ['chrome://settings/', 'x', 1]],
    icons: ['https://one.example/', 'https://two.example/x', 'https://nobody.example/'],
  });
  profile(CHROME, {name: 'Profile 1', title: 'Работа', account: {bookmark_bar: folder('bar', url('Счёт', 'https://account.example/'))}, links: [{title: 'Ссылка', url: 'https://link.example/'}, {title: 'x', url: 'chrome://x'}]});
  browser = await launch('import', {args: [`--velum-import-root=${ROOT.replaceAll('/', '\\')}`]});
  page = await browser.open(`${ID}/import/index.html`);
  await until(() => page.eval(`document.documentElement.dataset.ready === ''`), 'the page');
});
after(async () => { await browser?.close(); clean(ROOT); });

const done = () => until(() => page.eval(`!document.getElementById('go').disabled && document.getElementById('status').textContent`), 'the end', 20000);
const press = async value => { await page.eval(`(() => { const s = document.getElementById('from'); if (${JSON.stringify(value ?? null)}) { s.value = ${JSON.stringify(value ?? null)}; s.dispatchEvent(new Event('change')); } document.getElementById('go').click(); })()`); return done(); };
const tree = () => page.eval(`chrome.bookmarks.getTree().then(([top]) => { const show = node => node.url ? node.title : node.title + '(' + node.children.map(show).join(' ') + ')'; return top.children.map(root => root.children.map(show).join(' ')); })`);
const tiles = () => page.eval(`import('${ID}/ntp/store.js').then(async s => s.children(await s.readAll()).map(item => item.url))`);

test('browsers and what they have', {skip}, async () => {
  assert.deepEqual(await page.eval(`chrome.velaPrivate.findBrowsers()`), [
    {browser: 'yandex', name: 'Яндекс Браузер', profiles: [{id: 'Default', name: 'Я', bookmarks: true, history: true, tiles: true}]},
    {browser: 'chrome', name: 'Google Chrome', profiles: [{id: 'Profile 1', name: 'Работа', bookmarks: true, history: false, tiles: true}]}]);
  assert.deepEqual(await page.eval(`[...document.getElementById('from').options].map(o => o.text)`), ['Яндекс Браузер', 'Google Chrome']);
});
test('only found profiles can be read, and only what is needed', {skip}, async () => {
  for (const bad of ['..', 'Profile 1', '', 'Default/..', 'Default\\\\..']) await assert.rejects(page.eval(`chrome.velaPrivate.readBrowser('yandex', '${bad}')`), /No such profile/, bad);
  assert.ok(!JSON.stringify(await page.eval(`chrome.velaPrivate.readBrowser('chrome', 'Profile 1')`)).includes('marker'));
});
test('everything is moved, the other browser stays as it was', {skip}, async () => {
  const before = sums();
  const mine = await tiles();
  assert.equal(await press(), 'Готово. Перенесено: закладок: 3, страниц истории: 2, плиток Табло: 2.');
  assert.deepEqual(await tree(), ['Один Папка(Два)', 'Коллекции(Три)', ...(await tree()).slice(2)]);
  assert.deepEqual((await tiles()).slice(mine.length), ['https://one.example/', 'https://www.tile.example/']);
  const found = await until(async () => { const all = await page.eval(`chrome.history.search({text: 'example', startTime: 0, maxResults: 50}).then(all => all.map(p => [p.url, p.title, p.visitCount, Math.round((Date.now() - p.lastVisitTime) / 864e5)]).sort())`); return all.length >= 2 && all; }, 'history');
  assert.deepEqual(found, [['https://one.example/', 'Один', 7, 1], ['https://three.example/page', 'Страница', 2, 30]]);
  assert.deepEqual(sums(), before);
});
test('icons come with visited pages and with bookmarks', {skip}, async () => {
  const size = address => page.eval(`fetch('/_favicon/?size=16&pageUrl=' + encodeURIComponent('${address}')).then(r => r.arrayBuffer()).then(b => createImageBitmap(new Blob([b]))).then(async i => { const c = new OffscreenCanvas(16, 16).getContext('2d'); c.drawImage(i, 0, 0, 16, 16); return [...c.getImageData(8, 8, 1, 1).data].join(); })`);
  const none = await size('https://unknown.example/');
  for (const address of ['https://one.example/', 'https://two.example/x']) assert.notEqual(await size(address), none, address);
});
test('the second time adds nothing, the other profile only its own', {skip}, async () => {
  assert.equal(await press(), 'Нового не нашлось, всё уже здесь.');
  assert.equal(await press(JSON.stringify(['chrome', 'Profile 1'])), 'Готово. Перенесено: закладок: 1, плиток Табло: 1.');
  assert.equal((await tree())[0], 'Один Папка(Два) Счёт');
});
test('a spoiled history does not stop the rest', {skip}, async () => {
  writeFileSync(`${CHROME}/Profile 1/History`, 'not a database');
  await page.cdp('Page.reload');
  await until(() => page.eval(`document.documentElement.dataset.ready === ''`).catch(() => false), 'the page');
  assert.equal(await press(JSON.stringify(['chrome', 'Profile 1'])), 'Не удалось перенести: история. Закройте Google Chrome и попробуйте ещё раз.');
});
test('steps for the passwords change with the browser', {skip}, async () => {
  const steps = await page.eval(`(() => { const s = document.getElementById('guide'); return [...s.options].map(o => { s.value = o.value; s.dispatchEvent(new Event('change')); return document.querySelector('#steps code').textContent; }); })()`);
  assert.equal(new Set(steps).size >= 5, true);
  if (process.env.SHOTS) writeFileSync(`${process.env.SHOTS}/import.png`, Buffer.from((await page.cdp('Page.captureScreenshot')).data, 'base64'));
});
