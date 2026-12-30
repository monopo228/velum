// upgrade.mjs <old exe> <new exe>: a profile made by the old version keeps everything in the new one
import {spawn} from 'node:child_process'; import {existsSync, readFileSync, rmSync} from 'node:fs'; import assert from 'node:assert/strict'; import {createServer} from 'node:http';
const sleep = ms => new Promise(r => setTimeout(r, ms)), CORE = 'chrome-extension://licifohjoibdhepofcjkfeopmfemedmi/', base = 'E:/BrowserSSD/profiles/test-upgrade';
rmSync(base, {recursive: true, force: true}); const server = createServer((q, r) => { r.writeHead(200, {'content-type': 'text/html', 'set-cookie': 'kept=1; max-age=99999'}); r.end('<title>visited</title>hello'); }).listen(0, '127.0.0.1'); await new Promise(r => server.once('listening', r)); const site = `http://127.0.0.1:${server.address().port}/`;
async function start(exe) {
  rmSync(base + '/DevToolsActivePort', {force: true}); const child = spawn(exe, [`--user-data-dir=${base}`, '--remote-debugging-port=0', '--headless=new', '--no-first-run', '--velum-import-root=E:\\BrowserSSD\\profiles\\test-none', 'about:blank'], {stdio: 'ignore'});
  while (!existsSync(base + '/DevToolsActivePort') || !readFileSync(base + '/DevToolsActivePort', 'utf8').includes('\n')) await sleep(20);
  const [port, path] = readFileSync(base + '/DevToolsActivePort', 'utf8').split('\n'); const ws = new WebSocket(`ws://127.0.0.1:${port}${path.trim()}`); await new Promise(r => ws.onopen = r); let id = 0; const w = new Map(); ws.onmessage = e => { const m = JSON.parse(e.data); w.get(m.id)?.(m); };
  const send = (method, params = {}, sessionId) => new Promise(r => { w.set(++id, r); ws.send(JSON.stringify({id, method, params, sessionId})); });
  return {async open(url) { const {targetId} = (await send('Target.createTarget', {url})).result, {sessionId} = (await send('Target.attachToTarget', {targetId, flatten: true})).result; await sleep(2500);
    return async expression => { const r = await send('Runtime.evaluate', {expression, awaitPromise: true, returnByValue: true}, sessionId); assert.ok(!r.result?.exceptionDetails && !r.error, JSON.stringify(r)); return r.result.result.value; }; },
    async close() { const done = new Promise(r => child.once('exit', r)); send('Browser.close'); await Promise.race([done, sleep(8000).then(() => child.kill())]); await sleep(500); }};
}
const SNAP = `(async () => ({storage: await chrome.storage.local.get(), marks: JSON.stringify((await chrome.bookmarks.getTree())[0].children), quick: await chrome.velaPrivate.getQuickButton(), history: (await chrome.history.search({text: '', startTime: 0})).map(h => h.url).filter(u => u.startsWith('http')).sort()}))()`;
let b = await start(process.argv[2]), page = await b.open(CORE + 'hints/index.html'); await b.open(site);
await page(`(async () => { await chrome.storage.local.set({'settings.paste': {enabled: false}, 'settings.speech': {rate: 1.4}}); await chrome.bookmarks.create({title: 'Моя закладка', url: 'https://example.com/a'}); await chrome.velaPrivate.setQuickButton({url: 'https://claude.ai/', title: 'Claude', png: ''}); })()`);
await sleep(1500); const before = await page(SNAP); await b.close();
b = await start(process.argv[3]); page = await b.open(CORE + 'hints/index.html'); const after = await page(SNAP);
for (const key of ['settings.paste', 'settings.speech', ...Object.keys(before.storage)]) if (JSON.stringify(after.storage[key]) !== JSON.stringify(before.storage[key])) console.log('changed', key, JSON.stringify(before.storage[key])?.slice(0, 200), '->', JSON.stringify(after.storage[key])?.slice(0, 200));
assert.deepEqual(after.storage['settings.paste'], {enabled: false}); assert.equal(after.marks, before.marks); assert.deepEqual(after.quick, before.quick); assert.deepEqual(after.history, before.history);
const opts = await page('chrome.velaPrivate.getSelectionOptions()'); assert.equal(opts.enabled, true); console.log('options', JSON.stringify({...opts, currencies: opts.currencies.length}));
const visited = await b.open(site); assert.match(await visited('document.cookie'), /kept=1/);
console.log('storage keys', Object.keys(before.storage).length, 'history', before.history.length); await b.close(); server.close(); console.log('ok'); process.exit();
