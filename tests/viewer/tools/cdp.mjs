// Minimal CDP driver for Chrome for Testing: launches a private headless
// browser with the extension loaded and exposes flat sessions.
import {spawn} from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

export const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
export const samples = path.join(repo, 'tests/viewer/samples');
const CHROME = process.env.VELA_TEST_CHROME ?? 'E:/BrowserSSD/cft/chrome-win64/chrome.exe';
const PROFILES = process.env.VELA_TEST_PROFILES ?? 'E:/BrowserSSD/profiles';
export const sleep = ms => new Promise(r => setTimeout(r, ms));

// Copy of the extension whose manifest lets web navigations reach the viewer.
// cpSync crashes Node 24 on Windows when the path has Cyrillic letters; cp does not.
async function withViewerAccess(name) {
  const target = path.join(PROFILES, `${name}-ext`), file = path.join(target, 'manifest.json');
  fs.rmSync(target, {recursive: true, force: true});
  await fs.promises.cp(path.join(repo, 'modules/core'), target, {recursive: true});
  const m = JSON.parse(fs.readFileSync(file, 'utf8'));
  m.web_accessible_resources = [...(m.web_accessible_resources ?? []), {resources: ['viewer/index.html'], matches: ['<all_urls>']}];
  fs.writeFileSync(file, JSON.stringify(m));
  return target;
}

export async function launch({name = 'viewer', extension, war = false} = {}) {
  const profile = path.join(PROFILES, name);
  fs.rmSync(profile, {recursive: true, force: true, maxRetries: 10, retryDelay: 100});
  fs.mkdirSync(profile, {recursive: true});
  extension ??= war ? await withViewerAccess(name) : path.join(repo, 'modules/core');
  const args = ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
    '--no-first-run', '--no-default-browser-check', '--disable-background-networking',
    '--disable-component-update', '--window-size=1200,900', '--disk-cache-size=20000000',
    `--load-extension=${extension}`, 'about:blank'];
  const child = spawn(CHROME, args, {stdio: 'ignore'});
  process.once('exit', () => child.exitCode === null && child.kill());
  const portFile = path.join(profile, 'DevToolsActivePort');
  for (let i = 0; !fs.existsSync(portFile) || !fs.readFileSync(portFile, 'utf8').includes('\n'); i++) {
    if (i > 200 || child.exitCode !== null) throw new Error('browser did not start');
    await sleep(100);
  }
  const [port, wsPath] = fs.readFileSync(portFile, 'utf8').split('\n');
  const ws = new WebSocket(`ws://127.0.0.1:${port}${wsPath}`);
  await new Promise((ok, bad) => { ws.onopen = ok; ws.onerror = bad; });
  let id = 0;
  const pending = new Map(), listeners = new Set();
  ws.onmessage = ({data}) => {
    const m = JSON.parse(data);
    if (m.id) {
      const p = pending.get(m.id); pending.delete(m.id);
      m.error ? p.bad(new Error(`${p.method}: ${m.error.message}`)) : p.ok(m.result);
    } else for (const l of listeners) l(m);
  };
  const send = (method, params = {}, sessionId) => new Promise((ok, bad) => {
    pending.set(++id, {ok, bad, method});
    ws.send(JSON.stringify({id, method, params, sessionId}));
  });
  const session = async targetId => {
    const {sessionId} = await send('Target.attachToTarget', {targetId, flatten: true});
    const s = {
      targetId, errors: [],
      send: (m, p) => send(m, p, sessionId),
      async eval(expression) {
        const r = await s.send('Runtime.evaluate',
            {expression, awaitPromise: true, returnByValue: true, userGesture: true});
        if (r.exceptionDetails) {
          throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
        }
        return r.result.value;
      },
      async wait(expression, timeout = 20000) {
        const end = Date.now() + timeout;
        for (;;) {
          const v = await s.eval(expression).catch(() => null);
          if (v) return v;
          if (Date.now() > end) throw new Error(`timeout: ${expression}`);
          await sleep(100);
        }
      },
      async shot(file) {
        const {data} = await s.send('Page.captureScreenshot', {format: 'png'});
        fs.mkdirSync(path.dirname(file), {recursive: true});
        fs.writeFileSync(file, Buffer.from(data, 'base64'));
      },
      close: () => send('Target.closeTarget', {targetId}),
    };
    listeners.add(m => {
      if (m.sessionId !== sessionId) return;
      if (m.method === 'Runtime.exceptionThrown') {
        const d = m.params.exceptionDetails;
        s.errors.push(d.exception?.description ?? d.text);
      }
      if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') s.errors.push(m.params.entry.text);
    });
    await Promise.all([s.send('Runtime.enable'), s.send('Page.enable').catch(() => {}), s.send('Log.enable')]);
    return s;
  };
  const targets = async () => (await send('Target.getTargets')).targetInfos;
  const open = async url => session((await send('Target.createTarget', {url})).targetId);
  let extensionId;
  for (let i = 0; i < 100 && !extensionId; i++) {
    const t = (await targets()).find(t => t.type === 'service_worker' && t.url.endsWith('background/main.js'));
    extensionId = t && new URL(t.url).host;
    if (!t) await sleep(100);
  }
  return {
    child, send, targets, session, open, extensionId, profile,
    viewer: `chrome-extension://${extensionId}/viewer/index.html`,
    async worker() {
      return session((await targets()).find(t => t.type === 'service_worker' && t.url.endsWith('background/main.js')).targetId);
    },
    async close() {
      const gone = new Promise(r => child.once('exit', r));
      await send('Browser.close').catch(() => {});
      await Promise.race([gone, sleep(5000)]);
      if (child.exitCode === null) child.kill();
    },
  };
}

const TYPES = {
  pdf: 'application/pdf', doc: 'application/msword', rtf: 'application/rtf', csv: 'text/csv',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  xls: 'application/vnd.ms-excel', ppt: 'application/vnd.ms-powerpoint',
  odt: 'application/vnd.oasis.opendocument.text', ods: 'application/vnd.oasis.opendocument.spreadsheet',
  odp: 'application/vnd.oasis.opendocument.presentation',
  txt: 'text/plain', md: 'text/markdown', png: 'image/png',
};

// Serves samples. ?attachment, ?cookie, ?octet and POST exercise the interception rules.
export async function serve(extra = {}) {
  const hits = [];
  const server = http.createServer((q, r) => {
    const u = new URL(q.url, 'http://x'), name = decodeURIComponent(u.pathname.slice(1));
    hits.push(`${q.method} ${u.pathname}${u.search}`);
    if (extra[name]) return extra[name](q, r);
    if (u.searchParams.has('cookie') && !/sid=1/.test(q.headers.cookie ?? '')) { r.writeHead(403); return r.end('no cookie'); }
    const file = path.join(samples, path.basename(name));
    if (!fs.existsSync(file)) { r.writeHead(404); return r.end('not found'); }
    const ext = path.extname(name).slice(1);
    const h = {'content-type': u.searchParams.has('octet') ? 'application/octet-stream' : TYPES[ext]};
    if (u.searchParams.has('attachment')) h['content-disposition'] = `attachment; filename="${name}"`;
    r.writeHead(200, h);
    fs.createReadStream(file).pipe(r);
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  return {url: `http://127.0.0.1:${server.address().port}/`, hits, close: () => server.close()};
}
