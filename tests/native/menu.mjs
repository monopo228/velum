// Test helper: the real context menu of a browser started with `headed: true`.
import assert from 'node:assert/strict';
import {spawn, spawnSync} from 'node:child_process';
import readline from 'node:readline';
import {REPO, sleep, until} from '../cdp.mjs';

export async function menuTools(browser) {
  const answers = [];
  const uia = spawn('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', `${REPO}/tests/native/menu.ps1`], {stdio: ['pipe', 'pipe', 'ignore']});
  const ready = new Promise(ok => answers.push(ok));
  readline.createInterface({input: uia.stdout}).on('line', line => answers.shift()?.(line));

  const menuItems = async () => {
    const popups = windows().filter(({width}) => width < 700).map(({handle}) => handle);
    if (!popups.length) return [];
    uia.stdin.write(popups.join(' ') + '\n');
    return JSON.parse(await new Promise(ok => answers.push(ok)))
        .map(([name, enabled, x, y, width, height, handle]) => ({name, enabled, x, y, width, height, handle}));
  };
  const native = (...args) => spawnSync('py', ['-3.14', '-I', '-X', 'utf8', `${REPO}/tests/native/ui.py`, String(browser.pid), ...args.map(String)], {encoding: 'utf8'}).stdout;
  const windows = () => [...native('list').matchAll(/^\((\d+), 'Chrome_WidgetWin_[12]', .*\((-?\d+), (-?\d+), (\d+), (\d+)\)\)\r?$/gm)]
      .map(([, handle, left, top, width]) => ({handle, left: +left, top: +top, width: +width}));
  const mainWindow = () => windows().find(({width}) => width >= 700).handle;

  // Any other window that comes to the front closes a menu, so once more if it is gone.
  async function openMenu(id, from) {
    await closeMenu();
    const spot = await from.eval(`(() => { const e = document.getElementById('${id}'); e.scrollIntoView({block: 'center'});
      if (e.select) { e.focus(); e.select(); } else getSelection().selectAllChildren(e);
      const r = document.createRange(); r.selectNodeContents(e); const b = e.select ? e.getBoundingClientRect() : r.getBoundingClientRect(); return {x: b.x + 20, y: b.y + b.height / 2}; })()`);
    return openMenuAt(spot, from);
  }
  async function openMenuAt(spot, from) {
    for (let i = 0; ; i++) {
      // The answer comes only when the menu closes.
      for (const type of ['mousePressed', 'mouseReleased']) from.cdp('Input.dispatchMouseEvent', {type, button: 'right', clickCount: 1, ...spot}).catch(() => {});
      try {
        return await until(async () => { const items = await menuItems(); return items.length > 2 && items; }, 'a menu', 2500);
      } catch (error) {
        if (i > 2) throw error;
      }
    }
  }
  const closeMenu = async () => {
    for (let i = 0; (await menuItems()).length; i++) {
      assert.ok(i < 10, 'the menu does not close');
      native('key', mainWindow(), '0x1B');
      await sleep(200);
    }
  };
  const press = async item => {
    const {left, top} = windows().find(({handle}) => handle === String(item.handle));
    native('click', item.handle, item.x - left + 40, item.y - top + Math.round(item.height / 2));
    await until(async () => !(await menuItems()).length, 'closed after a press', 5000);
  };

  await ready;
  return {menuItems, openMenu, openMenuAt, closeMenu, press, native, end: () => uia.stdin.end()};
}
export const words = items => items.map(({name}) => name.replaceAll('\u00A0', ' '));
