// menu_memory.mjs <menus>: memory/handles of the browser (VELA_BROWSER) while the context menu opens many times.
import {spawn, spawnSync} from 'node:child_process'; import readline from 'node:readline'; import {fileURLToPath} from 'node:url';
const {launch, sleep} = await import('../cdp.mjs');
const b = await launch('leak2', {headed: true, args: ['--lang=ru', '--window-size=900,900', '--window-position=40,20']});
const p = await b.open('data:text/html,<meta charset=utf-8><p id=a>$100<p id=b>5 ft 11 in<p id=c>44.8125, 20.4612<p id=d>+381 11 3026100');
const mem = () => spawnSync('powershell', ['-NoProfile', '-Command', `$p=Get-Process -Id ${b.pid}; [math]::Round($p.PrivateMemorySize64/1MB); $p.HandleCount`], {encoding: 'utf8'}).stdout.trim().split(/\s+/).join('/');
let closed = 0; const poll = spawn('py', ['-3.14', '-I', fileURLToPath(new URL('close_menus.py', import.meta.url)), String(b.pid)]); let ready; const r = new Promise(ok => ready = ok);
readline.createInterface({input: poll.stdout}).on('line', l => l === 'closed' ? closed++ : ready()); await r;
const spots = await p.eval(`[...'abcd'].map(i => { const r = document.getElementById(i).getBoundingClientRect(); return [r.x + 15, r.y + 8]; })`);
const total = +process.argv[2], out = [`0:${mem()}`]; let missed = 0;
for (let n = 1; n <= total; n++) { const k = n % 4, was = closed; await p.eval(`getSelection().selectAllChildren(document.getElementById('${'abcd'[k]}'))`);
  for (const type of ['mousePressed', 'mouseReleased']) p.cdp('Input.dispatchMouseEvent', {type, button: 'right', clickCount: 1, x: spots[k][0], y: spots[k][1]}).catch(() => {});
  const t = Date.now(); while (closed === was && Date.now() - t < 1500) await sleep(4); if (closed === was) missed++;
  if (n % (total / 6) === 0) out.push(`${n}:${mem()}`); }
await sleep(3000); out.push(`rest:${mem()}`); console.log(out.join('  '), 'missed', missed); poll.kill(); await b.close(); process.exit();
