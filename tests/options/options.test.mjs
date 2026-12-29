import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, writeFileSync} from 'node:fs';
import {launch, sleep, until} from '../cdp.mjs';

let browser;
before(async () => { browser = await launch('options'); });
after(() => browser?.close());
const url = 'chrome-extension://licifohjoibdhepofcjkfeopmfemedmi/options/index.html';

test('every section opens its settings', async () => {
  const page = await browser.open(url);
  const links = await page.eval(`[...document.querySelectorAll('body > a:not([href*="legal/"], [href^="chrome:"])')].map(a => a.href)`);
  assert.equal(links.length, 9);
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
test('the page about the browser names the version of Velum and of Chromium', {skip: !process.env.VELA_BROWSER}, async () => {
  const release = /kReleaseVersion\[\] = "([^"]+)"/.exec(readFileSync(new URL('../../overlay/vela/updates/release.h', import.meta.url), 'utf8'))[1];
  const page = await browser.open('chrome://settings/help');
  const lines = await until(() => page.eval(`(() => {
    const find = root => { for (const e of root.querySelectorAll('*')) { if (e.localName === 'settings-about-page') return e; const x = e.shadowRoot && find(e.shadowRoot); if (x) return x; } };
    const text = find(document)?.shadowRoot?.querySelector('.cr-padded-text');
    return text?.checkVisibility() && text.innerText.trim() ? text.innerText.trim().split('\\n').filter(Boolean) : null;
  })()`), 'the page');
  assert.ok(lines.some(line => line.includes(' ' + release + ' ')), lines.join(' | '));
  assert.match(lines.at(-1), /^Chromium \d+\.0\.\d+\.\d{1,3}$/);
  if (process.env.VELA_SHOTS) { await sleep(500); writeFileSync(process.env.VELA_SHOTS + '/about.png', Buffer.from((await page.cdp('Page.captureScreenshot')).data, 'base64')); }
});
test('the language of the browser is chosen at the top of the page of languages', {skip: !process.env.VELA_BROWSER}, async () => {
  const page = await browser.open('chrome://settings/languages');
  const root = `(() => { const find = root => { for (const e of root.querySelectorAll('*')) { if (e.localName === 'settings-languages-page') return e; const x = e.shadowRoot && find(e.shadowRoot); if (x) return x; } }; return find(document)?.shadowRoot; })()`;
  const shown = () => page.eval(`(() => { const r = ${root}, s = r?.querySelector('#velaLanguageSelect'); return s?.checkVisibility() && s.length > 5 ? {value: s.value, names: [...s.options].slice(0, 5).map(o => o.innerText.trim()), restart: Boolean(r.querySelector('#velaRestart'))} : null; })()`);
  const choose = code => page.eval(`(() => { const s = ${root}.querySelector('#velaLanguageSelect'); s.value = '${code}'; s.dispatchEvent(new Event('change')); })()`);
  const shot = async name => { if (process.env.VELA_SHOTS) { await sleep(500); writeFileSync(`${process.env.VELA_SHOTS}/${name}.png`, Buffer.from((await page.cdp('Page.captureScreenshot')).data, 'base64')); } };
  const first = await until(shown, 'the choice');
  assert.equal(first.value, '');
  assert.match(first.names[0], /^Как в Windows: русский$/i);
  assert.deepEqual(first.names.slice(1).map(name => name.toLowerCase().split(' ')[0]), ['русский', 'english', 'deutsch', 'español']);
  assert.equal(first.restart, false);
  await shot('language');
  await choose('de');
  await until(async () => { const now = await shown(); return now.value === 'de' && now.restart; }, 'the restart button');
  await shot('language-restart');
  await page.cdp('Page.reload');
  await until(async () => { const now = await shown(); return now?.value === 'de' && now.restart; }, 'the same after a reload');
  await choose('');
  await until(async () => { const now = await shown(); return now.value === '' && !now.restart; }, 'the language of Windows again');
});
