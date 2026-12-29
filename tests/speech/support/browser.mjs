// Minimal CDP driver for the end-to-end checks of speech, translate and qr.
// Starts its own headless, muted browser on a private profile and only ever
// stops the process it started.
import {spawn} from 'node:child_process';
import {copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import path from 'node:path';

const CHROME = process.env.VELA_BROWSER ?? 'E:\\BrowserSSD\\cft\\chrome-win64\\chrome.exe';
export const EXTENSION = fileURLToPath(new URL('../../../modules/core', import.meta.url)).replace(/\\$/, '');
export const hasBrowser = existsSync(CHROME);
export const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

export async function until(check, what = 'condition', timeout = 15000) {
  const end = Date.now() + timeout;
  let last;
  while (Date.now() < end) {
    try {
      const value = await check();
      if (value) return value;
    } catch (error) {
      last = error;
    }
    await sleep(100);
  }
  throw new Error(`timeout: ${what}${last ? ` (${last.message})` : ''}`);
}

// fs.cpSync crashes Node 24 on Windows when the source path is not ASCII.
function copy(from, to) {
  if (!statSync(from).isDirectory()) return copyFileSync(from, to);
  mkdirSync(to, {recursive: true});
  for (const name of readdirSync(from)) copy(path.join(from, name), path.join(to, name));
}

// The checks run on a copy where modules developed by others are stubbed, so an
// unfinished neighbour cannot stop the extension from loading.
// VELA_FULL=1 loads the repository folder itself.
function stage(dir, extra) {
  if (process.env.VELA_FULL) return EXTENSION;
  const own = ['manifest.json', '_locales', 'background', 'shared', 'speech', 'translate', 'qr', 'images', 'icons'];
  rmSync(dir, {recursive: true, force: true, maxRetries: 5});
  mkdirSync(dir, {recursive: true});
  for (const name of own) copy(path.join(EXTENSION, name), path.join(dir, name));
  const manifest = JSON.parse(readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
  delete manifest.chrome_url_overrides;
  delete manifest.options_ui;
  manifest.content_scripts = manifest.content_scripts?.filter(script =>
    [...script.js ?? [], ...script.css ?? []].every(file => own.includes(file.split('/')[0])));
  if (!manifest.content_scripts?.length) delete manifest.content_scripts;
  writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({...manifest, ...extra}));
  const main = readFileSync(path.join(dir, 'background', 'main.js'), 'utf8');
  for (const [, file] of main.matchAll(/from '\.\.\/([^']+)'/g)) {
    if (own.includes(file.split('/')[0])) continue;
    mkdirSync(path.dirname(path.join(dir, file)), {recursive: true});
    writeFileSync(path.join(dir, file), 'export function init() {}\n');
  }
  return dir;
}

export async function launch({profile, keepProfile = false, args = [], manifest}) {
  const dir = path.join(process.env.VELA_PROFILES ?? 'E:\\BrowserSSD\\profiles', profile);
  if (!keepProfile) rmSync(dir, {recursive: true, force: true, maxRetries: 5});
  rmSync(path.join(dir, 'DevToolsActivePort'), {force: true});
  // Our build has the extension inside; a second copy with the same id would
  // replace it while it starts.
  const builtIn = !manifest && existsSync(path.join(path.dirname(CHROME), 'vela_core'));
  const extension = builtIn ? null : stage(`${dir}-ext`, manifest);
  const child = spawn(CHROME, [
    `--user-data-dir=${dir}`, ...builtIn ? [] : [`--load-extension=${extension}`], '--headless=new',
    '--mute-audio', '--remote-debugging-port=0', '--no-first-run',
    '--no-default-browser-check', '--window-size=1200,900', ...args, 'about:blank',
  ], {stdio: 'ignore'});

  const portFile = path.join(dir, 'DevToolsActivePort');
  const [port, wsPath] = await until(() => {
    const lines = existsSync(portFile) && readFileSync(portFile, 'utf8').split('\n');
    return lines && lines.length > 1 && lines;
  }, 'browser start', 30000);
  const socket = new WebSocket(`ws://127.0.0.1:${port}${wsPath}`);
  await new Promise((resolve, reject) => {
    socket.onopen = resolve;
    socket.onerror = () => reject(new Error('cannot connect to the browser'));
  });

  let nextId = 0;
  const pending = new Map();
  const events = [];
  const logs = [];
  socket.onmessage = ({data}) => {
    const message = JSON.parse(data);
    if (message.id) {
      const {resolve, reject} = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) reject(new Error(message.error.message));
      else resolve(message.result);
      return;
    }
    if (message.method === 'Runtime.exceptionThrown') {
      const d = message.params.exceptionDetails;
      logs.push(`EXC ${d.exception?.description ?? d.text} @${d.url ?? ''}`);
    }
    if (message.method === 'Runtime.consoleAPICalled') {
      logs.push(message.params.args.map(a => a.value ?? a.description).join(' '));
    }
    events.push(message);
  };
  const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    const id = ++nextId;
    pending.set(id, {resolve, reject});
    socket.send(JSON.stringify({id, method, params, sessionId}));
  });

  async function attach(targetId) {
    const {sessionId} = await send('Target.attachToTarget', {targetId, flatten: true});
    const cdp = (method, params) => send(method, params, sessionId);
    await cdp('Runtime.enable');
    const evaluate = async (expression, options = {}) => {
      const source = typeof expression === 'function' ? `(${expression})()` : expression;
      const {result, exceptionDetails} = await cdp('Runtime.evaluate',
          {expression: source, awaitPromise: true, returnByValue: true, userGesture: true, ...options});
      if (exceptionDetails) {
        throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
      }
      return result.value;
    };
    return {targetId, sessionId, cdp, evaluate};
  }
  const targets = async () => (await send('Target.getTargets')).targetInfos;

  async function worker() {
    const target = await until(async () =>
      (await targets()).find(t => t.type === 'service_worker' && t.url.endsWith('/background/main.js')),
    'service worker');
    const session = await attach(target.targetId);
    // Right after the start a worker can exist but not be registered yet ("No SW").
    await until(() => session.evaluate(`globalThis.chrome?.storage ? chrome.storage.local.get('none').then(() => true) : false`).catch(() => false), 'worker APIs');
    return session;
  }

  async function open(url) {
    const {targetId} = await send('Target.createTarget', {url});
    const page = await attach(targetId);
    await page.cdp('Page.enable');
    await until(() => page.evaluate('document.readyState === "complete" && location.href !== "about:blank"'), `load ${url}`);
    page.mouse = (type, x, y, extra = {}) =>
      page.cdp('Input.dispatchMouseEvent', {type, x, y, ...extra});
    page.click = async (x, y) => {
      await page.mouse('mouseMoved', x, y);
      await page.mouse('mousePressed', x, y, {button: 'left', clickCount: 1});
      await page.mouse('mouseReleased', x, y, {button: 'left', clickCount: 1});
    };
    page.screenshot = async () =>
      Buffer.from((await page.cdp('Page.captureScreenshot', {format: 'png'})).data, 'base64');
    // Closed shadow roots are invisible to page script; the DOM domain pierces them.
    page.shadow = async hostSelector => {
      const {root} = await page.cdp('DOM.getDocument', {depth: 0});
      const {nodeId} = await page.cdp('DOM.querySelector', {nodeId: root.nodeId, selector: hostSelector});
      if (!nodeId) return null;
      const {node} = await page.cdp('DOM.describeNode', {nodeId, depth: 1, pierce: true});
      if (!node.shadowRoots?.length) return null;
      const {object} = await page.cdp('DOM.resolveNode', {backendNodeId: node.shadowRoots[0].backendNodeId});
      return async (fn, ...args) => {
        const {result, exceptionDetails} = await page.cdp('Runtime.callFunctionOn', {
          objectId: object.objectId, functionDeclaration: `function(...a){return (${fn})(this,...a)}`,
          arguments: args.map(value => ({value})), returnByValue: true, awaitPromise: true, userGesture: true});
        if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
        return result.value;
      };
    };
    return page;
  }

  async function close() {
    const exited = new Promise(resolve => child.once('exit', resolve));
    await Promise.race([send('Browser.close').catch(() => {}), sleep(3000)]);
    await Promise.race([exited, sleep(5000)]);
    if (child.exitCode === null) child.kill();
    socket.close();
    await sleep(300);
    // Helper processes let go of their files a moment after the browser exits.
    for (let attempt = 0; !keepProfile && attempt < 30; attempt++) {
      try {
        rmSync(dir, {recursive: true, force: true});
        rmSync(`${dir}-ext`, {recursive: true, force: true});
        break;
      } catch {
        await sleep(500);
      }
    }
  }
  return {pid: child.pid, port, send, targets, attach, worker, open, close, events, logs};
}
