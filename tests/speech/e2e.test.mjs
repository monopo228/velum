import test, {after, before} from 'node:test';
import assert from 'node:assert/strict';
import {createReadStream, existsSync, writeFileSync} from 'node:fs';
import {hasBrowser, launch, sleep, until} from './support/browser.mjs';
import {serve} from './support/server.mjs';

const MODEL = process.env.VELA_TTS_MODEL ?? 'E:/BrowserSSD/models/supertonic-3';
const paragraph = 'Утром город просыпается медленно, и на улицах почти никого нет. Дворники убирают листья, а пекарни открывают двери. ';
const PAGE = `<!doctype html><html lang="ru"><title>Утро в городе</title>
<nav><a href="#">Главная</a> <a href="#">Рубрики навигации</a></nav>
<main><article><h1>Утро в городе</h1>
<p>Первое предложение статьи. Мы открыли <b>Google Chrome</b> и прочитали новости.</p>
<p id="sr">Наш гость сказал: «Dobar dan, kako ste danas?» и улыбнулся.</p>
<p>${paragraph.repeat(3)}</p><p>${paragraph.repeat(3)}</p></article></main>
<aside class="ad sidebar">Купите слона со скидкой</aside>
<section id="comments" class="comments"><p>Первый комментарий читателя</p></section></html>`;

let browser, server, control, api;
before(async () => {
  if (!hasBrowser) return;
  server = await serve({'/': PAGE, '/other': '<title>other</title>Другая вкладка'});
  browser = await launch({profile: 'speech'});
  const worker = await browser.worker();
  // --mute-audio does not reach Windows voices: they are silenced by volume.
  await worker.evaluate(`chrome.storage.local.set({'settings.speech': {volume: 0, rate: 2}})`);
  const id = await worker.evaluate('chrome.runtime.id');
  control = await browser.open(`chrome-extension://${id}/manifest.json`);
  api = async (type, payload = {}) => {
    const reply = await control.evaluate(
        `chrome.runtime.sendMessage(${JSON.stringify({target: 'speech', type, ...payload})})`);
    if (!reply.ok) throw new Error(reply.error);
    return reply.result;
  };
});
after(async () => {
  await browser?.close();
  server?.close();
});

const tabId = url => control.evaluate(`chrome.tabs.query({}).then(t => t.find(x => x.url === ${JSON.stringify(url)}).id)`);
const highlighted = page => page.evaluate(
    `[...CSS.highlights.get('vela-speech') ?? []].map(String).join('')`);

test('article: main text only, player, highlighting, queue commands, other tab', {skip: !hasBrowser, timeout: 60000}, async () => {
  const page = await browser.open(`${server.url}/`);
  const state = await api('speakArticle', {tabId: await tabId(`${server.url}/`)});
  assert.equal(state.status, 'playing');
  const items = await control.evaluate(`chrome.storage.session.get('speech.queue').then(s => s['speech.queue'].items)`);
  const text = items.map(item => item.text).join(' ');
  assert.match(text, /^Утро в городе/);
  assert.doesNotMatch(text, /навигации|слона|комментарий/);
  assert.deepEqual(items.find(i => /Google/.test(i.text)).segments.map(s => s.lang), ['ru', 'en', 'ru']);
  assert.deepEqual(items.find(i => /Dobar/.test(i.text)).segments.map(s => s.lang), ['ru', 'sr-Latn', 'ru']);

  await until(async () => await highlighted(page) === 'Утро в городе', 'title highlighted');
  const shadow = await until(() => page.shadow('vela-player'), 'player');
  assert.match(await shadow(root => root.querySelector('.count').textContent), /^1 \/ \d+$/);
  assert.equal(await shadow(root => root.querySelector('.offer').hidden), false, 'the live voice is offered');

  await api('control', {command: 'next'});
  await until(async () => await highlighted(page) === 'Первое предложение статьи.', 'second sentence');
  await api('control', {command: 'pause'});
  const paused = await api('state');
  await sleep(1500);
  assert.equal((await api('state')).index, paused.index);
  await api('control', {command: 'previous'});
  assert.equal((await api('state')).index, paused.index - 1);

  if (process.env.VELA_SHOTS) writeFileSync(`${process.env.VELA_SHOTS}/player.png`, await page.screenshot());

  // The real button, with a real mouse.
  const [x, y] = await shadow(root => {
    const box = root.querySelector('button[data-name=pause]').getBoundingClientRect();
    return [box.x + box.width / 2, box.y + box.height / 2];
  });
  await page.click(x, y);
  await until(async () => (await api('state')).status === 'playing', 'resumed by click');

  // Continues in the background tab.
  await browser.open(`${server.url}/other`);
  const from = (await api('state')).index;
  await until(async () => (await api('state')).index >= from + 2, 'reading goes on in the background', 30000);

  await api('control', {command: 'stop'});
  await until(async () => !await page.shadow('vela-player'), 'player removed');
  assert.equal(await highlighted(page), '');
});

test('selection', {skip: !hasBrowser, timeout: 30000}, async () => {
  const page = await browser.open(`${server.url}/?s`);
  await page.evaluate(`getSelection().selectAllChildren(document.querySelector('#sr'))`);
  const state = await api('speakSelection', {tabId: await tabId(`${server.url}/?s`), frameId: 0});
  assert.equal(state.count, 1);
  assert.match(state.text, /^Наш гость сказал/);
  await until(async () => /улыбнулся\.$/.test(await highlighted(page)), 'highlight');
  await until(async () => (await api('state')).status === 'idle', 'reads to the end', 20000);
});

test('queue survives the end of the service worker', {skip: !hasBrowser, timeout: 40000}, async () => {
  await api('speakText', {text: 'Первое предложение. Второе предложение. Третье.'});
  await api('control', {command: 'pause'});
  const worker = await browser.worker();
  await worker.evaluate('globalThis.firstLife = true');
  await browser.send('Target.closeTarget', {targetId: worker.targetId});
  await sleep(1000);
  const state = await api('state');
  assert.equal(await (await browser.worker()).evaluate('typeof firstLife'), 'undefined');
  assert.equal(state.status, 'paused');
  assert.equal(state.count, 3);
  await api('control', {command: 'resume'});
  await until(async () => (await api('state')).status === 'idle', 'reads to the end', 20000);
});

test('neural voice end to end', {skip: !hasBrowser || !existsSync(MODEL), timeout: 60000}, async () => {
  const {FILES} = await import('../../modules/core/speech/neural/files.js');
  const models = await serve(Object.fromEntries(FILES.map(({path, size}) => [`/${path}`, (request, response) => {
    response.writeHead(200, {'content-length': size});
    createReadStream(`${MODEL}/${path}`).pipe(response);
  }])));
  try {
    const status = await control.evaluate(`(async () => {
      const store = await import('/speech/neural/store.js');
      await store.install({base: '${models.url}/'});
      return store.status();
    })()`);
    assert.ok(status.installed);
    await control.evaluate(`chrome.storage.local.set({'settings.speech': {engine: 'neural', neuralAccepted: true, rate: 2}})`);
    await sleep(200);
    const started = await api('speakText', {text: 'Привет! Добар дан, како сте? This sentence is in English.'});
    assert.equal(started.engine, 'neural');
    await until(async () => (await api('state')).status === 'idle', 'reads to the end', 40000);
    assert.equal((await api('state')).notice, '');

    // The produced signal: plausible length, neither silent nor clipped.
    for (const [lang, text] of [['ru', 'Сегодня хорошая погода.'], ['en', 'The weather is nice today.'], ['sr-Cyrl', 'Данас је лепо време.']]) {
      const clip = await control.evaluate(`new Promise((resolve, reject) => {
        const worker = globalThis.testWorker ??= new Worker('/speech/neural/worker.js', {type: 'module'});
        worker.onerror = e => reject(new Error(e.message));
        worker.onmessage = ({data}) => {
          if (data.error) return reject(new Error(data.error));
          let sum = 0, peak = 0;
          for (const v of data.samples) { sum += v * v; peak = Math.max(peak, Math.abs(v)); }
          resolve({seconds: data.samples.length / data.sampleRate, rms: Math.sqrt(sum / data.samples.length),
            peak, provider: data.provider, ms: Math.round(data.synthMs)});
        };
        worker.postMessage(${JSON.stringify({id: 1, text, lang, voice: 'F1'})});
      })`);
      console.log(lang, JSON.stringify(clip));
      assert.ok(clip.seconds > 0.8 && clip.seconds < 6);
      assert.ok(clip.rms > 0.01 && clip.peak < 1);
    }
  } finally {
    models.close();
  }
});
