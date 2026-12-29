// Volume and speed of the page's player, as the small window reads and changes them.
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {launch, REPO, until} from '../cdp.mjs';

const SCRIPT = readFileSync(`${REPO}/overlay/vela/browser/pip_player_script.h`, 'utf8')
    .match(/uR"js\(([\s\S]*?)\)js"/)[1];
let browser;
before(async () => { browser = await launch('pip'); });
after(() => browser?.close());

// Opens `html` as if it came from `url` and returns a caller of the script.
async function open(url, html, find) {
  const page = await browser.open('about:blank');
  await page.cdp('Fetch.enable', {patterns: [{urlPattern: 'https://*'}]});
  browser.on(({method, params}) => {
    if (method !== 'Fetch.requestPaused' || params.request.url !== url) return;
    page.cdp('Fetch.fulfillRequest', {requestId: params.requestId, responseCode: 200,
      responseHeaders: [{name: 'content-type', value: 'text/html'}],
      body: Buffer.from('<!doctype html>' + html).toString('base64')}).catch(() => {});
  });
  await page.cdp('Page.navigate', {url});
  await until(() => page.eval(`location.href === ${JSON.stringify(url)} && document.readyState === 'complete'`), url);
  const {frameTree} = await page.cdp('Page.getFrameTree');
  const {executionContextId} = await page.cdp('Page.createIsolatedWorld', {frameId: frameTree.frame.id, worldName: 'vela'});
  const run = async expression => {
    const r = await page.cdp('Runtime.evaluate', {expression, contextId: executionContextId, returnByValue: true});
    assert.ok(!r.exceptionDetails, JSON.stringify(r.exceptionDetails));
    return r.result.value;
  };
  if (find) await run(find);
  return {page, command: c => run(`${SCRIPT}(${JSON.stringify(c)})`)};
}
const own = `Object.defineProperty(document, 'pictureInPictureElement', {get: () => document.querySelector('video')}); 1`;

test('no video of this page in the window', async () => {
  const {command} = await open('https://example.com/none', '<video></video>');
  assert.equal(await command({volume: .5}), null);
});
test('an ordinary player', async () => {
  const {page, command} = await open('https://example.com/video', '<video muted></video>', own);
  assert.deepEqual(await command({}), [1, true, 1]);
  assert.deepEqual(await command({volume: .5}), [.5, false, 1]);
  assert.deepEqual(await command({muted: true}), [.5, true, 1]);
  assert.deepEqual(await command({volume: 0}), [0, true, 1]);
  assert.deepEqual(await command({rate: 1.5}), [0, true, 1.5]);
  assert.deepEqual(await page.eval(`(v => [v.volume, v.muted, v.playbackRate])(document.querySelector('video'))`), [0, true, 1.5]);
});
test('YouTube is asked through its own player', async () => {
  const {page, command} = await open('https://www.youtube.com/watch?v=test', `<div class="html5-video-player"><video></video></div><script>
    const p = document.querySelector('div'), v = p.firstChild; let volume = 70, muted = true; window.calls = [];
    Object.assign(p, {getVolume: () => volume, isMuted: () => muted, setVolume: x => { calls.push(x); volume = x; v.volume = x / 200; },
      mute: () => { muted = true; }, unMute: () => { muted = false; }, setPlaybackRate: r => { calls.push('r' + r); v.playbackRate = r; }});
    </script>`, own);
  // The element has half of the volume, like with YouTube's loudness correction.
  assert.deepEqual(await command({}), [.7, true, 1]);
  assert.deepEqual(await command({volume: .4}), [.4, false, 1]);
  assert.deepEqual(await command({}), [.4, false, 1]);
  assert.deepEqual(await command({muted: true}), [.4, true, 1]);
  assert.deepEqual(await command({rate: 2}), [.4, true, 2]);
  assert.deepEqual(await page.eval('calls'), [40, 'r2']);
});
