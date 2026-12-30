// What the context menu says about the selected text, in the real menu of the browser.
import {after, before, test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {BROWSER, BUILT_IN, launch, until} from '../cdp.mjs';
import {menuTools, words} from '../native/menu.mjs';

// The switch for the rates is not in the release.
const release = BROWSER.replaceAll('\\', '/').includes('/release/');
const options = {skip: !BUILT_IN && 'needs our own build', timeout: 60000};
const CORE = 'chrome-extension://licifohjoibdhepofcjkfeopmfemedmi';
const RATES = {RSD: 120, USD: 1.2, GBP: .8, RUB: 90, CHF: .9, JPY: 180, TRY: 50, CNY: 8, PLN: 4, CZK: 24, SEK: 11, NOK: 11, DKK: 7.46, HUF: 390, RON: 5, CAD: 1.6, AUD: 1.7, INR: 100, KRW: 1600, UAH: 50, BAM: 1.95583};
let browser, server, origin, menu, page, control, rateRequests = [];

const PAGE = `<!doctype html><html lang="en"><meta charset="utf-8"><title>menu</title><style>body{font:20px sans-serif;margin:20px}p,input,textarea{display:block;margin:14px 0;width:420px}</style>
<p id="money">$100</p><p id="rsd">1.500 RSD</p><p id="unit">5 ft 11 in</p><p id="math">1250 * 12</p><p id="time">10:00 AM UTC+9</p><p id="phone">+381 11 3026100</p><p id="email">info@example.com</p>
<p id="place">44.8125, 20.4612</p><p id="address">1600 Pennsylvania Avenue NW, Washington, DC 20500</p><p id="serbian">Ђорђе је дошао кући</p><p id="text">an ordinary sentence</p>
<input id="field" value="Ђорђе је дошао"><input id="secret" type="password" value="100 USD"><textarea id="area">75 °F</textarea>`;

const clipboard = () => control.eval('navigator.clipboard.readText()');

before(async () => {
  if (!BUILT_IN) return;
  server = createServer((request, response) => {
    if (request.url === '/rates') {
      rateRequests.push(request.headers);
      const date = new Date().toISOString().slice(0, 10);
      return setTimeout(() => { response.writeHead(200, {'content-type': 'application/json'});
        response.end(JSON.stringify(Object.entries(RATES).map(([quote, rate]) => ({date, base: 'EUR', quote, rate})))); }, 400);
    }
    response.writeHead(200, {'content-type': 'text/html'}); response.end(PAGE);
  }).listen(0, '127.0.0.1');
  await new Promise(ok => server.once('listening', ok));
  origin = `http://127.0.0.1:${server.address().port}`;
  browser = await launch('selection-menu', {headed: true, args: ['--lang=ru', ...process.env.VELA_ARGS?.split(' ') ?? [], '--window-size=900,900', '--window-position=40,20', `--velum-rates=${origin}/rates`]});
  menu = await menuTools(browser);
  control = await browser.open(`${CORE}/hints/index.html`);
  await browser.send('Browser.grantPermissions', {permissions: ['clipboardReadWrite'], origin: CORE}).catch(() => {});
  await control.eval(`chrome.velaPrivate.setSelectionOptions({main: 'RSD', second: 'EUR', third: 'USD', system: 'metric'})`);
  page = await browser.open(origin);
});
after(async () => { menu?.end(); server?.close(); await browser?.close(); });

const openMenu = id => menu.openMenu(id, page), closeMenu = () => menu.closeMenu(), menuItems = () => menu.menuItems(), press = item => menu.press(item), native = (...args) => menu.native(...args);

test('money: two currencies, the rate is asked for once and says nothing about the amount', options, async () => {
  let items = await openMenu('money');
  assert.equal(rateRequests.length, release ? 0 : 1);
  if (!release) {
    const loading = items.find(({name}) => name.includes('Узнаю курс'));
    items = await until(async () => { const now = await menuItems(); return words(now).some(name => name.includes('10 000 RSD')) && now; }, 'the rate');
    // Nothing moves when the rate comes.
    if (loading) assert.equal(items.find(({name}) => name.includes('RSD')).y, loading.y);
    const names = words(items);
    assert.match(names.find(name => name.includes('RSD')), /^Валюта · курс на \d\d\.\d\d\.\d{4}: 10 000 RSD$/);
    assert.ok(names.includes('83,33 EUR'), names.join('|'));
    assert.equal(rateRequests[0].cookie, undefined);
  }
  assert.ok(words(items).includes('Перевести') && !words(items).some(name => name.startsWith('Перевод')), 'a number is not sent for translation');
  if (process.env.VELA_SHOTS) native('shot', items[0].handle, `${process.env.VELA_SHOTS}/menu-money.png`);
  await closeMenu();
  items = await openMenu('rsd');
  if (!release) assert.ok(words(items).some(name => name.endsWith('12,50 EUR')) && words(items).includes('15 USD'), words(items).join('|'));
  assert.equal(rateRequests.length, release ? 0 : 1, 'kept');
  await closeMenu();
});
test('units, a calculation and time: the answer is copied with a press', options, async () => {
  const local = new Date('2026-12-30T01:00:00Z');
  for (const [id, wanted] of [['unit', /^Другие единицы: 180,3 см$/], ['math', /^Результат: 15 000$/], ['area', /^Другие единицы: 23,9 °C$/], ['time', new RegExp(`^По вашему времени: 0?${local.getHours()}:00`)]]) {
    const items = await openMenu(id), item = items.find(({name}) => wanted.test(name.replaceAll('\u00A0', ' ')));
    assert.ok(item, `${id}: ${words(items).join('|')}`);
    if (process.env.VELA_SHOTS) native('shot', item.handle, `${process.env.VELA_SHOTS}/menu-${id}.png`);
    await press(item);
    await browser.send('Target.activateTarget', {targetId: control.targetId});
    await until(async () => item.name.endsWith(await clipboard().catch(() => '?')), `${id} is copied`);
    await browser.send('Target.activateTarget', {targetId: page.targetId});
  }
});
test('phone, email, place and address', options, async () => {
  for (const [id, wanted] of [['phone', 'Копировать номер: +381 11 3026100'], ['email', 'Написать письмо: info@example.com'], ['place', 'Показать на карте: 44.81250, 20.46120'],
    ['address', 'Показать на карте: 1600 Pennsylvania Avenue NW, Washington, DC 20500']]) {
    const names = words(await openMenu(id));
    assert.ok(names.includes(wanted), `${id}: ${names.join('|')}`);
    if (process.env.VELA_SHOTS) native('shot', (await menuItems())[0].handle, `${process.env.VELA_SHOTS}/menu-${id}.png`);
    await closeMenu();
  }
  const before = (await browser.targets()).length;
  await press((await openMenu('place')).find(({name}) => name.startsWith('Показать на карте')));
  const map = await until(async () => (await browser.targets()).find(({url}) => /google\.[a-z.]+\/(maps|sorry)|consent\.google/.test(url)), 'the map');
  assert.ok((await browser.targets()).length > before && /44\.8125/.test(decodeURIComponent(map.url)), map.url);
  await browser.send('Target.closeTarget', {targetId: map.targetId});
});
test('the coloured search still searches, and the keyboard reaches the cards', options, async () => {
  await press((await openMenu('unit')).find(({name}) => name.startsWith('Найти "5 ft 11 in"')));
  const found = await until(async () => (await browser.targets()).find(({type, url}) => type === 'page' && /5(\+|%20)ft(\+|%20)11/.test(url)), 'the search');
  await browser.send('Target.closeTarget', {targetId: found.targetId});
  await browser.send('Target.activateTarget', {targetId: control.targetId});
  await control.eval(`navigator.clipboard.writeText('before')`);
  await browser.send('Target.activateTarget', {targetId: page.targetId});
  await openMenu('unit');
  // From the bottom: "Translate", then the card.
  const main = native('list').match(/\((\d+), 'Chrome_WidgetWin_1', '[^']/)[1];
  native('key', main, '0x26', '0x26', '0x0D');
  await until(async () => !(await menuItems()).length, 'closed by Enter');
  await browser.send('Target.activateTarget', {targetId: control.targetId});
  await until(async () => (await clipboard().catch(() => '')).replace('\u00A0', ' ') === '180,3 см', 'copied with the keyboard');
  await browser.send('Target.activateTarget', {targetId: page.targetId});
});
test('Serbian letters: copied on a page, replaced in a field and undone', options, async () => {
  assert.ok(words(await openMenu('serbian')).includes('Копировать латиницей: Đorđe je došao kući'));
  await closeMenu();
  await press((await openMenu('field')).find(({name}) => name.startsWith('Заменить на латиницу')));
  await until(() => page.eval(`field.value === 'Đorđe je došao'`), 'replaced');
  await page.eval(`document.execCommand('undo')`);
  assert.equal(await page.eval('field.value'), 'Ђорђе је дошао');
});
test('nothing for an ordinary text, a password and when it is switched off', options, async () => {
  const extra = /Валюта|единицы|Результат|времени|номер|письмо|карте|латиниц|кириллиц/;
  for (const id of ['text', 'secret']) {
    const names = words(await openMenu(id));
    assert.ok(!names.some(name => extra.test(name)), names.join('|'));
    await closeMenu();
  }
  await control.eval(`chrome.velaPrivate.setSelectionOptions({enabled: false})`);
  const names = words(await openMenu('unit'));
  assert.ok(!names.some(name => extra.test(name)), names.join('|'));
  await closeMenu();
  await control.eval(`chrome.velaPrivate.setSelectionOptions({enabled: true, units: false})`);
  assert.ok(!words(await openMenu('unit')).some(name => extra.test(name)));
  await closeMenu();
  await control.eval(`chrome.velaPrivate.setSelectionOptions({units: true})`);
});
