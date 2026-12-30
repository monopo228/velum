// Rates of currencies when their source does not answer.
import {after, before, test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {BROWSER, BUILT_IN, launch, until} from '../cdp.mjs';
import {menuTools, words} from '../native/menu.mjs';

const release = BROWSER.replaceAll('\\', '/').includes('/release/');
const options = {skip: (!BUILT_IN || release) && 'needs the switch of the dev build', timeout: 60000};
const PAGE = 'data:text/html,<meta charset=utf-8><p id=money>$100<p id=unit>5 ft 11 in';
let server, origin, asked = 0;

before(async () => {
  // "/broken" says 500, "/silent" never answers.
  server = createServer((request, response) => { asked++; if (request.url === '/broken') response.writeHead(500).end('no'); }).listen(0, '127.0.0.1');
  await new Promise(ok => server.once('listening', ok));
  origin = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.closeAllConnections(); server.close(); });

async function inBrowser(source, localState, use) {
  const browser = await launch('selection-rates', {headed: true, localState, args: ['--lang=ru', '--window-size=900,900', '--window-position=40,20', `--velum-rates=${origin}${source}`]});
  const menu = await menuTools(browser);
  try {
    const control = await browser.open('chrome-extension://licifohjoibdhepofcjkfeopmfemedmi/hints/index.html');
    await control.eval(`chrome.velaPrivate.setSelectionOptions({main: 'RSD', second: 'EUR'})`);
    await use(menu, await browser.open(PAGE));
  } finally { menu.end(); await browser.close(); }
}

test('no internet from the beginning: it is said, the rest works', options, () => inBrowser('/broken', undefined, async (menu, page) => {
  await menu.openMenu('money', page);
  const names = await until(async () => { const now = words(await menu.menuItems()); return now.some(name => name.includes('Курс не получен')) && now; }, 'the message');
  assert.ok(names.some(name => name.startsWith('Копировать')), names.join('|'));
  await menu.closeMenu();
  assert.ok(words(await menu.openMenu('unit', page)).includes('Другие единицы: 180,3 см'));
  await menu.closeMenu();
}));

test('no internet later: the last rate with its date, and the menu does not wait', options, () => {
  const all = Object.fromEntries('USD GBP RUB CHF JPY TRY CNY PLN CZK SEK NOK DKK HUF RON CAD AUD INR KRW UAH BAM'.split(' ').map(code => [code, {value: 1.2, date: '2026-12-01'}]));
  const localState = {vela: {currency_rates: {checked: '13440000000000000', rates: {...all, EUR: {value: 1, date: '2026-12-01'}, RSD: {value: 120, date: '2026-12-01'}}}}};
  return inBrowser('/silent', localState, async (menu, page) => {
    const before = asked, names = words(await menu.openMenu('money', page));
    assert.ok(names.includes('Валюта · курс на 01.12.2026: 10 000 RSD'), names.join('|'));
    assert.equal(asked, before + 1, 'a new rate is asked for meanwhile');
    await menu.closeMenu();
  });
});
