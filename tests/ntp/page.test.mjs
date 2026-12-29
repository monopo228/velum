// The page in a real browser against local fixture sites. No outside network.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {writeFileSync} from 'node:fs';
import test, {after, before} from 'node:test';
import {sleep, until} from '../cdp.mjs';
import {start} from './browser.mjs';

const word = fill => Array.from({length: 6}, (_, i) => `<path fill="${fill}" d="M${i * 22} 0h14v30h-14z"/>`).join('');
const SITES = {
  '/wordmark/': `<title>Wordy | Home</title><style>:root{--brand:#7a1fd0}.logo{color:var(--brand)}</style>
    <header><a href="/wordmark/" class="logo" aria-label="Wordy"><svg viewBox="-20 -20 170 70">${word('currentColor')}<script>window.evil=1</script></svg></a></header>
    <img src="/leak.png" alt="partner logo">`,
  '/tablo/': `<title>Tablo</title><meta name="yandex-tableau-widget" content="logo=/white.svg, color=#58aa31"><meta name="theme-color" content="#fff">`,
  '/icon/': `<title>Iconic</title><link rel="apple-touch-icon" href="/app.svg">`,
  '/empty/': `<title>Пусто</title>`,
  '/entry/': '<title>Entry</title><script>location.href = `http://login.tile.localhost:${location.port}/app/`</script>',
  '/app/': `<title>Late</title><div id=r></div><script>setTimeout(()=>r.innerHTML='<header style="background:#0b5"><a href="/app/" class=logo><svg width=170 height=40 viewBox="0 0 130 30">${word('#fff')}</svg></a></header>',300)</script>`,
};
const FILES = {
  '/white.svg': `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 140 30">${word('#fff')}</svg>`,
  '/app.svg': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="12" fill="#c2185b"/><path fill="#fff" d="M20 18h10v28H20zM34 30h10v16H34z"/></svg>',
};
const requests = [];
let server, browser, page, origin;

before(async () => {
  server = createServer((request, response) => {
    requests.push({url: request.url, cookie: request.headers.cookie, referer: request.headers.referer});
    const [body, type] = SITES[request.url] ? [SITES[request.url], 'text/html; charset=utf-8'] : [FILES[request.url], 'image/svg+xml'];
    response.writeHead(body ? 200 : 404, {'content-type': type, 'set-cookie': 'id=1'});
    response.end(body);
  }).listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  origin = `http://127.0.0.1:${server.address().port}`;
  browser = await start('ntp');
  page = await browser.open(`${browser.base}ntp/index.html`);
});
after(async () => { await browser?.close(); server?.close(); });

const run = code => page.eval(`(async () => { const store = await import('./store.js'); ${code} })()`);
const labels = () => page.eval(`[...document.querySelectorAll('#grid .tile[data-id]')].map(t => t.querySelector('.label')?.textContent ?? t.title)`);
const item = path => run(`return Object.values(await store.readAll()).find(i => i.url?.endsWith('${path}'))`);
const designed = path => until(async () => { const i = await item(path); return i?.auto && i; }, `design of ${path}`);
const center = async (name, dx = 0.5) => page.eval(`(() => { const r = [...document.querySelectorAll('.tile')].find(t => t.title === '${name}' || t.querySelector('.label')?.textContent === '${name}').getBoundingClientRect(); return [r.left + r.width * ${dx}, r.top + r.height / 2]; })()`);
const mouse = (type, [x, y], extra = {}) => page.cdp('Input.dispatchMouseEvent', {type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1, ...extra});
async function dragTo(from, to) {
  await mouse('mousePressed', from);
  for (let i = 1; i <= 12; i++) {
    await mouse('mouseMoved', from.map((v, k) => v + (to[k] - v) * i / 12));
    await sleep(16);
  }
  await sleep(80);
  await mouse('mouseReleased', to);
  await sleep(450);
}
const key = async (name, code = name, modifiers = 0) => {
  for (const type of ['rawKeyDown', 'keyUp']) await page.cdp('Input.dispatchKeyEvent', {type, key: name, code, modifiers, windowsVirtualKeyCode: {Escape: 27, Delete: 46, F2: 113, ArrowRight: 39, ArrowLeft: 37, Home: 36, Enter: 13}[name]});
  await sleep(150);
};

// The copy for the next new tab is written a little after a change.
const saved = condition => until(() => page.eval(`(({data, settings}) => ${condition})(JSON.parse(localStorage.getItem('ntp.snapshot')))`), `snapshot with ${condition}`);

test('the first page: soft colours, a new picture every time and a clock', async () => {
  await until(() => page.eval(`performance.getEntriesByName('ntp-ready').length > 0`), 'page');
  assert.deepEqual(await page.eval(`[document.documentElement.dataset.theme, document.getElementById('clock').hidden, /^[0-9]{2}:[0-9]{2}$/.test(document.getElementById('clock').textContent)]`), ['soft', false, true]);
  await until(() => page.eval(`JSON.parse(localStorage.getItem('ntp.snapshot'))?.settings.shuffle === 'open'`), 'snapshot');
  // The rest looks at one unchanging page.
  await page.eval(`import('../shared/settings.js').then(s => s.save('ntp', {shuffle: 'off', theme: 'auto', clock: false}))`);
  await saved(`settings.shuffle === 'off' && !settings.clock`);
});

test('no sites are added by themselves', async () => {
  await until(() => page.eval(`!document.getElementById('empty').hidden`), 'empty page');
  assert.deepEqual(await labels(), []);
});

test('a site is added through the dialog and gets its look', async () => {
  await page.eval(`document.getElementById('first').click()`);
  await until(() => page.eval(`!!document.querySelector('dialog input[name=url]')`), 'dialog');
  await page.eval(`document.querySelector('dialog input[name=url]').value = '${origin}/wordmark/'; document.querySelector('dialog form').requestSubmit()`);
  const {auto} = await designed('/wordmark/');
  assert.deepEqual([auto.kind, auto.bg, auto.fg, auto.mono, auto.showName, auto.name], ['wordmark', '#7a1fd0', '#ffffff', true, false, 'Wordy']);
  assert.ok(Math.abs(auto.ratio - 124 / 30) < 0.25, `margins are trimmed: ${auto.ratio}`);
  assert.equal(await page.eval('window.evil'), undefined);
  assert.equal(await run(`const {getAsset} = await import('./assets.js'); return (await (await getAsset('${auto.logo}')).text()).includes('script')`), false);
});

test('the sites offered: visited ones first, then well-known, none twice', async () => {
  const offered = await page.eval(`(async () => {
    const {suggest} = await import('./adder.js');
    const at = (url, visitCount, lastVisitTime) => ({url, visitCount, lastVisitTime});
    const {popular, recent} = suggest([at('https://pumps.example/a', 9, 1), at('https://pumps.example/b', 9, 2), at('https://vk.com/feed', 5, 4),
      at('https://once.example/', 1, 5), at('https://github.com/x', 50, 6), at('chrome://settings/', 99, 9)], ['https://github.com/', 'https://www.google.com/']);
    return {popular: popular.map(s => s.name), recent: recent.map(s => s.name), url: popular[0].url};
  })()`);
  assert.deepEqual(offered.popular.slice(0, 3), ['pumps.example', 'ВКонтакте', 'YouTube']);
  assert.equal(offered.url, 'https://pumps.example/');
  assert.deepEqual(offered.recent, ['once.example', 'ВКонтакте', 'pumps.example']);
  assert.ok(!offered.popular.includes('GitHub') && !offered.popular.includes('Google') && offered.popular.includes('Google Карты'));
  assert.equal(offered.popular.filter(name => name === 'ВКонтакте').length, 1);
});

test('an offered site is added by a press and taken back by another', async () => {
  const before = (await labels()).length;
  await page.eval(`document.getElementById('add').click()`);
  await until(() => page.eval(`!!document.querySelector('dialog[open] .offer')`), 'offers');
  const press = state => page.eval(`document.querySelector('dialog[open] .offer').click()`).then(() => until(() => page.eval(`document.querySelector('dialog[open] .offer').getAttribute('aria-pressed') === '${state}'`), `pressed ${state}`));
  await press(true);
  await until(async () => (await labels()).length === before + 1, 'tile');
  await press(false);
  await until(async () => (await labels()).length === before, 'no tile');
  await page.eval(`document.querySelector('dialog[open] form').requestSubmit()`);
  await until(() => page.eval(`!document.querySelector('dialog[open]')`), 'closed');
});

test('Tablo metadata, app icon and bare page', async () => {
  await run(`for (const p of ['/tablo/', '/icon/', '/empty/']) await store.add({url: '${origin}' + p})`);
  const [tablo, icon, empty] = [await designed('/tablo/'), await designed('/icon/'), await designed('/empty/')];
  assert.deepEqual([tablo.auto.source, tablo.auto.bg, tablo.auto.showName], ['tableau', '#58aa31', false]);
  assert.deepEqual([icon.auto.kind, icon.auto.bg, icon.auto.showName], ['icon', '#c2185b', true]);
  assert.deepEqual([empty.auto.kind, empty.auto.name], ['text', 'Пусто']);
  assert.ok(requests.every(r => !r.cookie && !r.referer), 'no cookies or referrer');
  assert.deepEqual(await labels(), ['Wordy', 'Tablo', 'Iconic', 'Пусто']);
});

test('the mouse reorders tiles and makes folders; a drag does not open a site', async () => {
  await dragTo(await center('Wordy'), await center('Iconic', 0.9));
  assert.deepEqual(await labels(), ['Tablo', 'Iconic', 'Wordy', 'Пусто']);
  await dragTo(await center('Пусто'), await center('Tablo', 0.1));
  assert.deepEqual(await labels(), ['Пусто', 'Tablo', 'Iconic', 'Wordy']);
  await dragTo(await center('Wordy'), await center('Iconic'));
  assert.deepEqual(await labels(), ['Пусто', 'Tablo', 'Папка']);
  assert.equal(await page.eval('location.pathname'), '/ntp/index.html');
  assert.equal(await page.eval(`document.documentElement.className`), '');
});

test('a tile leaves an open folder when dropped outside', async () => {
  const at = await center('Папка');
  await mouse('mousePressed', at);
  await mouse('mouseReleased', at);
  await until(() => page.eval(`document.querySelectorAll('.folder-view .tile[data-id]').length === 2`), 'open folder');
  await sleep(100);
  if (process.env.SHOTS) await shot('folder');
  const from = await page.eval(`(() => { const r = document.querySelector('.folder-view .tile').getBoundingClientRect(); return [r.left + 50, r.top + 50]; })()`);
  await dragTo(from, [from[0], 860]);
  await key('Escape');
  assert.deepEqual(await labels(), ['Пусто', 'Tablo', 'Папка', 'Iconic']);
});

const order = expected => until(async () => (await labels()).join() === expected.join(), `order ${expected}`);
test('keyboard: focus, move, pin, delete, undo', async () => {
  await page.eval(`document.querySelector('.tile').focus()`);
  await key('ArrowRight');
  assert.equal(await page.eval('document.activeElement.title'), 'Tablo');
  await key('ArrowRight', 'ArrowRight', 2 | 8);
  await order(['Пусто', 'Папка', 'Tablo', 'Iconic']);
  assert.equal(await page.eval('document.activeElement.title'), 'Tablo');
  await key('з', 'KeyP');
  await order(['Tablo', 'Пусто', 'Папка', 'Iconic']);
  assert.equal(await page.eval('document.activeElement.title'), 'Tablo');
  await key('Delete');
  await order(['Пусто', 'Папка', 'Iconic']);
  await page.eval(`document.querySelector('.toast button').click()`);
  await until(async () => (await labels()).length === 4, 'undo');
});

test('editor: manual changes lock the tile and survive detection', async () => {
  await page.eval(`[...document.querySelectorAll('.tile')].find(t => t.title === 'Iconic').focus()`);
  await key('F2');
  await until(() => page.eval(`!!document.querySelector('.editor')`), 'editor');
  await sleep(100);
  if (process.env.SHOTS) await shot('editor');
  await page.eval(`(() => { const name = document.querySelector('.editor input[type=text]'); name.value = 'Моё'; name.dispatchEvent(new Event('input'));
    document.querySelector('.editor .swatch[title="#f2b705"]').click(); })()`);
  assert.equal(await page.eval(`document.querySelector('.preview [role=switch]').checked`), true);
  await page.eval(`document.querySelector('dialog form').requestSubmit()`);
  await until(async () => (await item('/icon/')).locked, 'saved');
  await run(`const i = Object.values(await store.readAll()).find(i => i.url?.endsWith('/icon/')); await store.setAuto(i.id, {bg: '#000000'}, i.url)`);
  const saved = await item('/icon/');
  assert.deepEqual([saved.custom.name, saved.custom.bg, saved.auto.bg], ['Моё', '#f2b705', '#c2185b']);
  assert.ok((await labels()).includes('Моё'));
});

test('editor: own logo and re-detection', async () => {
  await page.eval(`[...document.querySelectorAll('.tile')].find(t => t.title === 'Пусто').focus()`);
  await key('F2');
  await until(() => page.eval(`!!document.querySelector('.editor')`), 'editor');
  await page.eval(`(async () => {
    const c = new OffscreenCanvas(300, 300); const x = c.getContext('2d'); x.fillStyle = '#0a7'; x.fillRect(100, 130, 100, 40);
    const files = new DataTransfer(); files.items.add(new File([await c.convertToBlob()], 'l.png', {type: 'image/png'}));
    document.querySelector('.preview > .box').dispatchEvent(new DragEvent('drop', {dataTransfer: files, bubbles: true, cancelable: true})); })()`);
  await until(() => page.eval(`!!document.querySelector('.preview .logo')`), 'uploaded logo');
  await page.eval(`document.querySelector('dialog form').requestSubmit()`);
  const {custom} = await until(async () => { const i = await item('/empty/'); return i.custom.logo && i; }, 'saved logo');
  assert.ok(Math.abs(custom.ratio - 2.5) < 0.1);
  assert.equal(custom.bg, '#00aa77');
  await until(() => page.eval(`!document.querySelector('dialog') && document.activeElement.title === 'Пусто'`), 'focus back on the tile');

  await key('F2');
  await until(() => page.eval(`!!document.querySelector('.editor')`), 'editor');
  await page.eval(`(() => { document.querySelector('.preview [role=switch]').click(); [...document.querySelectorAll('.preview button')].find(b => b.textContent === 'Определить заново').click(); })()`);
  await until(() => page.eval(`!document.querySelector('.preview .logo')`), 're-detected');
  await page.eval(`document.querySelector('dialog form').requestSubmit()`);
  await until(async () => !(await item('/empty/')).custom.logo, 'override removed');
});

test('settings apply at once', async () => {
  assert.equal(await page.eval(`document.getElementById('search').hidden && document.getElementById('clock').hidden`), true);
  await page.eval(`document.getElementById('settings').click()`);
  await until(() => page.eval(`!!document.querySelector('dialog.side')`), 'panel');
  const flip = label => page.eval(`[...document.querySelectorAll('dialog .check')].find(l => l.textContent === '${label}').querySelector('input').click()`);
  await flip('Строка поиска');
  await flip('Часы');
  await flip('Плитка «Добавить»');
  await page.eval(`(() => { const s = [...document.querySelectorAll('dialog .field')].find(l => l.textContent.startsWith('Столбцов')).querySelector('input'); s.value = '3'; s.dispatchEvent(new Event('input')); })()`);
  await until(() => page.eval(`!document.getElementById('search').hidden && !document.getElementById('clock').hidden && !document.querySelector('.add')`), 'toggles');
  await until(() => page.eval(`getComputedStyle(document.getElementById('grid')).gridTemplateColumns.split(' ').length === 3`), 'columns');
  if (process.env.SHOTS) await shot('settings');
  await key('Escape');
});

test('tiles keep their places in a window of any size', async () => {
  const layout = () => page.eval(`(() => { const r = [...document.querySelectorAll('#grid .cell')].map(c => c.getBoundingClientRect());
    const rank = key => { const all = [...new Set(r.map(b => Math.round(b[key])))].sort((a, b) => a - b); return r.map(b => all.indexOf(Math.round(b[key]))); };
    return {places: rank('x').map((x, i) => [x, rank('y')[i]]), wide: document.documentElement.scrollWidth <= innerWidth, width: Math.round(r[0].width), height: Math.round(r[0].height)}; })()`);
  const set = values => page.eval(`import('../shared/settings.js').then(s => s.save('ntp', ${JSON.stringify(values)}))`).then(() => sleep(200));
  await set({columns: 2, rows: 2, fill: false});
  const seen = [];
  for (const [width, height] of [[1900, 1000], [1200, 500], [700, 900], [360, 600]]) {
    await page.cdp('Emulation.setDeviceMetricsOverride', {width, height, deviceScaleFactor: 1, mobile: false});
    await sleep(120);
    seen.push(await layout());
  }
  for (const each of seen) {
    assert.deepEqual(each.places, seen[0].places);
    assert.ok(each.wide, 'no sideways scrolling');
  }
  assert.ok(seen[0].width > seen[3].width);
  await page.cdp('Emulation.setDeviceMetricsOverride', {width: 1200, height: 800, deviceScaleFactor: 1, mobile: false});
  await set({fill: true});
  const full = await layout();
  assert.ok(full.width > 560 && full.width < 600, `fills the width: ${full.width}`);
  await page.cdp('Emulation.clearDeviceMetricsOverride');
  await set({fill: false});
});

test('an opened page improves its tile', async () => {
  await run(`await store.add({url: '${origin}/app/'})`);
  assert.equal((await designed('/app/')).auto.kind, 'text');
  await until(() => page.eval(`chrome.storage.local.get('ntp.wanted').then(r => Object.keys(r['ntp.wanted'] ?? {}).length > 0)`), 'wanted list');
  await browser.open(`${origin}/app/`);
  const {auto} = await until(async () => { const i = await item('/app/'); return i.auto.live && i; }, 'live look', 8000);
  assert.deepEqual([auto.kind, auto.source, auto.bg, auto.fg], ['wordmark', 'live', '#00bb55', '#ffffff']);
});

test('a site that sends visitors to a neighbouring address still gives its logo', async () => {
  const entry = origin.replace('127.0.0.1', 'tile.localhost') + '/entry/';
  await run(`await store.add({url: '${entry}'})`);
  await designed('/entry/');
  await until(() => page.eval(`chrome.storage.local.get('ntp.wanted').then(r => Object.values(r['ntp.wanted'] ?? {}).includes('tile.localhost'))`), 'wanted list');
  await browser.open(entry);
  const {auto} = await until(async () => { const i = await item('/entry/'); return i.auto.live && i; }, 'live look', 8000);
  assert.deepEqual([auto.kind, auto.source], ['wordmark', 'live']);
  await run(`for (const i of Object.values(await store.readAll())) if (i.url?.includes('/entry/')) await store.remove(i.id)`);
});

test('a small picture is drawn no larger than it stays clear', async () => {
  await run(`const {putAsset} = await import('./assets.js');
    const small = new OffscreenCanvas(24, 24), x = small.getContext('2d'); x.fillStyle = '#e11'; x.fillRect(3, 3, 8, 18); x.fillStyle = '#13c'; x.fillRect(14, 3, 7, 18);
    const big = new OffscreenCanvas(128, 128), y = big.getContext('2d'); y.imageSmoothingQuality = 'high'; y.drawImage(small, 0, 0, 128, 128);
    const i = await store.add({url: '${origin}/old-blur/'});
    await store.setAuto(i.id, {v: 2, kind: 'icon', logo: await putAsset(await big.convertToBlob()), ratio: 1, mono: false, bg: '#ffffff', fg: '#111111', name: 'old-blur', showName: false, quality: 60, source: 'browser'}, i.url);`);
  const tab = await browser.open(`${browser.base}ntp/index.html`);
  await until(async () => (await item('/old-blur/')).auto?.v === 3, 'the look is checked', 15000);
  const {auto} = await item('/old-blur/');
  if (auto.logo) assert.ok(auto.px < 60, String(auto.px));
  const width = await tab.eval(`document.querySelector('.tile[title=old-blur] .logo')?.getBoundingClientRect().width ?? 0`);
  assert.ok(width < 75, String(width));
  await run(`for (const i of Object.values(await store.readAll())) if (i.url?.includes('/old-')) await store.remove(i.id)`);
});

test('a palette and a scene are picked in the settings and painted first next time', async () => {
  await page.eval(`document.getElementById('settings').click()`);
  await until(() => page.eval(`document.querySelectorAll('.palettes .preset').length > 10`), 'samples');
  await page.eval(`(() => { for (const v of ['dusk', 'current']) document.querySelector('.palettes [data-value=' + v + ']').click(); })()`);
  await until(() => page.eval(`document.documentElement.dataset.palette === 'dusk' && document.documentElement.dataset.scene === 'current'`), 'look');
  assert.match(await page.eval(`getComputedStyle(document.body, '::before').maskImage`), /current\.svg/);
  await key('Escape');
  await saved(`data.palette === 'dusk' && data.scene === 'current'`);
  await page.eval(`import('../shared/settings.js').then(s => s.save('ntp', {palette: 'sea', scene: 'wave'}))`);
});

test('a new look every time keeps the brightness and paints the window', async () => {
  const state = () => page.eval(`(({palette, scene, theme}) => [palette, scene, theme])(document.documentElement.dataset)`);
  await page.eval(`import('../shared/settings.js').then(s => s.save('ntp', {shuffle: 'open', theme: 'soft'}))`);
  await saved(`settings.shuffle === 'open' && data.theme === 'soft'`);
  // Another page may have been opened after this one: the last look is in the storage.
  let last = await page.eval(`(look => [look.palette, look.scene])(JSON.parse(localStorage.getItem('ntp.look')))`);
  for (let i = 0; i < 4; i++) {
    await page.eval('window.old = true; location.reload()');
    await until(() => page.eval(`!window.old && performance.getEntriesByName('ntp-ready').length > 0`), 'page');
    const next = await state();
    assert.notEqual(next[0], last[0]);
    assert.notEqual(next[1], last[1]);
    assert.equal(next[2], 'soft');
    assert.equal(await page.eval(`document.querySelector('meta[name=theme-color]').content === getComputedStyle(document.documentElement).backgroundColor`), true);
    last = next;
  }
  await page.eval(`import('../shared/settings.js').then(s => s.save('ntp', {shuffle: 'start'}))`);
  await saved(`settings.shuffle === 'start'`);
  last = await state();
  await page.eval('window.old = true; location.reload()');
  await until(() => page.eval(`!window.old && performance.getEntriesByName('ntp-ready').length > 0`), 'page');
  assert.deepEqual(await state(), last);
  await page.eval(`import('../shared/settings.js').then(s => s.save('ntp', {shuffle: 'off', theme: 'auto'}))`);
  await until(async () => (await state())[0] === 'sea', 'the chosen look');
});

test('a sheet of icons kept by an older engine is redone, a good logo is not', async () => {
  await run(`const {putAsset} = await import('./assets.js');
    const draw = async rects => { const c = new OffscreenCanvas(290, 90), x = c.getContext('2d'); x.fillStyle = '#fff'; for (const r of rects) x.fillRect(...r); return putAsset(await c.convertToBlob()); };
    const sheet = await draw([...Array(24)].map((_, i) => [10 + i % 9 * 30, 10 + (i / 9 | 0) * 30, 7, 7]));
    const good = await draw([[10, 20, 270, 50]]);
    for (const [path, logo] of [['old-sheet', sheet], ['old-good', good]]) {
      const i = await store.add({url: '${origin}/' + path + '/'});
      await store.setAuto(i.id, {v: 1, kind: 'custom', logo, ratio: 3, mono: false, bg: '#003355', fg: '#ffffff', name: path, showName: false, quality: 90, source: 'live', live: true}, i.url);
    }`);
  const ids = [(await item('/old-sheet/')).auto?.logo, (await item('/old-good/')).auto?.logo];
  await browser.open(`${browser.base}ntp/index.html`);
  await until(async () => (await item('/old-good/')).auto?.v === 3 && (await item('/old-sheet/')).auto?.v === 3, 'both are checked', 25000);
  assert.equal((await item('/old-good/')).auto.logo, ids[1]);
  assert.notEqual((await item('/old-sheet/')).auto.logo, ids[0]);
  await run(`for (const i of Object.values(await store.readAll())) if (i.url?.includes('/old-')) await store.remove(i.id)`);
});

test('the next tab paints tiles from the snapshot', async () => {
  await sleep(900);
  const count = (await labels()).length;
  const next = await browser.open(`${browser.base}ntp/index.html`);
  const result = await next.eval(`({tiles: document.querySelectorAll('#grid .tile[data-id]').length, saved: !!window.ntpSnapshot,
    first: Math.round(performance.getEntriesByName('ntp-first-tiles')[0].startTime), ready: Math.round(performance.getEntriesByName('ntp-ready')[0].startTime),
    paint: Math.round(performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? 0),
    remote: performance.getEntriesByType('resource').filter(r => /^http/.test(r.name)).length})`);
  console.log('    timing, ms:', JSON.stringify(result));
  assert.equal(result.tiles, count);
  assert.ok(result.saved);
  assert.equal(result.remote, 0);
});

async function shot(name) {
  const {data} = await page.cdp('Page.captureScreenshot', {format: 'png'});
  writeFileSync(`${process.env.SHOTS}/${name}.png`, Buffer.from(data, 'base64'));
}
