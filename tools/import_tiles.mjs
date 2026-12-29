// Second half of import_yandex.py: adds yandex-tiles.json to the start page.
//   node tools/import_tiles.mjs <profile dir> [chrome.exe]
import {spawn} from 'node:child_process';
import {existsSync, readFileSync, rmSync} from 'node:fs';
const [profile, exe = 'E:/BrowserSSD/src/out/dev/chrome.exe'] = process.argv.slice(2);
const list = `${profile}/yandex-tiles.json`, port = `${profile}/DevToolsActivePort`;
const urls = JSON.parse(readFileSync(list, 'utf8'));
const sleep = ms => new Promise(r => setTimeout(r, ms));
rmSync(port, {force: true});
const child = spawn(exe, [`--user-data-dir=${profile}`, '--headless=new', '--remote-debugging-port=0', '--no-first-run',
  'chrome-extension://licifohjoibdhepofcjkfeopmfemedmi/ntp/index.html'], {stdio: 'ignore'});
const exited = new Promise(r => child.once('exit', r));
for (let i = 0; i < 200 && !(existsSync(port) && readFileSync(port, 'utf8').includes('\n')); i++) await sleep(100);
const base = `http://127.0.0.1:${readFileSync(port, 'utf8').split('\n')[0]}`;
let page;
for (let i = 0; i < 100 && !page; i++, await sleep(100)) {
  page = (await (await fetch(`${base}/json/list`)).json()).find(t => t.url.endsWith('/ntp/index.html'));
}
const connect = async url => { const ws = new WebSocket(url); await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; }); return ws; };
const ws = await connect(page.webSocketDebuggerUrl);
const run = expression => new Promise((ok, no) => {
  ws.onmessage = ({data}) => { const m = JSON.parse(data); if (m.id === 1) m.result?.exceptionDetails ? no(new Error(JSON.stringify(m.result.exceptionDetails))) : ok(m.result.result.value); };
  ws.send(JSON.stringify({id: 1, method: 'Runtime.evaluate', params: {expression, awaitPromise: true, returnByValue: true}}));
});
try {
  console.log('плиток добавлено:', await run(`(async () => {
    const store = await import(chrome.runtime.getURL('ntp/store.js'));
    const host = url => new URL(url).hostname.replace(/^www\\./, '') + new URL(url).pathname;
    const have = new Set(Object.values(await store.readAll()).filter(i => i.url && !i.deleted).map(i => host(i.url)));
    let added = 0;
    for (const url of ${JSON.stringify(urls)}) {
      if (have.has(host(url))) continue;
      have.add(host(url)); await store.add({url}); added++;
    }
    return added;
  })()`));
  await sleep(25000);  // Time to load logos and colours.
  console.log('с оформлением:', await run(`import(chrome.runtime.getURL('ntp/store.js')).then(s => s.readAll()).then(a => Object.values(a).filter(i => i.auto).length)`));
  rmSync(list);
} finally {
  const {webSocketDebuggerUrl} = await (await fetch(`${base}/json/version`)).json();
  (await connect(webSocketDebuggerUrl)).send('{"id":1,"method":"Browser.close"}');
  await Promise.race([exited, sleep(8000).then(() => child.kill())]);
}
process.exitCode = 0;
