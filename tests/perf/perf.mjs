// perf.mjs <A exe> <B exe>: start, memory and the time of opening the context menu, alternately
import {spawn, spawnSync} from 'node:child_process'; import {existsSync, readFileSync, rmSync} from 'node:fs'; import readline from 'node:readline'; import {fileURLToPath} from 'node:url';
const sleep = ms => new Promise(r => setTimeout(r, ms)), median = a => a.toSorted((x, y) => x - y)[a.length >> 1];
const REPO = fileURLToPath(new URL('../..', import.meta.url)).replaceAll('\\', '/').replace(/\/$/, ''), all = {}, rounds = +(process.env.ROUNDS ?? 4);
async function once(name, exe, keep) {
  const base = `E:/BrowserSSD/profiles/test-perf-${name}`; if (!keep) rmSync(base, {recursive: true, force: true}); else rmSync(base + '/DevToolsActivePort', {force: true});
  const start = performance.now();
  const child = spawn(exe, [`--user-data-dir=${base}`, '--remote-debugging-port=0', '--no-first-run', '--lang=ru', '--window-size=900,900', '--window-position=40,20', '--velum-import-root=E:\\BrowserSSD\\profiles\\test-none',
    'data:text/html,<meta charset=utf-8><title>x</title><p id=a>5 ft 11 in<p id=b>an ordinary sentence'], {stdio: 'ignore'});
  while (!existsSync(base + '/DevToolsActivePort') || !readFileSync(base + '/DevToolsActivePort', 'utf8').includes('\n')) await sleep(3);
  const port = readFileSync(base + '/DevToolsActivePort', 'utf8').split('\n')[0]; let t;
  while (!(t = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(t => t.type === 'page' && t.title === 'x'))) await sleep(3);
  const ready = performance.now() - start; let id = 0; const wait = new Map();
  const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r); ws.onmessage = e => { const m = JSON.parse(e.data); wait.get(m.id)?.(m); };
  const send = (method, params = {}) => new Promise(r => { wait.set(++id, r); ws.send(JSON.stringify({id, method, params})); });
  const add = (key, value) => ((all[name] ??= {})[key] ??= []).push(value);
  if (keep) {
    add('start', ready); await sleep(6000);
    const out = spawnSync('powershell', ['-NoProfile', '-Command', `$ids=@(${child.pid})+(Get-CimInstance Win32_Process -Filter "ParentProcessId=${child.pid}").ProcessId; $p=Get-Process -Id $ids; ($p|measure PrivateMemorySize64 -Sum).Sum/1MB; (Get-Process -Id ${child.pid}).PrivateMemorySize64/1MB; ($p|measure CPU -Sum).Sum; $p.Count`], {encoding: 'utf8'}).stdout.replaceAll(',', '.').trim().split(/\s+/).map(Number);
    add('memoryAll', out[0]); add('memoryBrowser', out[1]); add('cpuSeconds', out[2]); add('processes', out[3]);
    const poll = spawn('py', ['-3.14', '-I', `${REPO}/tests/perf/popup.py`, String(child.pid)]), lines = []; readline.createInterface({input: poll.stdout}).on('line', l => lines.push(l)); while (!lines.length) await sleep(10);
    const main = spawnSync('py', ['-3.14', '-I', '-X', 'utf8', `${REPO}/tests/native/ui.py`, String(child.pid), 'list'], {encoding: 'utf8'}).stdout.match(/\((\d+), 'Chrome_WidgetWin_1', '[^']/)[1];
    for (let i = 0; i < 6; i++) for (const what of ['a', 'b']) {
      const r = (await send('Runtime.evaluate', {returnByValue: true, expression: `(() => { getSelection().selectAllChildren(${what}); const r = ${what}.getBoundingClientRect(); return [r.x + 15, r.y + 8]; })()`})).result.result.value;
      await sleep(150); const n = lines.length, at = Date.now();
      for (const type of ['mousePressed', 'mouseReleased']) send('Input.dispatchMouseEvent', {type, button: 'right', clickCount: 1, x: r[0], y: r[1]});
      for (let k = 0; k < 300 && lines.length === n; k++) await sleep(5);
      if (lines.length > n) add(i === 0 && what === 'a' ? 'firstMenu' : what === 'a' ? 'menuUnit' : 'menuText', lines[n] - at);
      spawnSync('py', ['-3.14', '-I', '-X', 'utf8', `${REPO}/tests/native/ui.py`, String(child.pid), 'key', main, '0x1B']); await sleep(150);
    }
    poll.kill();
  } else await sleep(3000);
  const exit = new Promise(r => child.once('exit', r)); const v = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json(); const bw = new WebSocket(v.webSocketDebuggerUrl); await new Promise(r => bw.onopen = r); bw.send('{"id":1,"method":"Browser.close"}'); await Promise.race([exit, sleep(5000).then(() => child.kill())]); await sleep(400);
}
const [a, b] = process.argv.slice(2); await once('old', a); await once('new', b);
for (let i = 0; i < rounds; i++) for (const [n, e] of i % 2 ? [['new', b], ['old', a]] : [['old', a], ['new', b]]) await once(n, e, true);
for (const n of ['old', 'new']) console.log(n, Object.fromEntries(Object.entries(all[n]).map(([k, v]) => [k, `${median(v).toFixed(1)} (${Math.min(...v).toFixed(0)}-${Math.max(...v).toFixed(0)}, n=${v.length})`])));
process.exit();
