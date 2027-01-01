// The see-through look: the choice in the settings, and what windows are made of.
import assert from 'node:assert/strict';
import {execFileSync, spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import test, {after} from 'node:test';
import {launch, sleep, until} from '../cdp.mjs';

const UI = path.join(import.meta.dirname, 'ui.py');
const ui = (...a) => execFileSync('py', ['-3.14', '-I', '-X', 'utf8', UI, ...a.map(String)], {encoding: 'utf8'});
const windows = b => [...ui(b.pid, 'list').matchAll(/\((\d+), '([^']*)', '([^']*)', \((-?\d+), (-?\d+), (\d+), (\d+)\)/g)].map(m => ({id: m[1], cls: m[2], title: m[3], box: m.slice(4).map(Number)}));
// 3 is the blurred background, 2 the usual one of Windows.
const backdrop = id => Number(execFileSync('py', ['-3.14', '-I', '-c', `import ctypes as C,ctypes.wintypes as W\nv=C.c_int();C.windll.dwmapi.DwmGetWindowAttribute(W.HWND(${id}),38,C.byref(v),4);print(v.value)`], {encoding: 'utf8'}));
const browsers = [];
const open = async (name, options) => { const b = await launch(name, {headed: true, args: ['--window-position=200,130'], ...options}); browsers.push(b); return b; };
const FIND = id => `(() => { const find = root => { for (const e of root.querySelectorAll('*')) { if (e.id === '${id}') return e; const x = e.shadowRoot && find(e.shadowRoot); if (x) return x; } }; return find(document); })()`;
after(async () => { for (const b of browsers) await b.close().catch(() => {}); });

const main = b => windows(b).find(w => w.cls === 'Chrome_WidgetWin_1').id;
const level = name => state(name).glass_level;
const row = page => page.eval(`(() => { const e = ${FIND('velaGlass')}, s = e?.shadowRoot.querySelector('select'); return s && [[...s.options].filter(o => !o.hidden && !o.disabled).map(o => o.text.trim()), s.selectedOptions[0]?.text.trim(), !!${FIND('velaGlassRestart')}]; })()`);
const choose = (page, value) => page.eval(`(() => { const s = ${FIND('velaGlass')}.shadowRoot.querySelector('select'); s.value = '${value}'; s.dispatchEvent(new Event('change', {bubbles: true})); })()`);
const NAMES = ['Выключена', 'Обычная', 'Усиленная'];
test('the usual look is on by default, others are chosen in the settings', async () => {
  const b = await open('glass-default');
  assert.equal(backdrop(main(b)), 3);
  const page = await b.open('chrome://settings/appearance');
  await until(async () => (await row(page))?.[1], 'row');
  assert.deepEqual(await row(page), [NAMES, 'Обычная', false]);
  await choose(page, 2);
  await until(async () => (await row(page))[2], 'button of the restart');
  await choose(page, 1);
  await until(async () => !(await row(page))[2], 'no button');
  await choose(page, 0);
  await until(async () => (await row(page))[2], 'button again');
  await b.close();
  assert.equal(level('glass-default'), 0);
  const again = await open('glass-default', {keep: true});
  assert.equal(backdrop(main(again)), 2);
});
test('the choice made in 0.11.0 is kept', async () => {
  for (const [old, now, look] of [[false, 0, 2], [true, undefined, 3]]) {
    const b = await open('glass-old', {localState: {vela: {glass: old}}});
    assert.equal(backdrop(main(b)), look);
    await b.close();
    assert.deepEqual([level('glass-old'), state('glass-old').glass], [now, undefined]);
  }
});
for (const chosen of [1, 2]) test(`the window, a menu and a bubble are see-through and work: ${NAMES[chosen]}`, async () => {
  const b = await open(`glass-on${chosen}`, {localState: {vela: {glass_level: chosen}}});
  const main = windows(b).find(w => w.cls === 'Chrome_WidgetWin_1');
  assert.equal(backdrop(main.id), 3);
  await b.open('data:text/html,<title>x</title><body style="background:orange">text'); await sleep(400);
  ui(b.pid, 'click', main.id, 500, 400, 'r');
  const menu = await until(() => windows(b).find(w => w.cls === 'Chrome_WidgetWin_2'), 'menu');
  assert.equal(backdrop(menu.id), 3);
  ui(b.pid, 'key', main.id, '0x1b');
  await until(() => !windows(b).some(w => w.cls === 'Chrome_WidgetWin_2'), 'menu closed');
  ui(b.pid, 'click', main.id, 1127, 62);  // The bookmark.
  await until(() => windows(b).some(w => w.title === 'Закладка добавлена'), 'bubble');
  const pane = await until(() => windows(b).find(w => w.cls === 'VelumGlass'), 'background of the bubble');
  const bubble = windows(b).find(w => w.title === 'Закладка добавлена');
  assert.ok(pane.box[0] >= bubble.box[0] && pane.box[1] >= bubble.box[1] && pane.box[2] <= bubble.box[2] && pane.box[3] <= bubble.box[3]);
  ui(b.pid, 'key', bubble.id, '0x1b');
  await until(() => !windows(b).some(w => w.cls === 'VelumGlass'), 'both closed');
  assert.ok(await b.targets());
});
// Windows with a colour of their own inside: the card of a tab, the search among tabs, suggestions of a field.
const focus = id => execFileSync('py', ['-3.14', '-I', '-c', `import ctypes as C,ctypes.wintypes as W\nC.windll.user32.SetWindowPos(W.HWND(${id}),W.HWND(-1),0,0,0,0,0x13)\nfor m,w in ((0x86,1),(6,1),(7,0)):C.windll.user32.SendMessageW(W.HWND(${id}),m,w,0)`]);
for (const chosen of [0, 2]) test(`small windows: ${NAMES[chosen]}`, async () => {
  const b = await open(`glass-small${chosen}`, {localState: {vela: {glass_level: chosen}}});
  const server = http.createServer((_, r) => r.writeHead(200, {'content-type': 'text/html'}).end('<title>x</title><input id=i list=l style="position:fixed;left:300px;top:60px"><datalist id=l><option>one<option>two</datalist>'));
  await new Promise(r => server.listen(0, '127.0.0.1', r)); server.unref();
  const page = await b.open(`http://127.0.0.1:${server.address().port}`); await sleep(600);
  const id = main(b), others = () => windows(b).filter(w => w.id !== id), glass = () => others().filter(w => w.cls === 'VelumGlass').length;
  const seen = async name => { await until(() => others().some(w => w.cls === 'Chrome_WidgetWin_1'), name); await sleep(300); assert.equal(glass(), chosen ? 1 : 0, name); };
  const closed = name => until(() => !others().length, `${name} closed`);
  focus(id); await sleep(400);
  for (let n = 0; n < 2; n++) { for (const type of ['mousePressed', 'mouseReleased']) await page.cdp('Input.dispatchMouseEvent', {type, x: 350, y: 70, button: 'left', clickCount: 1}); await sleep(600); }
  await page.cdp('Input.dispatchKeyEvent', {type: 'rawKeyDown', key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40});
  await seen('suggestions');
  ui(b.pid, 'key', id, '0x1b'); await closed('suggestions');
  for (let n = 0; n < 6 && !others().length; n++) { ui(b.pid, 'key', id, '0x75'); await sleep(900); }  // F6 goes round the panels.
  await seen('card of the tab');
  ui(b.pid, 'key', id, '0x1b'); await closed('card');
  ui(b.pid, 'click', id, 28, 20);
  await seen('search among tabs');
  const search = await until(async () => (await b.targets()).find(t => t.url.startsWith('chrome://tab-search')), 'page of the search');
  const color = await (await b.attach(search.targetId)).eval(`getComputedStyle(document.documentElement).getPropertyValue('--color-tab-search-background').trim()`);
  assert.equal(/^#[0-9a-f]{6}00$|, ?0(\.0+)?\)$/i.test(color), Boolean(chosen), color);
});
// What the extension draws in pages.
const PANELS = [['media/page.js', () => globalThis.velaMedia.menu(100, 100), 'menu'], ['translate/panel.js', () => globalThis.velaTranslate.open({text: 'Good morning', to: 'ru'}), 'dialog'],
  ['qr/ui.js', () => globalThis.velaQrUi.showScreen([{text: 'x', points: [[.5, .5], [.6, .5], [.6, .6], [.5, .6]]}]), 'dialog'], ['speech/content.js', null, 'status']];
for (const chosen of [0, 1, 2]) test(`panels in pages: ${NAMES[chosen]}`, async () => {
  const b = await open(`glass-panels${chosen}`, {headed: false, localState: {vela: {glass_level: chosen}}});
  const found = await until(async () => (await b.targets()).find(t => t.type === 'service_worker' && t.url.endsWith('/background/main.js')), 'worker');
  const worker = await b.attach(found.targetId);
  await until(async () => (await worker.eval(`chrome.storage.local.get('glass')`).catch(() => ({}))).glass === chosen, 'the level is stored');
  const server = http.createServer((_, r) => r.writeHead(200, {'content-type': 'text/html'}).end('<body><img style="position:fixed;left:0;top:0" width=300 height=300 src="data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 width=%22300%22 height=%22300%22><rect width=%22300%22 height=%22300%22 fill=%22red%22/></svg>">'));
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const root = `http://127.0.0.1:${server.address().port}`;
  try {
    for (const [file, show, role] of PANELS) {
      const page = await b.open(root); await sleep(400);
      await worker.eval(`(async () => { const tab = (await chrome.tabs.query({url: '${root}/*'})).at(-1), target = {tabId: tab.id};
        await chrome.scripting.executeScript({target, files: ['shared/t.js', 'shared/glass.js', '${file}']});
        ${show ? `await chrome.scripting.executeScript({target, func: ${show}})` : `await chrome.tabs.sendMessage(tab.id, {target: 'speech-ui', type: 'toast', text: 'x'}).catch(() => {})`}; })()`);
      await page.cdp('DOM.enable'); await page.cdp('CSS.enable');
      const filter = await until(async () => {
        const {root: top} = await page.cdp('DOM.getDocument', {depth: -1, pierce: true});
        const find = node => (node.attributes ?? []).some((each, i, all) => i % 2 && all[i - 1] === 'role' && each === role) ? node : [...node.children ?? [], ...node.shadowRoots ?? []].map(find).find(Boolean);
        const node = find(top); if (!node) return;
        const {computedStyle} = await page.cdp('CSS.getComputedStyleForNode', {nodeId: node.nodeId});
        const value = name => computedStyle.find(each => each.name === name).value;
        return {blur: value('backdrop-filter').includes('blur'), solid: !/rgba|\//.test(value('background-color'))};
      }, file);
      await sleep(100);
      assert.deepEqual(filter, {blur: chosen > 0, solid: chosen === 0}, file);
      await b.send('Target.closeTarget', {targetId: page.targetId});
    }
  } finally { server.close(); await b.close(); }
});
// Brightness of the tabs, left to right, where there is nothing but their background. Our own plain window lies behind.
const tabs = (main, color, count) => JSON.parse(execFileSync('py', ['-3.14', '-I', path.join(import.meta.dirname, 'over.py'), main, color, count], {encoding: 'utf8'}));
for (const [name, scheme, color] of [['dark over dark', 2, '101010'], ['dark over light', 2, 'f0f0f0'], ['light over dark', 1, '101010'], ['light over light', 1, 'f0f0f0']]) test(`the active tab stands out in the strong look: ${name}`, async () => {
  const b = await open(`glass-tab-${scheme}-${color}`, {localState: {vela: {glass_level: 2}}, prefs: {browser: {theme: {color_scheme: scheme, color_scheme2: scheme}}}});
  const pages = []; for (let i = 0; i < 5; i++) pages.push(await b.open('data:text/html,<title>x</title>'));
  await b.send('Target.activateTarget', {targetId: pages[2].targetId}); await sleep(700);
  const [, , first, active, last] = tabs(main(b), color, 6);
  assert.ok(Math.abs(first - last) <= 3, `others are alike: ${first} ${last}`);
  assert.ok(active - first >= 15, `active ${active}, others ${first}`);
  await b.close();
});
// Windows tells of a move with 0x231 and of its end with 0x232.
const move = (id, seconds = 1.2) => execFileSync('py', ['-3.14', '-I', '-c', `import ctypes as C,ctypes.wintypes as W,time,math
u=C.windll.user32;h=W.HWND(${id});r=W.RECT();u.GetWindowRect(h,C.byref(r));u.SendMessageW(h,0x231,0,0);t=time.time()
while time.time()-t<${seconds}:
  a=(time.time()-t)*4;u.SetWindowPos(h,None,int(r.left+90*math.sin(a)),int(r.top+40*math.sin(a)),0,0,0x15);time.sleep(.007)
u.SendMessageW(h,0x232,0,0)`]);
const state = b => JSON.parse(readFileSync(`E:/BrowserSSD/profiles/test-${b}/profile/Local State`, 'utf8')).vela ?? {};
async function moved(name, limit, times, seconds) {
  const b = await open(name, {args: ['--window-position=200,130', ...(limit === undefined ? [] : [`--velum-glass-limit=${limit}`])]});
  const {id} = windows(b).find(w => w.cls === 'Chrome_WidgetWin_1');
  for (let i = 0; i < times; i++) { move(id, seconds); await sleep(700); }
  return b;
}
test('a video card that copes is never bothered', async () => {
  const b = await moved('glass-fast', undefined, 3);
  await b.close();
  assert.match(state('glass-fast').glass_checked, /^159\./);
  assert.ok(!state('glass-fast').glass_offered);
});
test('three bad moves offer to switch it off, short ones do not count', async t => {
  if (process.env.VELA_BROWSER?.includes('release')) return t.skip('the limit can be changed in the dev build only');
  const short = await moved('glass-short', 0, 4, 0.2);
  await short.close();
  assert.ok(!state('glass-short').glass_offered && !state('glass-short').glass_streak);
  const b = await moved('glass-slow', 0, 3);
  if (process.env.SHOT) ui(b.pid, 'shot', windows(b).find(w => w.cls === 'Chrome_WidgetWin_1').id, `${process.env.SHOT}-offer.png`);
  assert.equal(state('glass-slow').glass_level, undefined);
  ui(b.pid, 'click', main(b), 893, 115);  // Switch off and restart.
  await until(() => state('glass-slow').glass_offered && state('glass-slow').glass_level === 0, 'both are saved');
  // The new browser belongs to no one here.
  const again = await until(() => { const found = spawnSync('powershell.exe', ['-NoProfile', '-Command', `(Get-CimInstance Win32_Process -Filter "Name='chrome.exe'" | Where-Object { $_.CommandLine -like '*test-glass-slow*' -and $_.CommandLine -notlike '*--type=*' -and $_.ProcessId -ne ${b.pid} }).ProcessId`], {encoding: 'utf8'}).stdout.trim(); return /^\d+$/.test(found) && windows({pid: found}).some(w => w.cls === 'Chrome_WidgetWin_1') && {pid: found}; }, 'browser after the restart', 20000);
  assert.equal(backdrop(main(again)), 2);
  spawnSync('taskkill', ['/F', '/T', '/PID', again.pid]);
});
