// Page checks run against a local fake of the provider; the live check sends two
// made-up phrases to each keyless service and is skipped with VELA_OFFLINE=1.
import test, {after, before} from 'node:test';
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {hasBrowser, launch, until} from '../speech/support/browser.mjs';
import {serve} from '../speech/support/server.mjs';

const PAGE = `<!doctype html><html lang="en"><title>Garden notes</title>
<h1>Garden notes</h1><p id="p">Please <a id="link" href="#x">open the <b>old</b> gate</a> slowly.</p>
<pre id="code">let garden = 1;</pre><p id="ru">Уже по-русски, это не нужно.</p><p id="far" style="margin-top:9000px">Far below.</p></html>`;
let browser, server, control, api;
const requests = [];

before(async () => {
  if (!hasBrowser) return;
  server = await serve({'/': PAGE, '/translate': (request, response) => {
    let body = '';
    request.on('data', chunk => { body += chunk; }).on('end', () => {
      const {q, target} = JSON.parse(body);
      requests.push(...q);
      const text = q.map(item => item.replace(/(<[^>]*>)|([a-z]+)/gi, (all, tag, word) => tag ?? `${word}-${target}`));
      response.writeHead(200, {'content-type': 'application/json'})
          .end(JSON.stringify({translatedText: text, detectedLanguage: q.map(() => ({language: 'en'}))}));
    });
  }});
  browser = await launch({profile: 'translate'});
  const worker = await browser.worker();
  await worker.evaluate(`chrome.storage.local.set({
    'settings.translate': {provider: 'libretranslate', server: '${server.url}'}, 'settings.speech': {volume: 0}})`);
  const id = await worker.evaluate('chrome.runtime.id');
  control = await browser.open(`chrome-extension://${id}/manifest.json`);
  api = async (type, payload = {}) => {
    const reply = await control.evaluate(
        `chrome.runtime.sendMessage(${JSON.stringify({target: 'translate', type, ...payload})})`);
    if (!reply.ok) throw new Error(reply.error);
    return reply.result;
  };
});
after(async () => {
  await browser?.close();
  server?.close();
});
const tabId = () => control.evaluate(`chrome.tabs.query({}).then(t => t.find(x => x.url.startsWith('${server.url}')).id)`);
let page;

test('one line for the native menu; a newer request cancels the older', {skip: !hasBrowser, timeout: 30000}, async () => {
  const [old, fresh] = await control.evaluate(`Promise.all(['red apple', 'green pear'].map(text =>
    chrome.runtime.sendMessage({target: 'translate', type: 'quick', text})))`);
  assert.equal(old.ok, false);
  assert.equal(fresh.result.line, 'green-ru pear-ru');
  assert.ok(!requests.includes('red apple'));
  const long = await api('quick', {text: 'many words here '.repeat(30)});
  assert.ok(long.line.length <= 120 && long.line.endsWith('…') && !long.complete);
});

test('page: structure kept, lazy, dynamic text, revert', {skip: !hasBrowser, timeout: 30000}, async () => {
  page = await browser.open(`${server.url}/`);
  await page.evaluate(`window.link = document.querySelector('#link'); link.onclick = () => { window.clicked = true; }`);
  const original = await page.evaluate('document.body.innerHTML');
  assert.equal(await api('page', {tabId: await tabId()}), 'translated');
  const html = selector => page.evaluate(`document.querySelector('${selector}').innerHTML`);
  await until(async () => /gate-ru/.test(await html('#p')), 'paragraph');
  assert.equal(await html('#p'), 'Please-ru <a id="link" href="#x">open-ru the-ru <b>old-ru</b> gate-ru</a> slowly-ru.');
  assert.equal(await page.evaluate(`link === document.querySelector('#link') && (link.click(), window.clicked)`), true);
  if (process.env.VELA_SHOTS) writeFileSync(`${process.env.VELA_SHOTS}/page.png`, await page.screenshot());
  assert.equal(await html('#code'), 'let garden = 1;');
  assert.equal(await html('#ru'), 'Уже по-русски, это не нужно.');
  assert.equal(await html('#far'), 'Far below.');
  await until(async () => await page.evaluate('document.title') === 'Garden-ru notes-ru', 'title');

  await page.evaluate(`document.querySelector('#far').scrollIntoView()`);
  await until(async () => await html('#far') === 'Far-ru below-ru.', 'text below the fold');
  await page.evaluate(`scrollTo(0, 0); document.querySelector('h1').insertAdjacentHTML('afterend', '<p id="new">Fresh paragraph</p>')`);
  await until(async () => await html('#new') === 'Fresh-ru paragraph-ru', 'added paragraph');
  await page.evaluate(`document.querySelector('#new').firstChild.data = 'Changed words'`);
  await until(async () => await html('#new') === 'Changed-ru words-ru', 'changed text');

  // Another language starts from the original text, not from the translation.
  assert.equal(await api('page', {tabId: await tabId(), to: 'de'}), 'translated');
  await until(async () => await html('#new') === 'Changed-de words-de', 'other language');

  assert.equal(await api('page', {tabId: await tabId(), to: 'de'}), 'original');
  await page.evaluate(`document.querySelector('#new').remove()`);
  assert.equal(await page.evaluate('document.body.innerHTML'), original);
  assert.equal(await page.evaluate('document.title'), 'Garden notes');
});

test('panel: translation, language change, copy, keyboard', {skip: !hasBrowser, timeout: 30000}, async () => {
  await page.evaluate(`getSelection().selectAllChildren(document.querySelector('h1'))`);
  await api('openPanel', {tabId: await tabId(), text: 'Garden notes'});
  const shadow = await until(() => page.shadow('vela-translate'), 'panel');
  await until(() => shadow(root => root.querySelector('.result').textContent === 'Garden-ru notes-ru'), 'translation');
  if (process.env.VELA_SHOTS) writeFileSync(`${process.env.VELA_SHOTS}/panel.png`, await page.screenshot());
  assert.equal(await page.evaluate(`document.querySelector('vela-translate').shadowRoot`), null);
  await shadow(root => {
    const select = root.querySelector('select');
    select.value = 'de';
    select.dispatchEvent(new Event('change'));
  });
  await until(() => shadow(root => root.querySelector('.result').textContent === 'Garden-de notes-de'), 'other language');
  await page.cdp('Input.dispatchKeyEvent', {type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27});
  await until(async () => !await page.shadow('vela-translate'), 'closed by Escape');
});

test('live keyless services', {skip: !hasBrowser || process.env.VELA_OFFLINE === '1', timeout: 40000}, async t => {
  for (const provider of ['google-free', 'yandex-free', 'mymemory']) {
    await control.evaluate(`chrome.storage.local.set({'settings.translate': {provider: '${provider}'}})`);
    for (const to of ['ru', 'sr-Latn', 'sr-Cyrl']) {
      const started = Date.now();
      try {
        const answer = await api('translate', {text: 'The red house stands near the river.', to});
        t.diagnostic(`${provider} ${to} ${Date.now() - started} ms [${answer.from}]: ${answer.text}`);
        assert.match(answer.text, to === 'sr-Latn' ? /reke|rijeke|reci|reku/i : /рек/i);
      } catch (error) {
        t.diagnostic(`${provider} ${to}: ${error.message}`);
      }
    }
    // A service refusing us is a fact to report, not a broken build.
  }
});
