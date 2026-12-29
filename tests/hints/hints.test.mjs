import assert from 'node:assert/strict';
import {existsSync, writeFileSync} from 'node:fs';
import test, {after, before} from 'node:test';
import {BUILT_IN, launch, REPO, sleep, until} from '../cdp.mjs';
import {after as closed, choose, compare} from '../../modules/core/hints/choose.js';
import {TIPS} from '../../modules/core/hints/tips.js';
import {clean, profile} from '../import/support.mjs';

const none = {browsers: []}, tips = [{id: 'a', since: '0.1.0'}, {id: 'b', since: '0.8.0'}, {id: 'c', since: '0.9.0'}];

test('versions are compared as numbers', () => {
  assert.ok(compare('0.10.0', '0.9.9') > 0 && compare('0.8', '0.8.0') === 0 && compare('0.7.2', '0.8.0') < 0);
});
test('a new user gets the offer, then one tip at a time, and nothing of the future', () => {
  let state = {version: '0.8.0', seen: [], offered: false};
  const offer = choose(state, '0.8.0', tips, {browsers: ['x']});
  assert.equal(offer.kind, 'import');
  state = closed(state, offer, '0.8.0');
  for (const id of ['a', 'b']) {
    const card = choose(state, '0.8.0', tips, {browsers: ['x']});
    assert.deepEqual([card.kind, card.tip.id], ['tip', id]);
    state = closed(state, card, '0.8.0');
  }
  assert.equal(choose(state, '0.8.0', tips, none), null);
});
test('after an update news come first, once', () => {
  let state = {version: '0.7.2', seen: [], offered: true};
  const card = choose(state, '0.8.0', tips, none);
  assert.deepEqual([card.kind, card.tips.map(tip => tip.id)], ['news', ['b']]);
  state = closed(state, card, '0.8.0');
  assert.equal(choose(state, '0.8.0', tips, none).tip.id, 'a');
  assert.deepEqual(choose(state, '0.9.0', tips, none).tips.map(tip => tip.id), ['c']);
});
test('every tip is complete and leads to a page that exists', () => {
  assert.equal(new Set(TIPS.map(tip => tip.id)).size, TIPS.length);
  for (const {id, since, title, text, link} of TIPS) {
    assert.ok(/^\d+\.\d+\.\d+$/.test(since) && title.length < 40 && text.length < 170, id);
    if (link && !link[1].startsWith('chrome:')) assert.ok(existsSync(`${REPO}/modules/core/${link[1].split('#')[0]}`), link[1]);
  }
});

const ID = 'chrome-extension://licifohjoibdhepofcjkfeopmfemedmi', ROOT = 'E:/BrowserSSD/profiles/test-hints-root', skip = !BUILT_IN;
let browser;
before(async () => {
  if (skip) return;
  clean(ROOT);
  profile(`${ROOT}/Yandex/YandexBrowser/User Data`, {bookmarks: {bookmark_bar: {type: 'folder', name: 'b', children: []}}});
  browser = await launch('hints', {args: [`--velum-import-root=${ROOT.replaceAll('/', '\\')}`]});
});
after(async () => { await browser?.close(); clean(ROOT); });
const card = page => page.eval(`document.querySelector('.hint-card h2')?.textContent`);
const wait = page => until(() => card(page), 'the card', 15000);
const shot = async (page, name) => { if (process.env.SHOTS) { await sleep(400); writeFileSync(`${process.env.SHOTS}/${name}.png`, Buffer.from((await page.cdp('Page.captureScreenshot')).data, 'base64')); } };
const restart = page => page.eval(`chrome.storage.session.remove('hints.shown')`);

test('the start page: the offer, one card for a start, tips, news and off', {skip}, async () => {
  const page = await browser.open(`${ID}/ntp/index.html`);
  assert.equal(await wait(page), 'Перенести ваши данные?');
  await shot(page, 'hint-import');
  assert.match(await page.eval(`document.querySelector('.hint-card .main').href`), /import\/index\.html\?from=yandex$/);
  await page.eval(`document.querySelector('.hint-card .later').click()`);
  const second = await browser.open(`${ID}/ntp/index.html`);
  await sleep(2500);
  assert.equal(await card(second), undefined);
  await restart(second);
  const third = await browser.open(`${ID}/ntp/index.html`);
  const first = await wait(third);
  assert.ok(TIPS.some(tip => tip.title === first), first);
  await shot(third, 'hint-tip');
  await third.eval(`document.querySelector('.hint-card .close').click()`);
  await third.eval(`chrome.storage.local.set({'hints.state': {version: '0.7.2', seen: [], offered: true}})`);
  await restart(third);
  const fourth = await browser.open(`${ID}/ntp/index.html`);
  assert.match(await wait(fourth), /^Новое в Velum \d/);
  await shot(fourth, 'hint-news');
  await fourth.eval(`document.querySelector('.hint-card .later').click()`);
  await until(() => fourth.eval(`chrome.storage.local.get('settings.hints').then(s => s['settings.hints']?.enabled === false)`), 'off');
  await restart(fourth);
  const fifth = await browser.open(`${ID}/ntp/index.html`);
  await sleep(2500);
  assert.equal(await card(fifth), undefined);
});
