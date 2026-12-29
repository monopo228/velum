import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdirSync, readFileSync, readdirSync, rmSync} from 'node:fs';
import {createServer} from 'node:http';
import path from 'node:path';
import {crc32, deflateSync} from 'node:zlib';
import {launch, until, sleep, BROWSER, BUILT_IN} from '../cdp.mjs';

const CLIP = readFileSync(new URL('clip.mp4', import.meta.url));
const DOWNLOADS = 'E:\\BrowserSSD\\profiles\\test-media-files';
const PNG = (() => {  // 300 x 200, one colour.
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]), out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length); body.copy(out, 4); out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const head = Buffer.from([0, 0, 1, 44, 0, 0, 0, 200, 8, 2, 0, 0, 0]);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(Buffer.alloc(200 * 901))), chunk('IEND', Buffer.alloc(0))]);
})();
const PAGES = {
  '/video': '<title>Клип</title><video id=v src=clip.mp4 width=640 height=360 muted autoplay loop></video>',
  '/photos': `<title>Альбом: лето</title><style>body{margin:0}img{display:block}.over{position:absolute;inset:0 auto auto 0;width:600px;height:400px}</style>
    <img src=big.png width=600 height=400><div class=over></div><img src=other.png width=200 height=150>
    <script>addEventListener('contextmenu', e => { if (!location.hash.includes('allow')) e.preventDefault();
      if (location.hash.includes('own')) { const m = document.createElement('div'); m.style.cssText = 'position:fixed;width:200px;height:200px;left:' + e.clientX + 'px;top:' + e.clientY + 'px'; document.body.append(m); } });</script>`,
  '/empty': '<title>Пусто</title><p>Текст</p>',
};
let browser, server, root, worker;
before(async () => {
  rmSync(DOWNLOADS, {recursive: true, force: true});
  mkdirSync(DOWNLOADS, {recursive: true});
  server = createServer((q, r) => {
    const {pathname} = new URL(q.url, 'http://x');
    if (pathname.endsWith('.png')) { r.setHeader('content-type', 'image/png'); r.end(PNG); return; }
    if (pathname === '/clip.mp4') {
      const range = /bytes=(\d+)-(\d*)/.exec(q.headers.range ?? '');
      const [from, to] = range ? [+range[1], +(range[2] || CLIP.length - 1)] : [0, CLIP.length - 1];
      r.writeHead(range ? 206 : 200, {'content-type': 'video/mp4', 'accept-ranges': 'bytes', 'content-length': to - from + 1, ...(range && {'content-range': `bytes ${from}-${to}/${CLIP.length}`})});
      r.end(q.method === 'HEAD' ? undefined : CLIP.subarray(from, to + 1));
      return;
    }
    if (!PAGES[pathname]) { r.writeHead(404).end(); return; }
    r.setHeader('content-type', 'text/html; charset=utf-8');
    r.end(`<!doctype html>${PAGES[pathname]}`);
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  root = `http://127.0.0.1:${server.address().port}`;
  browser = await launch('media', {prefs: {download: {default_directory: DOWNLOADS, prompt_for_download: false}}});
  const target = await until(async () => (await browser.targets()).find(
      t => t.type === 'service_worker' && t.url.endsWith('/background/main.js')), 'extension worker');
  worker = await browser.attach(target.targetId);
  await until(() => worker.eval('!!globalThis.chrome?.scripting').catch(() => false), 'worker start');
});
after(async () => { await browser?.close(); server.close(); });

const only = {skip: !BUILT_IN && 'needs our build'};

/** The download window for a page, as an ordinary tab. */
async function open(url) {
  const page = await browser.open(root + url);
  await sleep(400);
  const id = await worker.eval(`chrome.tabs.query({url: ${JSON.stringify(`${root}/*`)}}).then(all => all.at(-1).id)`);
  const window = await browser.open(`${await worker.eval('chrome.runtime.getURL("media/index.html")')}?tab=${id}`);
  await until(() => window.eval('document.querySelector("[data-kind][aria-selected=true]") !== null'), 'window');
  return {page, window, close: async () => {
    for (const each of [window, page]) await browser.send('Target.closeTarget', {targetId: each.targetId});
  }};
}
const click = (page, id) => page.eval(`document.getElementById('${id}').click()`);
const kindOf = window => window.eval('document.querySelector("[data-kind][aria-selected=true]").dataset.kind');

/** Text of the menu over a picture, through its closed shadow root. */
async function menuText(page) {
  const {root: node} = await page.cdp('DOM.getDocument', {depth: -1, pierce: true});
  const texts = [];
  const walk = (each, inside) => {
    if (inside && each.nodeName === 'BUTTON') texts.push(each.children?.[0]?.nodeValue);
    for (const next of [...each.children ?? [], ...each.shadowRoots ?? []]) walk(next, inside || each.shadowRoots?.includes(next));
  };
  walk(node, false);
  return texts;
}
async function rightClick(page, x, y, modifiers = 0) {
  for (const type of ['mousePressed', 'mouseReleased']) {
    await page.cdp('Input.dispatchMouseEvent', {type, x, y, button: 'right', clickCount: 1, modifiers});
  }
  await sleep(700);
}

test('menu on a picture whose page forbids it', async () => {
  const page = await browser.open(`${root}/photos`);
  await rightClick(page, 300, 200);
  assert.deepEqual(await menuText(page), ['Копировать картинку', 'Скачать картинку', 'Открыть в новой вкладке']);
  await page.cdp('Input.dispatchKeyEvent', {type: 'rawKeyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27});
  await sleep(100);
  assert.deepEqual(await menuText(page), []);
  await rightClick(page, 900, 600);  // No picture there.
  assert.deepEqual(await menuText(page), []);
  await browser.send('Target.closeTarget', {targetId: page.targetId});
});
test('items of the menu work', async () => {
  const page = await browser.open(`${root}/photos`);
  await rightClick(page, 100, 100);
  // The real clipboard belongs to the user.
  await worker.eval(`(async () => {
    const [tab] = await chrome.tabs.query({url: ${JSON.stringify(`${root}/*`)}});
    await chrome.scripting.executeScript({target: {tabId: tab.id}, func: () => {
      navigator.clipboard.write = async items => {
        const bitmap = await createImageBitmap(await items[0].getType('image/png'));
        document.title = [bitmap.width, bitmap.height].join();
      };
    }});
  })()`);
  const press = async (x, y) => {
    for (const type of ['mousePressed', 'mouseReleased']) await page.cdp('Input.dispatchMouseEvent', {type, x, y, button: 'left', clickCount: 1});
  };
  await press(160, 122);
  await until(() => page.eval('document.title === "300,200"'), 'copied picture');
  await sleep(2000);
  await rightClick(page, 100, 100);
  await until(async () => (await menuText(page)).length === 3, 'second menu');
  if (BUILT_IN) {
    await press(160, 158);
    await until(() => readdirSync(DOWNLOADS).find(name => name === '300,200.png'), 'saved picture');
    rmSync(path.join(DOWNLOADS, '300,200.png'));
  }
  await browser.send('Target.closeTarget', {targetId: page.targetId});
});
test('no menu of ours over the menu of the page', async () => {
  const page = await browser.open(`${root}/photos#own`);
  await rightClick(page, 300, 200);
  assert.deepEqual(await menuText(page), []);
  await browser.send('Target.closeTarget', {targetId: page.targetId});
});
test('the menu can be switched off', async () => {
  await worker.eval(`chrome.storage.local.set({'settings.media': {menu: false}})`);
  const page = await browser.open(`${root}/photos`);
  await rightClick(page, 300, 200);
  assert.deepEqual(await menuText(page), []);
  await worker.eval(`chrome.storage.local.remove('settings.media')`);
  await browser.send('Target.closeTarget', {targetId: page.targetId});
});

test('photo of Google Maps is found by the address', async () => {
  const page = await browser.open('about:blank');
  await page.cdp('Fetch.enable', {patterns: [{urlPattern: 'https://www.google.com/*'}]});
  const body = Buffer.from('<!doctype html><title>Башня</title><body style="margin:0"><canvas width=1000 height=700></canvas>').toString('base64');
  const answer = Buffer.from(`)]}'\n[["//lh3.googleusercontent.com/a-/Face=s48"],["https://lh3.googleusercontent.com/a/Face2=s48"],["https://lh3.googleusercontent.com/gpms-cs-s/Main_2-=k-no"]]`).toString('base64');
  browser.on(m => {
    if (m.method === 'Fetch.requestPaused') page.cdp('Fetch.fulfillRequest', {requestId: m.params.requestId, responseCode: 200, responseHeaders: [{name: 'content-type', value: 'text/html; charset=utf-8'}], body: m.params.request.url.includes('/photometa/') ? answer : body}).catch(() => {});
  });
  const find = async address => {
    await page.cdp('Page.navigate', {url: 'about:blank'});
    await page.cdp('Page.navigate', {url: `https://www.google.com/maps/place/X/@1,2,3a/data=!3m8!1e2!3m6!1sABC!2e10!3e12${address}!7i4000!8i3000!4m7?hl=ru`});
    await until(() => page.eval('document.querySelector("canvas") !== null').catch(() => false), 'map');
    return worker.eval(`(async () => {
      const [tab] = await chrome.tabs.query({url: 'https://www.google.com/*'});
      await chrome.scripting.executeScript({target: {tabId: tab.id}, files: ['media/page.js']});
      return (await chrome.scripting.executeScript({target: {tabId: tab.id}, func: async () => [(await velaMedia.collect()).list[0], await velaMedia.at(300, 300)]}))[0].result;
    })()`);
  };
  for (const [address, name] of [['!6shttps:%2F%2Flh3.googleusercontent.com%2Fgps-cs-s%2FAbc-_1%3Dw203-h270-k-no', 'gps-cs-s/Abc-_1'], ['', 'gpms-cs-s/Main_2-']]) {
    const [listed, there] = await find(address);
    assert.deepEqual(listed.url, `https://lh3.googleusercontent.com/${name}=s0`);
    assert.equal(there.copy, `https://lh3.googleusercontent.com/${name}=s3000`);
    assert.deepEqual([listed.w, listed.h], [4000, 3000]);
  }
  await browser.send('Target.closeTarget', {targetId: page.targetId});
});

test('photos of the page, the main one first', only, async () => {
  const {window, close} = await open('/photos');
  assert.equal(await kindOf(window), 'photo');
  assert.match(await window.eval('document.getElementById("photo-big").src'), /big\.png$/);
  assert.equal(await window.eval('document.querySelectorAll("#others button").length'), 2);
  await click(window, 'photo-save');
  const file = await until(() => readdirSync(DOWNLOADS).find(name => name.endsWith('.png')), 'picture file');
  assert.equal(file, 'Альбом лето.png');
  await close();
});
test('a page with nothing', only, async () => {
  const {window, close} = await open('/empty');
  assert.equal(await kindOf(window), 'video');
  assert.equal(await window.eval('document.getElementById("start").textContent'), 'Поискать на странице');
  await click(window, 'start');
  await until(() => window.eval('!document.getElementById("problem").hidden'), 'answer', 40000);
  assert.match(await window.eval('document.getElementById("problem").textContent'), /не нашлось/);
  await close();
});

const tool = name => path.join(path.dirname(BROWSER), 'media_tools', name);
const probe = file => JSON.parse(execFileSync(tool('ffprobe.exe'), ['-v', 'error', '-show_format', '-show_streams', '-of', 'json', file]));
const finished = async (window, extension) => {
  await until(() => window.eval(`document.querySelector('#tasks .state')?.textContent.startsWith('Готово')`), 'download', 60000);
  return path.join(DOWNLOADS, await window.eval(`document.querySelector('#tasks b').textContent`));
};
test('a section of a video, then its sound', only, async () => {
  const {window, page, close} = await open('/video');
  assert.equal(await kindOf(window), 'video');
  await until(() => window.eval('!document.getElementById("start").disabled'), 'description', 40000);
  assert.equal(await window.eval('document.getElementById("title").textContent'), 'Клип');
  await window.eval(`document.querySelector('[data-part=section]').click()`);
  for (const [id, time] of [['from-text', '0:02'], ['to-text', '5,5']]) {
    await window.eval(`{const e = document.getElementById('${id}'); e.focus(); e.value = '${time}'; e.dispatchEvent(new Event('input')); e.blur();} 0`);
  }
  assert.equal(await window.eval('document.getElementById("taken-length").textContent'), '0:03,5');
  await click(window, 'start');
  const video = await finished(window);
  assert.match(video, /0\.02 - 0\.05\)\.mp4$/);
  const {format, streams} = probe(video);
  assert.ok(Math.abs(format.duration - 3.5) < 0.3, format.duration);
  assert.deepEqual(streams.map(s => s.codec_type).sort(), ['audio', 'video']);
  const [item] = await worker.eval(`chrome.downloads.search({orderBy: ['-startTime'], limit: 1})`);
  assert.equal(path.basename(item.filename), path.basename(video));
  assert.equal(item.state, 'complete');

  // «Начало здесь» takes the moment the page shows.
  await page.eval('v.pause(); v.currentTime = 4');
  await sleep(600);
  await click(window, 'from-here');
  await until(() => window.eval('document.getElementById("from-text").value === "0:04"'), 'moment');

  await window.eval(`document.querySelector('[data-part=whole]').click(); document.querySelector('[data-kind=audio]').click(); document.getElementById('start').click()`);
  await until(() => window.eval(`document.querySelectorAll('#tasks li').length === 2`), 'second task');
  const sound = await finished(window);
  assert.match(sound, /\.mp3$/);
  assert.ok(Math.abs(probe(sound).format.duration - 12) < 0.3);
  assert.deepEqual(readdirSync(DOWNLOADS).filter(name => name.startsWith('.')), []);
  await close();
});
test('arguments are checked', only, async () => {
  const bad = async call => worker.eval(`chrome.velaPrivate.${call}.then(() => 'fine', e => String(e.message))`);
  for (const url of ['file:///C:/Windows/win.ini', '--exec calc', 'chrome://settings', '']) {
    assert.match(await bad(`describeMedia({url: ${JSON.stringify(url)}})`), /Only http/);
    assert.match(await bad(`startMedia({id: 'x', url: ${JSON.stringify(url)}})`), /Only http/);
  }
});
