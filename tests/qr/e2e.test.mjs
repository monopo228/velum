import test, {after, before} from 'node:test';
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {hasBrowser, launch, sleep, until} from '../speech/support/browser.mjs';
import {serve} from '../speech/support/server.mjs';
import {CODES, png, scene} from './support.mjs';

let browser, server, control, clip;
const {link, text, script} = CODES;
const requests = [];
const picture = (...args) => ({type: 'image/png', body: png(scene(...args))});
const log = name => (request, response) => {
  requests.push({name, cookie: request.headers.cookie});
  return pictures[name];
};
const pictures = {};

before(async () => {
  if (!hasBrowser) return;
  pictures.link = picture(400, 300, [{name: 'link', cx: 200, cy: 150, size: 220}]);
  pictures.text = picture(400, 300, [{name: 'text', cx: 200, cy: 150, size: 220}]);
  pictures.script = picture(300, 300, [{name: 'script', cx: 150, cy: 150, size: 240}]);
  server = await serve({
    '/link.png': log('link'), '/text.png': log('text'), '/script.png': log('script'),
    '/clip': (request, response) => {
      const parts = [];
      request.on('data', part => parts.push(part)).on('end', () => { clip = Buffer.concat(parts); response.end(); });
    },
    '/clip.webm': (request, response) => {
      const [, from] = request.headers.range?.match(/bytes=(\d+)-/) ?? [, 0];
      response.writeHead(206, {'content-type': 'video/webm', 'content-length': clip.length - from,
        'content-range': `bytes ${from}-${clip.length - 1}/${clip.length}`, 'accept-ranges': 'bytes'}).end(clip.subarray(from));
    },
    '/': () => `<!doctype html><title>qr</title><body style="margin:20px"><img id="own" src="/link.png" width="400" height="300">
      <img id="other" src="${server.other}/text.png" width="400" height="300">
      <img id="script" src="/script.png" width="300" height="300"></body>`,
    '/video': '<!doctype html><title>video</title><body style="margin:20px"></body>',
  });
  browser = await launch({profile: 'qr', args: ['--autoplay-policy=no-user-gesture-required']});
  const worker = await browser.worker();
  const id = await worker.evaluate('chrome.runtime.id');
  control = await browser.open(`chrome-extension://${id}/manifest.json`);
  await until(() => control.evaluate(`chrome.scripting.getRegisteredContentScripts().then(s => s.some(x => x.id === 'vela-qr'))`), 'watcher registered');
});
after(async () => {
  await browser?.close();
  server?.close();
});

async function hover(page, selector) {
  const [x, y] = await page.evaluate(`(() => { const b = document.querySelector('${selector}').getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; })()`);
  await page.mouse('mouseMoved', x - 3, y);
  await page.mouse('mouseMoved', x, y);
}
const card = async (page, wanted) => until(async () => {
  const shadow = await page.shadow('vela-qr');
  return shadow && await shadow((root, value) => {
    const node = root.querySelector('.card');
    return node?.textContent.includes(value) && {host: node.querySelector('.host')?.textContent,
      buttons: [...node.querySelectorAll('button')].map(b => b.textContent)};
  }, wanted);
}, `card with ${wanted}`, 8000);

test('pictures: own site, another site, dangerous scheme, opening a link', {skip: !hasBrowser, timeout: 40000}, async () => {
  const page = await browser.open(`${server.url}/`);
  await sleep(500);
  assert.equal(await page.shadow('vela-qr'), null);  // Nothing before the pointer comes.

  const loads = requests.length;
  await hover(page, '#own');
  const found = await card(page, link.text);
  assert.deepEqual(found, {host: 'example.org', buttons: ['Открыть в новой вкладке', 'Копировать адрес']});
  assert.equal(requests.length, loads);  // Read from the page, not downloaded again.
  if (process.env.VELA_SHOTS) writeFileSync(`${process.env.VELA_SHOTS}/qr.png`, await page.screenshot());

  await hover(page, '#other');
  assert.deepEqual(await card(page, text.text), {buttons: ['Копировать']});
  assert.equal(requests.at(-1).cookie, undefined);

  await hover(page, '#script');
  assert.deepEqual((await card(page, script.text)).buttons, ['Копировать']);
  const refused = await control.evaluate(`chrome.runtime.sendMessage({target: 'qr', type: 'open', url: 'javascript:alert(1)'})`);
  assert.equal(refused.ok, false);

  await hover(page, '#own');
  await card(page, link.text);
  const [x, y] = await (await page.shadow('vela-qr'))(root => {
    const box = root.querySelector('.card button').getBoundingClientRect();
    return [box.x + box.width / 2, box.y + box.height / 2];
  });
  await page.click(x, y);
  await until(async () => (await browser.targets()).some(t => t.type === 'page' && t.url.startsWith('https://example.org/path')), 'link opened');
});

test('video: playing, paused, and from another site', {skip: !hasBrowser, timeout: 50000}, async () => {
  const page = await browser.open(`${server.url}/video`);
  // A small clip is recorded in the page: first an empty scene, then a code.
  await page.evaluate(`(async () => {
    const image = new Image(); image.src = '/link.png'; await image.decode();
    const canvas = Object.assign(document.createElement('canvas'), {width: 400, height: 300});
    const context = canvas.getContext('2d');
    const started = performance.now();
    const paint = setInterval(() => {
      context.fillStyle = '#7a8'; context.fillRect(0, 0, 400, 300);
      if (performance.now() - started > 700) context.drawImage(image, 0, 0);
      context.fillRect(0, 0, 4 + Math.random() * 4, 4);
    }, 40);
    const recorder = new MediaRecorder(canvas.captureStream(25), {mimeType: 'video/webm'});
    const parts = [];
    recorder.ondataavailable = e => parts.push(e.data);
    recorder.start();
    await new Promise(r => setTimeout(r, 2200));
    await new Promise(r => { recorder.onstop = r; recorder.stop(); });
    clearInterval(paint);
    await fetch('/clip', {method: 'POST', body: new Blob(parts)});
  })()`);
  const play = (source, id) => page.evaluate(`(async () => {
    document.body.innerHTML = '<video id="${id}" muted loop width="600" height="450" src="${source}"></video>';
    await document.querySelector('video').play();
  })()`);

  await play('/clip.webm', 'own');
  await until(() => page.shadow('vela-qr'), 'marker over the playing video', 12000);
  assert.equal(await (await page.shadow('vela-qr'))(root => Boolean(root.querySelector('.card'))), false);
  await hover(page, '#own');
  await card(page, link.text);

  await page.mouse('mouseMoved', 1100, 800);
  await play(`${server.other}/clip.webm`, 'other');
  assert.equal(await page.evaluate(`(() => { const c = document.createElement('canvas').getContext('2d');
    c.drawImage(document.querySelector('video'), 0, 0); try { c.getImageData(0, 0, 1, 1); return false; } catch { return true; } })()`), true);
  await until(() => page.evaluate(`(() => { const v = document.querySelector('video'); if (v.currentTime > 1 && v.currentTime < 1.9) { v.pause(); return true; } })()`), 'moment with the code');
  await until(async () => (await page.shadow('vela-qr'))?.(root => Boolean(root.querySelector('.mark'))), 'marker over the paused video', 8000);
  await hover(page, '#other');
  await card(page, link.text);
});

test('visible area and canvas function for the viewer', {skip: !hasBrowser, timeout: 30000}, async () => {
  const page = await browser.open(`${server.url}/`);
  const tab = await control.evaluate(`chrome.tabs.query({active: true}).then(t => t.find(x => x.url === '${server.url}/').id)`);
  const reply = await control.evaluate(`chrome.runtime.sendMessage({target: 'qr', type: 'visible', tabId: ${tab}})`);
  assert.ok(reply.ok, reply.error);
  assert.ok(reply.result.codes.length >= 2);
  await card(page, reply.result.codes[0].text);

  const codes = await control.evaluate(`(async () => {
    const {scanCanvas} = await import('/qr/decode.js');
    const bitmap = await createImageBitmap(await (await fetch('${server.url}/link.png')).blob());
    const canvas = Object.assign(document.createElement('canvas'), {width: 1600, height: 2200});
    canvas.getContext('2d').drawImage(bitmap, 1000, 1700, 200, 150);
    return scanCanvas(canvas);
  })()`);
  assert.equal(codes.length, 1);
  assert.equal(codes[0].link, link.text);
  assert.ok(Math.abs(codes[0].points[0][0] - 1055) < 15, String(codes[0].points[0]));
});

test('idle page costs nothing', {skip: !hasBrowser, timeout: 30000}, async t => {
  const page = await browser.open(`${server.url}/`);
  await page.cdp('Performance.enable');
  const busy = async () => Object.fromEntries((await page.cdp('Performance.getMetrics')).metrics.map(m => [m.name, m.value])).TaskDuration;
  await sleep(1500);
  const start = await busy();
  await sleep(3000);
  const used = (await busy() - start) * 1000;
  t.diagnostic(`main thread busy ${used.toFixed(1)} ms in 3 s`);
  assert.ok(used < 60);
});
