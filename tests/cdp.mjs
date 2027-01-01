// Minimal Chrome DevTools Protocol client and browser launcher for tests.
import {spawn} from 'node:child_process';
import {copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

export const REPO = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
export const BROWSER = process.env.VELA_BROWSER ?? 'E:/BrowserSSD/cft/chrome-win64/chrome.exe';
// Our own build has the extension inside (run `build.py stage` after editing modules/core).
export const BUILT_IN = existsSync(path.join(path.dirname(BROWSER), 'vela_core'));
export const sleep = ms => new Promise(r => setTimeout(r, ms));

export async function until(check, what, timeout = 10000) {
  const end = Date.now() + timeout;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() > end) throw new Error(`timed out: ${what}`);
    await sleep(50);
  }
}

// Not fs.cpSync: Node 24 crashes without a message on non-ASCII Windows paths.
function copyTree(from, to) {
  mkdirSync(to, {recursive: true});
  for (const entry of readdirSync(from, {withFileTypes: true})) {
    const [a, b] = [path.join(from, entry.name), path.join(to, entry.name)];
    entry.isDirectory() ? copyTree(a, b) : copyFileSync(a, b);
  }
}

export async function launch(name, {extension = true, args = [], prefs, localState, headed = false, keep = false} = {}) {
  const base = `E:/BrowserSSD/profiles/test-${name}`;
  // `keep` goes on with the profile of the last launch of the same name.
  rmSync(keep ? `${base}/profile/DevToolsActivePort` : base, {recursive: true, force: true});
  mkdirSync(`${base}/profile/Default`, {recursive: true});
  if (localState) writeFileSync(`${base}/profile/Local State`, JSON.stringify(localState));
  if (prefs) writeFileSync(`${base}/profile/Default/Preferences`, JSON.stringify(prefs));
  const flags = [`--user-data-dir=${base}/profile`, '--remote-debugging-port=0',
    ...(headed ? [] : ['--headless=new']), '--no-first-run', '--mute-audio', '--window-size=1280,900',
    // A page behind another window is hidden for the browser, and no menu opens there.
    '--disable-features=DisableLoadExtensionCommandLineSwitch,CalculateNativeWinOcclusion',
    // Not the browsers of this computer; a test may give another folder.
    ...(args.some(each => each.startsWith('--velum-import-root')) ? [] : ['--velum-import-root=E:\\BrowserSSD\\profiles\\test-none']), ...args];
  if (extension && !BUILT_IN) {
    copyTree(path.join(REPO, 'modules/core'), `${base}/ext`);
    flags.push(`--load-extension=${base}/ext`);
  }
  const child = spawn(BROWSER, [...flags, 'about:blank'], {stdio: 'ignore'});
  const portFile = `${base}/profile/DevToolsActivePort`;
  await until(() => existsSync(portFile) && readFileSync(portFile, 'utf8').includes('\n'),
      'browser start', 20000);
  const [port, wsPath] = readFileSync(portFile, 'utf8').split('\n');
  const ws = new WebSocket(`ws://127.0.0.1:${port}${wsPath.trim()}`);
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
  let id = 0;
  const waiting = new Map(), listeners = [];
  ws.onmessage = ({data}) => {
    const m = JSON.parse(data);
    if (m.id) {
      const {ok, no} = waiting.get(m.id) ?? {};
      if (!ok) return;  // Later than its time was up.
      waiting.delete(m.id);
      m.error ? no(new Error(m.error.message)) : ok(m.result);
    } else {
      listeners.forEach(f => f(m));
    }
  };
  const send = (method, params = {}, sessionId) => new Promise((ok, no) => {
    // A reply can be lost for good when a page moves to another process.
    const call = ++id;
    const timer = setTimeout(() => {
      if (waiting.delete(call)) no(new Error(`no reply: ${method}`));
    }, 5000);
    waiting.set(call, {ok: v => { clearTimeout(timer); ok(v); },
                       no: e => { clearTimeout(timer); no(e); }});
    ws.send(JSON.stringify({id: call, method, params, sessionId}));
  });
  // A tab asked for before the first window is ready gets a window of its own.
  await until(async () => {
    const first = (await send('Target.getTargets')).targetInfos.find(each => each.type === 'page');
    return first && send('Browser.getWindowForTarget', {targetId: first.targetId}).then(() => true, () => false);
  }, 'first window');
  async function attach(targetId) {
    const {sessionId} = await send('Target.attachToTarget', {targetId, flatten: true});
    const cdp = (method, params) => send(method, params, sessionId);
    return {
      targetId, cdp,
      async eval(expression, extra = {}) {
        const r = await cdp('Runtime.evaluate',
            {expression, awaitPromise: true, returnByValue: true, userGesture: true, ...extra});
        if (r.exceptionDetails) {
          throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
        }
        return r.result.value;
      },
    };
  }
  return {
    send, attach, pid: child.pid, on: f => listeners.push(f),
    targets: async () => (await send('Target.getTargets')).targetInfos,
    async open(url) {
      const {targetId} = await send('Target.createTarget', {url: 'about:blank'});
      const page = await attach(targetId);
      if (url !== 'about:blank') await page.cdp('Page.navigate', {url});
      await until(() => page.eval(
          `document.readyState === "complete" && (location.href !== "about:blank" || ${url === 'about:blank'})`).catch(() => false), url);
      return page;
    },
    async close() {
      if (child.exitCode !== null || child.signalCode) return;  // A second call would wait for an answer from no one.
      const exited = new Promise(r => child.once('exit', r));
      await send('Browser.close').catch(() => {});
      await Promise.race([exited, sleep(4000).then(() => child.kill())]);
    },
  };
}
