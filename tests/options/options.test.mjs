import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {launch, until} from '../cdp.mjs';

let browser;
before(async () => { browser = await launch('options'); });
after(() => browser?.close());
const url = 'chrome-extension://licifohjoibdhepofcjkfeopmfemedmi/options/index.html';

test('every section opens its settings', async () => {
  const page = await browser.open(url);
  const links = await page.eval(`[...document.querySelectorAll('body > a:not([href*="legal/"])')].map(a => a.href)`);
  assert.equal(links.length, 10);
  await Promise.all(links.map(async link => {
    const section = await browser.open(link);
    // Text fields and switches appear only when the settings themselves are shown.
    await until(() => section.eval(`document.querySelectorAll('input[type=checkbox], select, input[type=range]').length > 0
        && (!location.hash || Boolean(document.querySelector('dialog[open], [role=dialog]')))`), link);
  }));
  if (process.env.SHOT) {
    writeFileSync(process.env.SHOT, Buffer.from((await page.cdp('Page.captureScreenshot')).data, 'base64'));
  }
});
test('the paste switch is saved', async () => {
  const page = await browser.open(url);
  await until(() => page.eval(`document.getElementById('paste').checked`), 'default on');
  await page.eval(`document.getElementById('paste').click()`);
  await until(() => page.eval(`chrome.storage.local.get('settings.paste').then(s => s['settings.paste']?.enabled === false)`), 'saved');
});
// The build puts the terms next to the extension, see tools/build.py.
test('the terms of use can be read', {skip: !process.env.VELA_BROWSER}, async () => {
  const page = await browser.open(url);
  const terms = await browser.open(await page.eval(`document.querySelector('a[href*="legal/"]').href`));
  assert.match(await terms.eval('document.body.innerText'), /^УСЛОВИЯ ИСПОЛЬЗОВАНИЯ VELUM/);
});
test('before the first look for updates there is no date', {skip: !process.env.VELA_BROWSER}, async () => {
  const page = await browser.open(url.replace('options/index', 'updates/settings'));
  const {checked} = await page.eval(`chrome.velaPrivate.getUpdateState()`);
  const text = await until(() => page.eval(`document.getElementById('status').textContent`), 'the state');
  if (checked <= 0) assert.equal(text, 'Обновления ещё не проверялись.');
});
