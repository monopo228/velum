import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {launch, until, sleep} from '../cdp.mjs';

// The system clipboard belongs to the user, so the offscreen reader is replaced
// with a fixed text; everything after it is the real code path.
const TEXT = 'Привет, šđčć ђљњ 😀\nвторая строка';
const PAGE = `<!doctype html><meta charset=utf-8>
<input id=blocked onpaste="return false">
<textarea id=area onpaste="return false"></textarea>
<input id=keydown><input id=ro readonly value=ro onpaste="return false">
<div id=rich contenteditable onpaste="event.preventDefault();this.append('own')"></div>
<div id=ce contenteditable onpaste="return false"></div>
<form onsubmit="window.submitted=true;return false"><input id=react onpaste="return false"></form>
<script>
keydown.onkeydown=e=>{if(e.ctrlKey&&e.code==='KeyV')e.preventDefault()};
window.events=[];
for(const t of ['beforeinput','input'])react.addEventListener(t,e=>events.push([t,e.inputType,e.isTrusted]));
</script>`;
let browser, server, page, worker;
before(async () => {
  server = createServer((q, r) => { r.setHeader('content-type', 'text/html'); r.end(PAGE); });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  browser = await launch('paste');
  const target = await until(async () => (await browser.targets()).find(
      t => t.type === 'service_worker' && t.url.endsWith('/background/main.js')), 'extension worker');
  worker = await browser.attach(target.targetId);
  await until(() => worker.eval('!!globalThis.chrome?.offscreen').catch(() => false), 'worker start');
  await worker.eval(`{
    const send = chrome.runtime.sendMessage.bind(chrome.runtime);
    chrome.runtime.sendMessage = async message => message.target === 'paste-offscreen' ?
        {text: ${JSON.stringify(TEXT)}} : send(message);
  } 0`);
  page = await browser.open(`http://127.0.0.1:${server.address().port}/`);
});
after(async () => { await browser?.close(); server.close(); });

const value = id => page.eval(`document.getElementById('${id}').value ?? document.getElementById('${id}').innerText`);
async function force(id) {
  await page.eval(`document.getElementById('${id}').focus()`);
  await worker.eval(`chrome.tabs.query({url: 'http://127.0.0.1/*'}).then(
      ([t]) => chrome.tabs.sendMessage(t.id, {target: 'paste', type: 'force'}))`);
  await sleep(300);
}
async function pressPaste(id) {
  await page.eval(`document.getElementById('${id}').focus()`);
  const key = {key: 'v', code: 'KeyV', windowsVirtualKeyCode: 86, modifiers: 2};
  await page.cdp('Input.dispatchKeyEvent', {type: 'rawKeyDown', ...key});
  await page.cdp('Input.dispatchKeyEvent', {type: 'keyUp', ...key});
  await sleep(700);
  const shown = await page.eval(`[...document.documentElement.children].some(
      e => e.tagName === 'DIV' && getComputedStyle(e).zIndex === '2147483647')`);
  await page.eval(`[...document.documentElement.children].filter(e => e.tagName === 'DIV').forEach(e => e.remove())`);
  return shown;
}
test('blocked input gets the text on one line', async () => {
  await force('blocked');
  assert.equal(await value('blocked'), TEXT.replace('\n', ' '));
});
test('textarea keeps line breaks and Unicode', async () => {
  await force('area');
  assert.equal(await value('area'), TEXT);
});
test('contenteditable', async () => {
  await force('ce');
  assert.equal((await value('ce')).replace(/\n+/g, '\n').trim(), TEXT);
});
test('page gets a trusted input event; form is not submitted', async () => {
  await force('react');
  assert.deepEqual(await page.eval('events'),
      [['input', 'insertText', true]]);
  assert.equal(await page.eval('window.submitted'), undefined);
});
test('read-only field is not changed', async () => {
  await page.eval('document.activeElement.blur()');
  await force('ro');
  assert.equal(await value('ro'), 'ro');
});
test('notice for a page that swallows Ctrl+V', async () => {
  assert.equal(await pressPaste('keydown'), true);
});
test('no notice when an editor handles the paste itself', async () => {
  assert.equal(await pressPaste('rich'), false);
});
test('paste keeps the document in which speech plays', async () => {
  const id = () => worker.eval(`chrome.runtime.getContexts({contextTypes: ['OFFSCREEN_DOCUMENT']})
      .then(found => found.map(c => c.documentId).join())`);
  const open = await id();
  assert.ok(open);
  await force('blocked');
  assert.equal(await id(), open);
  const reply = await worker.eval(`chrome.runtime.sendMessage({target: 'speech-offscreen', type: 'position'})`);
  assert.equal(reply.ok, true);
});
