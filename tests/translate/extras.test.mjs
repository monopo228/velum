// Shift over a word, languages that are always translated, captions in two
// languages, text on pictures. The translation service is a local fake.
import test, {after, before} from 'node:test';
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {hasBrowser, launch, sleep, until} from '../speech/support/browser.mjs';
import {serve} from '../speech/support/server.mjs';

const SERBIAN = 'Београд је главни и највећи град Србије. Лежи на ушћу Саве у Дунав, где се Панонска низија спаја са Балканским полуострвом. Насељен је више од седам хиљада година и један је од најстаријих градова у Европи. ';
const PAGES = {
  '/words': `<!doctype html><html lang="en"><p id=p style="font:30px sans-serif;margin:60px">Please open the garden gate slowly.</p><input id=i>`,
  '/sr': `<!doctype html><html><title>Београд</title><p id=p>${SERBIAN.repeat(3)}</p>`,
  '/en': `<!doctype html><html><title>Garden</title><p id=p>${'The old garden gate should be opened slowly and carefully every morning. '.repeat(6)}</p>`,
  '/video': `<!doctype html><body style="margin:0"><div style="width:800px"><video id=v width=800 height=450 muted></video></div>`,
  '/picture': `<!doctype html><body style="margin:0"><img id=a><br><img id=b>`,
  '/captions.vtt': ['WEBVTT\n\n00:00.000 --> 00:01.000\nHello garden\n\n00:01.000 --> 00:09.000\nOpen the gate\n', 'text/vtt'],
};
const requests = [];
let browser, server, control, extension;
before(async () => {
  if (!hasBrowser) return;
  server = await serve({...Object.fromEntries(Object.entries(PAGES).map(([url, body]) => [url, (request, response) => {
    const [text, type] = Array.isArray(body) ? body : [body, 'text/html; charset=utf-8'];
    response.writeHead(200, {'content-type': type}).end(text);
  }])), '/translate': (request, response) => {
    let body = '';
    request.on('data', chunk => { body += chunk; }).on('end', () => {
      const {q, target} = JSON.parse(body);
      requests.push(...q);
      const text = q.map(item => item.replace(/(<[^>]*>)|(\p{L}+)/gu, (all, tag, word) => tag ?? `${word}-${target}`));
      response.writeHead(200, {'content-type': 'application/json'}).end(JSON.stringify({translatedText: text, detectedLanguage: q.map(() => ({language: 'en'}))}));
    });
  }});
  browser = await launch({profile: 'translate-extras'});
  const worker = await browser.worker();
  await worker.evaluate(`chrome.storage.local.set({'settings.translate': {provider: 'libretranslate', server: '${server.url}'}})`);
  extension = await worker.evaluate('chrome.runtime.id');
  control = await browser.open(`chrome-extension://${extension}/manifest.json`);
  await until(() => control.evaluate(`chrome.scripting.getRegisteredContentScripts().then(all => all.some(s => s.id === 'vela-hover'))`), 'hover script');
});
after(async () => { await browser?.close(); server?.close(); });
const save = values => control.evaluate(`chrome.storage.local.get('settings.translate').then(r => chrome.storage.local.set({'settings.translate': {...r['settings.translate'], ...${JSON.stringify(values)}}}))`);
const shot = async (page, name) => { if (process.env.SHOTS) writeFileSync(`${process.env.SHOTS}/${name}.png`, await page.screenshot()); };
const options = {skip: !hasBrowser, timeout: 60000};

test('Shift over a word shows its translation, typing does not', options, async () => {
  const page = await browser.open(`${server.url}/words`);
  const shift = type => page.cdp('Input.dispatchKeyEvent', {type, key: 'Shift', code: 'ShiftLeft', windowsVirtualKeyCode: 16, modifiers: type === 'keyUp' ? 0 : 8});
  const at = await page.evaluate(`(() => { const r = document.createRange(); r.setStart(p.firstChild, 16); r.setEnd(p.firstChild, 22); const b = r.getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2]; })()`);
  await page.mouse('mouseMoved', ...at);
  await sleep(300);
  assert.ok(!requests.some(text => /garden/.test(text)), 'nothing is sent without Shift');
  await shift('rawKeyDown');
  const read = await until(() => page.shadow('vela-hover'), 'bubble');
  assert.equal(await read(root => root.textContent), 'garden-ru');
  await shot(page, 'hover');
  await shift('keyUp');
  await until(async () => !await page.evaluate(`!!document.querySelector('vela-hover')`), 'bubble is gone');
  await page.evaluate('i.focus()');
  await shift('rawKeyDown');
  await sleep(500);
  await shift('keyUp');
  assert.equal(await page.evaluate(`!!document.querySelector('vela-hover')`), false);
});

test('pages in a chosen language are translated when they open', options, async () => {
  await save({always: ['sr']});
  const page = await browser.open(`${server.url}/sr`);
  await until(() => page.evaluate(`/град-ru/.test(p.textContent)`), 'translated by itself');
  await shot(page, 'always');
  const other = await browser.open(`${server.url}/en`);
  await sleep(1200);
  assert.ok(!/-ru/.test(await other.evaluate('p.textContent')), 'other languages wait for a click');
  await save({never: ['127.0.0.1']});
  const refused = await browser.open(`${server.url}/sr`);
  await sleep(1200);
  assert.ok(!/-ru/.test(await refused.evaluate('p.textContent')), 'an excluded site is left alone');
  await save({always: [], never: []});
});

test('captions of a video in two languages', options, async () => {
  await save({subtitles: true});
  await until(() => control.evaluate(`chrome.scripting.getRegisteredContentScripts().then(all => all.some(s => s.id === 'vela-subtitles'))`), 'script');
  const page = await browser.open(`${server.url}/video`);
  await page.evaluate(`(async () => {
    const c = document.createElement('canvas'); c.width = 320; c.height = 180; const x = c.getContext('2d');
    const recorder = new MediaRecorder(c.captureStream(20)); const parts = []; recorder.ondataavailable = e => parts.push(e.data);
    recorder.start(); const paint = setInterval(() => { x.fillStyle = 'hsl(' + performance.now() / 9 + ' 40% 30%)'; x.fillRect(0, 0, 320, 180); }, 40);
    await new Promise(r => setTimeout(r, 2600)); clearInterval(paint); recorder.stop(); await new Promise(r => recorder.onstop = r);
    const track = document.createElement('track'); track.kind = 'subtitles'; track.src = '/captions.vtt'; track.default = true; track.srclang = 'en';
    v.append(track); v.src = URL.createObjectURL(new Blob(parts)); await v.play(); })()`);
  const lines = async () => (await page.shadow('vela-subtitles'))?.(root => [...root.querySelectorAll('.new, .own')].map(each => each.textContent));
  await until(async () => (await lines())?.join('|') === 'Open-ru the-ru gate-ru|Open the gate', 'second caption');
  assert.equal(await page.evaluate('v.textTracks[0].mode'), 'hidden');
  await shot(page, 'subtitles');
  const word = await (await page.shadow('vela-subtitles'))(root => { const r = [...root.querySelectorAll('.word')].at(-1).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; });
  await page.click(...word);
  await until(() => (async () => (await page.shadow('vela-subtitles'))(root => root.querySelector('.tip').textContent === 'gate → gate-ru'))(), 'word');
  assert.equal(await page.evaluate('v.paused'), true);
  await save({subtitles: false});
  await until(() => page.evaluate(`!document.querySelector('vela-subtitles') && v.textTracks[0].mode === 'showing'`), 'site captions are back');
});

test('text on a picture: recognised here, translated, drawn in place', options, async () => {
  const page = await browser.open(`${server.url}/picture`);
  await page.evaluate(`(async () => { const draw = async (image, back, front, lines) => {
    const c = document.createElement('canvas'); c.width = 900; c.height = 300; const x = c.getContext('2d'); x.fillStyle = back; x.fillRect(0, 0, 900, 300);
    x.fillStyle = front; x.font = '600 40px Segoe UI'; lines.forEach((l, i) => x.fillText(l, 50, 90 + i * 70)); image.src = c.toDataURL(); await image.decode(); };
    await draw(a, '#0b5d3b', '#ffffff', ['Nova fabrika počinje sa radom', 'sledeće godine u Beogradu']); await draw(b, '#ffffff', '#202020', ['Сегодня магазин закрыт', 'на ремонт до понедельника']); })()`);
  const tab = await control.evaluate(`chrome.tabs.query({}).then(t => t.find(x => x.url.endsWith('/picture')).id)`);
  for (const [id, expected] of [['a', /Nova fabrika počinje sa radom slede[ćc]e godine/], ['b', null]]) {
    const src = await page.evaluate(`${id}.src`);
    const started = Date.now(), before = requests.length;
    const reply = await control.evaluate(`chrome.runtime.sendMessage({target: 'translate', type: 'picture', pixels: ${JSON.stringify(src.split(',')[1])}})`);
    console.log('   ', id, Date.now() - started, 'ms', JSON.stringify(reply.result?.parts ?? reply));
    assert.ok(reply.ok, reply.error);
    if (expected) assert.match(reply.result.parts.map(part => part.text).join(' '), expected);
    else assert.equal(requests.length, before, 'Russian text is not sent for translation into Russian');
  }
  await control.evaluate(`(async () => { const target = {tabId: ${tab}}; await chrome.scripting.executeScript({target, files: ['images/picture.js']});
    await chrome.scripting.executeScript({target, func: () => { velaPicture.start(document.querySelector('#a').src); }}); })()`);
  await until(async () => (await page.shadow('vela-picture'))?.(root => root.querySelectorAll('.part').length > 0 && /переведена/.test(root.textContent)), 'overlay', 20000);
  await shot(page, 'picture');
});
