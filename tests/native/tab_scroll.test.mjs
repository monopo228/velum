import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createServer} from 'node:http';
import {launch, REPO, until, sleep} from '../cdp.mjs';

const header = readFileSync(`${REPO}/overlay/vela/browser/tab_click_scroll_script.h`, 'utf8');
const SCRIPT = header.match(/uR"js\(([\s\S]*?)\)js"/)[1];
const PAGES = {
  '/long': '<div style="height:9000px">x</div>',
  '/app': `<style>html,body{height:100%;margin:0;overflow:hidden}main{height:100%;overflow:auto}</style>
    <main id=m><div style="height:9000px">x</div></main>`,
  '/shadow': `<style>html,body{height:100%;margin:0;overflow:hidden}</style><x-app></x-app><script>
    customElements.define('x-app',class extends HTMLElement{connectedCallback(){this.attachShadow({mode:'open'}).innerHTML=
    '<div id=m style="height:100vh;overflow:auto"><div style="height:9000px">x</div></div>'}})</script>`,
  '/sidebar': `<style>html,body{height:100%;margin:0;overflow:hidden}body{display:flex}
    div.s{overflow:auto;height:100%}</style><div class=s id=nav style="width:200px"><p style="height:5000px"></p></div>
    <div class=s id=m style="flex:1"><p style="height:9000px"></p></div>`,
  '/short': '<p>short</p>',
};
let browser, server, origin;
before(async () => {
  server = createServer((q, r) => {
    r.setHeader('content-type', 'text/html');
    r.end('<!doctype html>' + (PAGES[q.url] ?? ''));
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  origin = `http://127.0.0.1:${server.address().port}`;
  browser = await launch('scroll', {extension: false});
});
after(async () => { await browser?.close(); server.close(); });

async function setup(path) {
  const page = await browser.open(origin + path);
  const {frameTree} = await page.cdp('Page.getFrameTree');
  const {executionContextId} = await page.cdp('Page.createIsolatedWorld',
      {frameId: frameTree.frame.id, worldName: 'vela'});
  const click = () => page.cdp('Runtime.evaluate',
      {expression: SCRIPT, contextId: executionContextId, returnByValue: true})
      .then(r => { assert.ok(!r.exceptionDetails, JSON.stringify(r.exceptionDetails)); return r.result.value; });
  return {page, click};
}
const cases = {
  '/long': 'document.scrollingElement',
  '/app': 'document.querySelector("#m")',
  '/shadow': 'document.querySelector("x-app").shadowRoot.querySelector("#m")',
  '/sidebar': 'document.querySelector("#m")',
};
for (const [path, element] of Object.entries(cases)) {
  test(`to top and back: ${path}`, {timeout: 30000}, async () => {
    const {page, click} = await setup(path);
    const top = () => page.eval(`${element}.scrollTop`);
    await page.eval(`${element}.scrollTop = 4321`);
    assert.equal(await click(), 'top');
    await until(async () => await top() === 0, 'reached top');
    assert.equal(await click(), 'restored');
    await until(async () => await top() === 4321, 'restored position');
    // A new position replaces the old one.
    await page.eval(`${element}.scrollTop = 1000`);
    assert.equal(await click(), 'top');
    await until(async () => await top() === 0, 'top again');
    assert.equal(await click(), 'restored');
    await until(async () => await top() === 1000, 'restored new position');
  });
}
test('second click during the animation goes back', {timeout: 30000}, async () => {
  const {page, click} = await setup('/long');
  await page.eval('scrollTo(0, 6000)');
  assert.equal(await click(), 'top');
  await sleep(60);
  assert.equal(await click(), 'restored');
  await until(async () => await page.eval('scrollY') === 6000, 'returned');
});
test('short page does nothing', {timeout: 30000}, async () => {
  const {click} = await setup('/short');
  assert.equal(await click(), 'none');
});
test('position from another SPA route is not reused', {timeout: 30000}, async () => {
  const {page, click} = await setup('/long');
  await page.eval('scrollTo(0, 3000)');
  await click();
  await until(async () => await page.eval('scrollY') === 0, 'top');
  await page.eval('history.pushState(0, "", "/other")');
  assert.equal(await click(), 'none');
});
