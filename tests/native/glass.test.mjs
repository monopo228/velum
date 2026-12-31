// The see-through look: the choice in the settings, and what windows are made of.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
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

test('off by default, chosen in the settings, works after a restart', async () => {
  const b = await open('glass-off');
  assert.equal(backdrop(windows(b).find(w => w.cls === 'Chrome_WidgetWin_1').id), 2);
  const page = await b.open('chrome://settings/appearance');
  await until(() => page.eval(`!!${FIND('velaGlass')}`), 'row');
  const [checked, words, button] = await page.eval(`(() => { const e = ${FIND('velaGlass')}; return [e.checked, e.label + ' ' + e.subLabel, !!e.querySelector('cr-button')]; })()`);
  assert.deepEqual([checked, button], [false, false]);
  assert.match(words, /Прозрачное окно и меню .*после перезапуска/);
  await page.eval(`${FIND('velaGlass')}.click()`);
  await until(() => page.eval(`!!${FIND('velaGlass')}.querySelector('cr-button')`), 'button of the restart');
  await page.eval(`${FIND('velaGlass')}.click()`);
  await until(() => page.eval(`!${FIND('velaGlass')}.querySelector('cr-button')`), 'no button');
});
test('the window, a menu and a bubble are see-through and work', async () => {
  const b = await open('glass-on', {localState: {vela: {glass: true}}});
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
