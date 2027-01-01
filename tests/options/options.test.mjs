import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, writeFileSync} from 'node:fs';
import {launch, sleep, until} from '../cdp.mjs';

let browser;
before(async () => { browser = await launch('options'); });
after(() => browser?.close());
const CORE = 'chrome-extension://licifohjoibdhepofcjkfeopmfemedmi/';
const skip = !process.env.VELA_BROWSER;
const shoot = async (page, name) => { if (process.env.VELA_SHOTS) { await sleep(500); writeFileSync(`${process.env.VELA_SHOTS}/${name}.png`, Buffer.from((await page.cdp('Page.captureScreenshot')).data, 'base64')); } };
// Everything in the shadow trees that `selector` finds.
const ALL = `const all = (selector, root = document) => [...root.querySelectorAll('*')].flatMap(e => [...e.matches(selector) ? [e] : [], ...e.shadowRoot ? all(selector, e.shadowRoot) : []]);`;
const rows = page => page.eval(`(() => { ${ALL} return all('vela-row').filter(row => row.checkVisibility()).map(row => row.name); })()`);
// The options of Velum live in the frames of the settings.
const inFrame = async (path, expression) => {
  const {targetInfos} = await browser.send('Target.getTargets');
  const frame = targetInfos.find(each => each.type === 'iframe' && each.url.startsWith(CORE + path));
  if (!frame) return undefined;
  const {sessionId} = await browser.send('Target.attachToTarget', {targetId: frame.targetId, flatten: true});
  const {result} = await browser.send('Runtime.evaluate', {expression, awaitPromise: true, returnByValue: true}, sessionId);
  await browser.send('Target.detachFromTarget', {sessionId});
  return result.value;
};

const SECTIONS = {people: ['sync', 'import'], autofill: ['passwordsImport', 'passwordsSync'], privacy: ['blocker'], appearance: ['tablo', 'quick'], search: ['tabloSearch'],
  languages: ['translate'], pages: ['speech', 'documents', 'selection', 'pages'], downloads: ['media'], accessibility: ['speechLink'], help: ['hints', 'terms']};
test('the functions of Velum are in the sections of the settings', {skip}, async () => {
  // One by one: Chromium waits with some sections until the tab is in front.
  for (const [section, names] of Object.entries(SECTIONS)) {
    const page = await browser.open(`chrome://settings/${section}`);
    await until(async () => (await rows(page)).join() === names.join(), section);
    await shoot(page, `settings-${section}`);
    await browser.send('Target.closeTarget', {targetId: page.targetId});
  }
});
test('a row opens its options in place, and an address opens the row', {skip}, async () => {
  for (const [section, name, path, field] of [['languages', 'translate', 'translate/settings.html', '#provider'], ['pages', 'speech', 'speech/settings.html', '#rate'],
    ['pages', 'documents', 'viewer/settings.html', '#types input'], ['pages', 'selection', 'selection/settings.html', '[name=main] option'], ['appearance', 'quick', 'quick/settings.html', '#site']]) {
    const page = await browser.open(`chrome://settings/${section}?vela=${name}`);
    const height = await until(() => page.eval(`(() => { ${ALL} return all('vela-row').find(row => row.name === '${name}')?.shadowRoot.querySelector('iframe')?.offsetHeight; })()`), `${name} has a height`);
    assert.ok(height > 100, `${name}: ${height}`);
    await until(() => inFrame(path, `document.querySelectorAll('${field}').length > 0 && getComputedStyle(document.querySelector('h1')).display === 'none' && document.documentElement.scrollHeight <= innerHeight + 1`), `${name} is complete`);
    await shoot(page, `row-${name}`);
    // Closed with a press on the line, opened with another.
    const press = () => page.eval(`(() => { ${ALL} const row = all('vela-row').find(row => row.name === '${name}'); row.shadowRoot.querySelector('cr-expand-button').click(); })()`);
    const open = () => page.eval(`(() => { ${ALL} return Boolean(all('vela-row').find(row => row.name === '${name}').shadowRoot.querySelector('iframe')); })()`);
    await press();
    await until(async () => !await open(), 'closed');
    await press();
    await until(open, 'open again');
    await browser.send('Target.closeTarget', {targetId: page.targetId});
  }
});
test('a switch in the settings is saved', {skip}, async () => {
  const page = await browser.open('chrome://settings/pages'), own = await browser.open(CORE + 'hints/index.html');
  const box = `document.querySelector('[data-setting="paste.enabled"]')`;
  await until(() => inFrame('options/pages.html', `${box}?.checked`), 'default on');
  await inFrame('options/pages.html', `${box}.click()`);
  await until(() => own.eval(`chrome.storage.local.get('settings.paste').then(s => s['settings.paste']?.enabled === false)`), 'saved');
  await browser.send('Target.closeTarget', {targetId: page.targetId});
});
test('the search of the settings finds the functions of Velum', {skip}, async () => {
  for (const [query, name] of [['озвучивание', 'speech'], ['QR', 'pages'], ['субтитры', 'translate'], ['Excel', 'documents'], ['ChatGPT', 'quick'], ['Синхронизация', 'sync']]) {
    const page = await browser.open(`chrome://settings/?search=${encodeURIComponent(query)}`);
    await until(async () => (await rows(page)).includes(name), `${query} finds ${name}`);
    await browser.send('Target.closeTarget', {targetId: page.targetId});
  }
});
test('the sections of Google that do nothing here are gone', {skip}, async () => {
  const page = await browser.open('chrome://settings/languages');
  await until(async () => (await rows(page)).length, 'the page');
  assert.deepEqual(await page.eval(`(() => { ${ALL} return [all('#ai').filter(e => e.checkVisibility()).length, all('settings-translate-page').length, all('.target-info').length]; })()`), [0, 0, 0]);
  assert.deepEqual(await page.eval(`(() => { ${ALL} return all('a.cr-nav-menu-item').filter(e => e.checkVisibility()).map(e => e.innerText.trim()).filter(t => /перевод|документы|Загрузки|Профиль/.test(t)); })()`),
    ['Профиль и синхронизация', 'Языки и перевод', 'Страницы и документы', 'Загрузки']);
  const start = await browser.open('chrome://settings/onStartup');
  await until(() => start.eval(`(() => { ${ALL} return all('controlled-radio-button').length > 2; })()`), 'startup');
  await sleep(500);
  assert.equal(await start.eval(`(() => { ${ALL} return all('extension-controlled-indicator').length; })()`), 0);
});
// The build puts the terms next to the extension, see tools/build.py.
test('links of the settings lead where they say', {skip}, async () => {
  for (const [section, name, end] of [['help', 'terms', 'legal/terms.txt'], ['people', 'sync', 'sync/settings.html'], ['appearance', 'tablo', 'ntp/index.html#settings'], ['accessibility', 'speechLink', 'pages?vela=speech'], ['privacy', 'blocker', 'dashboard.html']]) {
    const page = await browser.open(`chrome://settings/${section}`);
    await until(async () => (await rows(page)).includes(name), section);
    await page.eval(`(() => { ${ALL} all('vela-row').find(row => row.name === '${name}').shadowRoot.querySelector('cr-link-row').click(); })()`);
    await until(() => page.eval('location.href').then(href => href.endsWith(end)).catch(() => false), name);
    if (name === 'terms') assert.match(await until(() => page.eval('document.body?.innerText'), 'text'), /^УСЛОВИЯ ИСПОЛЬЗОВАНИЯ VELUM/);
    await browser.send('Target.closeTarget', {targetId: page.targetId});
  }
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
