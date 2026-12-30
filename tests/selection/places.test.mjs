// The same answers outside of ordinary pages: PDF, documents, the reading mode, incognito.
import {after, before, test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createServer} from 'node:http';
import {BUILT_IN, launch, REPO, sleep, until} from '../cdp.mjs';
import {menuTools, words} from '../native/menu.mjs';

const options = {skip: !BUILT_IN && 'needs our own build', timeout: 60000};
const CORE = 'chrome-extension://licifohjoibdhepofcjkfeopmfemedmi';
let browser, server, origin, menu;

function pdf(text) {
  const parts = ['<</Type/Catalog/Pages 2 0 R>>', '<</Type/Pages/Kids[3 0 R]/Count 1>>',
    '<</Type/Page/Parent 2 0 R/MediaBox[0 0 400 300]/Contents 4 0 R/Resources<</Font<</F 5 0 R>>>>>>',
    (body => `<</Length ${body.length}>>stream\n${body}\nendstream`)(`BT /F 40 Tf 40 200 Td (${text}) Tj ET`), '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>'];
  let out = '%PDF-1.4\n';
  const places = parts.map((part, i) => { const at = out.length; out += `${i + 1} 0 obj${part}endobj\n`; return at; });
  const xref = out.length;
  return out + `xref\n0 6\n0000000000 65535 f \n${places.map(at => `${String(at).padStart(10, '0')} 00000 n \n`).join('')}trailer<</Size 6/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF`;
}
const ARTICLE = `<!doctype html><html lang="en"><meta charset="utf-8"><title>A long walk</title><article><h1>A long walk</h1>${'<p>The path goes along the river, past the old mill and the quiet fields, and then up to the village on the hill.</p>'.repeat(8)}<p id="unit">5 ft 11 in</p></article>`;
const shot = (items, name) => process.env.VELA_SHOTS && menu.native('shot', items[0].handle, `${process.env.VELA_SHOTS}/menu-${name}.png`);

before(async () => {
  if (!BUILT_IN) return;
  server = createServer((request, response) => {
    const [type, body] = request.url === '/a.pdf' ? ['application/pdf', pdf('5 ft 11 in')] : request.url === '/text.docx' ?
        ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', readFileSync(`${REPO}/tests/viewer/samples/text.docx`)] : ['text/html', ARTICLE];
    response.writeHead(200, {'content-type': type});
    response.end(body, typeof body === 'string' && type.endsWith('pdf') ? 'latin1' : undefined);
  }).listen(0, '127.0.0.1');
  await new Promise(ok => server.once('listening', ok));
  origin = `http://127.0.0.1:${server.address().port}`;
  browser = await launch('selection-places', {headed: true, args: ['--lang=ru', '--window-size=1000,900', '--window-position=40,20', '--force-renderer-accessibility=basic']});
  menu = await menuTools(browser);
  const control = await browser.open(`${CORE}/hints/index.html`);
  await control.eval(`chrome.velaPrivate.setSelectionOptions({system: 'metric', main: 'RSD'})`);
});
after(async () => { menu?.end(); server?.close(); await browser?.close(); });

// Presses three times in the text and opens the menu there.
async function menuInPdf(page) {
  const {width, height} = await page.eval('({width: innerWidth, height: innerHeight})');
  const seen = [];
  for (const x of [.32, .5, .6]) for (const y of [.28, .33, .38, .24]) {
    const spot = {x: Math.round(width * x), y: Math.round(height * y)};
    for (const clickCount of [1, 2, 3]) for (const type of ['mousePressed', 'mouseReleased']) await page.cdp('Input.dispatchMouseEvent', {type, button: 'left', clickCount, ...spot});
    await sleep(200);
    const items = await menu.openMenuAt(spot, page);
    seen.push(words(items).join('|'));
    if (words(items).includes('Другие единицы: 180,3 см')) return items;
    await menu.closeMenu();
  }
  assert.fail(seen.join('\n'));
}
test('PDF, in our own viewer and in that of Chromium', options, async () => {
  const page = await browser.open(`${origin}/a.pdf`);
  await until(() => page.eval(`document.documentElement.dataset.text === 'ready'`), 'our viewer', 15000);
  shot(await menuInPdf(page), 'pdf');
  await menu.closeMenu();
  await page.eval(`[...document.querySelectorAll('button, a')].find(e => e.textContent.trim() === 'Стандартный просмотр').click()`);
  await until(() => page.eval(`!location.href.includes('viewer/index.html')`).catch(() => false), 'the viewer of Chromium');
  await sleep(2500);
  await menuInPdf(page);
  await menu.closeMenu();
});
test('a document of Word', options, async () => {
  const page = await browser.open(`${CORE}/viewer/index.html?src=${encodeURIComponent(origin + '/text.docx')}`);
  const spot = await until(() => page.eval(`(() => {
    const roots = [document, ...[...document.querySelectorAll('iframe')].map(f => { try { return f.contentDocument; } catch { return null; } }).filter(Boolean)];
    for (const root of roots) { const p = [...root.querySelectorAll('p')].find(p => p.textContent.includes('љубав')); if (!p) continue;
      p.scrollIntoView({block: 'center'}); root.getSelection().selectAllChildren(p);
      const r = root.createRange(); r.selectNodeContents(p); const b = r.getBoundingClientRect(), f = root.defaultView.frameElement?.getBoundingClientRect() ?? {x: 0, y: 0};
      return {x: f.x + b.x + 20, y: f.y + b.y + b.height / 2}; } })()`), 'the text', 15000);
  const names = words(await menu.openMenuAt(spot, page));
  assert.ok(names.some(name => name.startsWith('Копировать латиницей: Srpski')), names.join('|'));
  await menu.closeMenu();
});
test('incognito', options, async () => {
  const own = await launch('selection-incognito', {headed: true, args: ['--lang=ru', '--incognito', '--window-size=1000,900', '--window-position=40,20']});
  const tools = await menuTools(own);
  try {
    const page = await own.attach((await own.targets()).find(({type, url}) => type === 'page' && url === 'about:blank').targetId);
    await page.cdp('Page.navigate', {url: origin});
    await until(() => page.eval(`document.readyState === 'complete' && Boolean(document.getElementById('unit'))`).catch(() => false), 'page');
    const names = words(await tools.openMenu('unit', page));
    assert.ok(names.includes('Другие единицы: 180,3 см'), names.join('|'));
    assert.ok(!names.some(name => name.startsWith('Перев')), 'nothing is translated in incognito');
    await tools.closeMenu();
  } finally { tools.end(); await own.close(); }
});
test('the reading mode', options, async () => {
  const page = await browser.open(origin);
  await page.eval(`getSelection().selectAllChildren(unit)`);
  const items = await menu.openMenu('unit', page);
  await menu.press(items.find(({name}) => name.startsWith('Открыть в режиме чтения')));
  const target = await until(async () => (await browser.targets()).find(({url}) => url.includes('read-anything')), 'the panel');
  const panel = await browser.attach(target.targetId);
  const find = `(() => { const all = root => [...root.querySelectorAll('*')].flatMap(e => [e, ...e.shadowRoot ? all(e.shadowRoot) : []]);
    const e = all(document).filter(e => e.childNodes.length === 1 && e.firstChild.nodeType === 3 && e.textContent.trim() === '5 ft 11 in' && !e.children.length).at(-1); return e; })()`;
  await until(() => panel.eval(`Boolean(${find})`), 'the article', 15000);
  const spot = await panel.eval(`(() => { const e = ${find}; e.scrollIntoView({block: 'center'}); const s = e.getRootNode().getSelection?.() ?? getSelection(); s.setBaseAndExtent(e.firstChild, 0, e.firstChild, e.firstChild.length);
    const r = document.createRange(); r.selectNodeContents(e); const b = r.getBoundingClientRect(); return {x: b.x + 10, y: b.y + b.height / 2}; })()`);
  await sleep(500);
  const names = words(await menu.openMenuAt(spot, panel));
  assert.ok(names.includes('Другие единицы: 180,3 см'), names.join('|'));
  await menu.closeMenu();
});
