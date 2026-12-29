// End-to-end checks in Chrome for Testing: rendering, selection, interception.
import test, {before, after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {launch, serve, samples, sleep} from './tools/cdp.mjs';
import {unzipSync, zipSync, strToU8, strFromU8} from '../../modules/core/viewer/vendor/fflate/fflate.js';

let b, s;
const file = f => new Uint8Array(fs.readFileSync(path.join(samples, f)));
const send = (bytes, type) => (q, r) => { r.writeHead(200, {'content-type': type}); r.end(Buffer.from(bytes)); };
const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

function hostileDocx() {
  const z = unzipSync(file('text.docx')), rel = 'word/_rels/document.xml.rels', doc = 'word/document.xml', css = 'word/styles.xml';
  z[rel] = strToU8(strFromU8(z[rel]).replace('https://example.com/', 'javascript:window.pwned=1'));
  z[doc] = strToU8(strFromU8(z[doc]).replace('Жирный', '&lt;img src=x onerror="window.pwned=1"&gt;'));
  z[css] = strToU8(strFromU8(z[css]).replace(/w:styleId="1"/, 'w:styleId="1} #bar{display:none} .x{"'));
  return zipSync(z);
}
const bomb = zipSync({'word/document.xml': new Uint8Array(60e6), '[Content_Types].xml': strToU8('<Types/>')});

before(async () => {
  s = await serve({
    'hostile.docx': send(hostileDocx(), DOCX), 'bomb.docx': send(bomb, DOCX),
    'broken.docx': send(file('text.docx').slice(0, 5000), DOCX),
    'long.csv': send(Buffer.from(Array.from({length: 12000}, (_, i) => `строка ${i},${i},${i * 2}`).join('\n')), 'text/csv'),
    'login.php': send(Buffer.from('<p>login'), 'text/html'),
    'setcookie': (q, r) => { r.writeHead(200, {'set-cookie': 'sid=1; SameSite=Strict; HttpOnly', 'content-type': 'text/html'}); r.end('<title>ok</title>'); },
    'post': (q, r) => { r.writeHead(200, {'content-type': 'application/pdf'}); fs.createReadStream(path.join(samples, 'text.pdf')).pipe(r); },
  });
  b = await launch({name: 'viewer', war: true});
  await b.send('Browser.setDownloadBehavior', {behavior: 'allow', downloadPath: path.join(b.profile, 'dl'), eventsEnabled: true});
});
after(async () => { await b?.close(); s?.close(); });

const view = async (f, state = 'ready') => {
  const p = await b.open(`${b.viewer}?src=${encodeURIComponent(f.includes(':') ? f : s.url + f)}`);
  await p.wait(`document.documentElement.dataset.state === ${JSON.stringify(state)}`);
  return p;
};
const selected = p => p.eval('(() => { getSelection().selectAllChildren(document.getElementById("content")); return getSelection().toString().replace(/\\s+/g, " "); })()');

const EXPECT = {
  'text.docx': 'Српски ћирилица: љубав', 'text.doc': 'Српски ћирилица: љубав', 'text.odt': 'Српски ћирилица: љубав', 'text.rtf': 'Српски ћирилица: љубав',
  'text.pdf': 'Српски ћирилица: љубав', 'table.xlsx': 'Љубичасто грожђе', 'table.xls': 'Љубичасто грожђе', 'table.ods': 'Љубичасто грожђе', 'table.csv': 'Љубичасто грожђе',
  'slides.pptx': 'žut đak', 'slides.ppt': 'žut đak', 'slides.odp': 'žut đak', 'text.txt': 'žut đak', 'text-cp1251.txt': 'ћирилица: љубав', 'text.md': 'žut đak',
};
test('every format gives selectable text', {concurrency: 5}, async t => {
  await Promise.all(Object.entries(EXPECT).map(([f, want]) => t.test(f, async () => {
    const p = await view(f);
    if (f.endsWith('.pdf')) await p.wait('document.documentElement.dataset.text === "ready"');
    const text = await selected(p);
    assert.ok(text.includes(want), text.slice(0, 200));
    assert.ok(!/<b>|window\.pwned/.test(text) || f === 'text.md');
    assert.deepEqual(p.errors, []);
    await p.close();
  })));
});

test('a mouse drag selects PDF text under the pointer', async () => {
  const p = await view('text.pdf');
  await p.wait('document.documentElement.dataset.text === "ready"');
  await b.send('Target.activateTarget', {targetId: p.targetId});
  const r = await p.eval(`(() => { const e = [...document.querySelectorAll('.textLayer span')].find(x => /English text/.test(x.textContent)); const r = e.getBoundingClientRect(); return [r.left + 1, r.top + r.height / 2, r.right - 1]; })()`);
  const mouse = (type, x) => p.send('Input.dispatchMouseEvent', {type, x, y: r[1], button: 'left', buttons: 1, clickCount: 1});
  await mouse('mousePressed', r[0]); await mouse('mouseMoved', (r[0] + r[2]) / 2); await mouse('mouseMoved', r[2]); await mouse('mouseReleased', r[2]);
  assert.match(await p.eval('getSelection().toString()'), /^English text/);
});

test('search reaches sheets that are not shown', async () => {
  const p = await view('table.xlsx');
  await p.wait('document.querySelectorAll(".grid")[1].textContent.includes("булок")');
  assert.equal(await p.eval('document.querySelectorAll(".grid")[1].getAttribute("hidden")'), 'until-found');
  await p.eval('document.querySelectorAll(".grid")[1].dispatchEvent(new Event("beforematch", {bubbles: true}))');
  assert.equal(await p.eval('document.querySelector("#tabs [aria-selected=true]").textContent'), 'Second sheet');
});

test('a long table is complete in the DOM and stays responsive', async () => {
  const p = await view('long.csv');
  await p.wait('document.querySelectorAll(".grid tr").length === 12000');
  assert.ok(await p.eval('document.querySelector(".grid").textContent.includes("строка 11999")'));
});

test('Vela content scripts run inside the viewer', async () => {
  const p = await view('text.txt');
  assert.ok(await p.eval('[...document.scripts].some(x => /content/.test(x.src) && !x.src.includes("/viewer/"))'));
});

test('hostile documents do not run code or restyle the viewer', async () => {
  const [d, m] = await Promise.all([view('hostile.docx'), view('text.md')]);
  await sleep(300);
  for (const p of [d, m]) {
    assert.equal(await p.eval('window.pwned'), undefined);
    assert.equal(await p.eval('[...document.querySelectorAll("#content a[href]")].every(a => /^(https?|mailto):|^#/.test(a.getAttribute("href")) && (a.hash && a.pathname === location.pathname || a.rel.includes("noopener")))'), true);
    assert.ok(await p.eval('document.querySelector("#bar").offsetHeight > 0'));
  }
  assert.ok((await selected(d)).includes('<img src=x'));
});

test('bad files give a clear message', async () => {
  const [z, x, h] = await Promise.all([view('bomb.docx', 'error'), view('broken.docx', 'error'), view('login.php', 'error')]);
  assert.match(await z.eval('document.querySelector(".problem").innerText'), /слишком большой объём/);
  assert.match(await x.eval('document.querySelector(".problem").innerText'), /повреждён/);
  assert.match(await h.eval('document.querySelector(".problem").innerText'), /веб-страницу/);
});

test('navigations to documents open in the viewer', async t => {
  const w = await b.worker();
  await w.wait('chrome.declarativeNetRequest.getDynamicRules().then(r => r.length > 30)');
  const land = async (url, wait = 1500) => {
    const p = await b.open('about:blank');
    await p.send('Page.navigate', {url}).catch(() => {});
    await sleep(wait);
    return (await b.targets()).find(x => x.targetId === p.targetId)?.url ?? '';
  };
  const seen = u => u.startsWith(b.viewer);
  const setup = await b.open(`${s.url}setcookie`); await sleep(300); await setup.close();
  await Promise.all([
    t.test('by MIME type, with query and fragment', async () => { const u = await land(`${s.url}text.docx?a=1&b=2#x`); assert.ok(seen(u) && u.endsWith('text.docx?a=1&b=2#x'), u); }),
    t.test('by extension when the type is generic', async () => assert.ok(seen(await land(`${s.url}text.doc?octet`)))),
    t.test('PDF', async () => assert.ok(seen(await land(`${s.url}text.pdf`)))),
    t.test('Markdown', async () => assert.ok(seen(await land(`${s.url}text.md`)))),
    t.test('local file', async () => assert.ok(seen(await land(pathToFileURL(path.join(samples, 'text.odt')).href)))),
    t.test('address that needs a SameSite=Strict cookie', async () => {
      const p = await b.open(`${s.url}text.rtf?cookie`);
      await p.wait('document.documentElement.dataset.state === "ready"');
      assert.ok((await selected(p)).includes('Документ Vela'));
    }),
    t.test('attachments stay downloads', async () => assert.ok(!seen(await land(`${s.url}text.docx?attachment`)))),
    t.test('plain text stays native', async () => assert.equal(await land(`${s.url}text.txt`), `${s.url}text.txt`)),
    t.test('POST results are left alone', async () => {
      const p = await b.open(`${s.url}setcookie`); await sleep(300);
      await p.eval('(() => { const f = document.createElement("form"); f.method = "post"; f.action = "/post"; document.body.append(f); f.submit(); })()');
      await sleep(1200);
      assert.equal((await b.targets()).find(x => x.targetId === p.targetId).url, `${s.url}post`);
    }),
  ]);
  await t.test('a type can be switched off', async () => {
    await w.eval(`chrome.storage.local.set({'settings.viewer': {types: {odt: false}}})`);
    await sleep(500);
    assert.ok(!seen(await land(`${s.url}text.odt`)));
    assert.ok(seen(await land(`${s.url}text.rtf`)));
  });
});

test('the standard PDF viewer can be opened from the toolbar', async () => {
  const p = await view('text.pdf');
  await p.eval('document.querySelector("#native").click()');
  await sleep(1500);
  assert.equal((await b.targets()).find(x => x.targetId === p.targetId).url, `${s.url}text.pdf`);
});

test('the original is saved byte for byte', async () => {
  const p = await view('text.docx');
  await p.eval('document.querySelector("#save").click()');
  const out = path.join(b.profile, 'dl', 'text.docx');
  for (let i = 0; i < 50 && !fs.existsSync(out); i++) await sleep(100);
  await sleep(200);
  assert.deepEqual(new Uint8Array(fs.readFileSync(out)), file('text.docx'));
});

test('a dropped file opens', async () => {
  const p = await b.open(b.viewer);
  await p.wait('document.documentElement.dataset.state === "idle"');
  await p.eval(`(async () => { const d = new DataTransfer(); d.items.add(new File(['# Заголовок'], 'x.md')); dispatchEvent(new DragEvent('drop', {dataTransfer: d, bubbles: true, cancelable: true})); })()`);
  await p.wait('document.querySelector("#content h1")?.textContent === "Заголовок"');
});

test('OCR reads Russian, English and both Serbian scripts from a scan', async () => {
  const p = await view('scan.pdf');
  await p.wait('!document.querySelector("#notice").hidden');
  await p.eval('document.querySelector("#ocr").click()');
  await p.wait('document.documentElement.dataset.ocr', 40000);
  const text = await selected(p);
  for (const w of ['Русский текст', 'English text', 'ljubav', 'љубав, њива']) assert.ok(text.includes(w), text);
});
