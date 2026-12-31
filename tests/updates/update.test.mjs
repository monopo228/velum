// An update from beginning to end against a local server. The installer is a
// small program that notes that it was started. Needs the dev build: the one
// for people does not let the address and the key be changed.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash, generateKeyPairSync} from 'node:crypto';
import {createServer} from 'node:http';
import {existsSync, mkdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import test, {after, before} from 'node:test';
import {launch, until} from '../cdp.mjs';
import {publicOf, signature} from '../../tools/update_keys.mjs';

const TMP = 'E:/BrowserSSD/tmp/update-test', MARK = `${TMP}/started.txt`;
const page = name => `chrome-extension://licifohjoibdhepofcjkfeopmfemedmi/${name}`;
const pair = () => generateKeyPairSync('ed25519').privateKey.export({format: 'pem', type: 'pkcs8'});
const [key, stranger] = [pair(), pair()];
let server, origin, browser, view, about, answer, files = {}, asked = [];

function program(name, exit) {
  const source = `${TMP}/${name}.cs`;
  writeFileSync(source, `static class P { static int Main(string[] a) { System.IO.File.WriteAllText(@"${MARK}", string.Join(" ", a)); return ${exit}; } }`);
  execFileSync(`${process.env.SYSTEMROOT}/Microsoft.NET/Framework64/v4.0.30319/csc.exe`, ['/nologo', '/target:winexe', `/out:${TMP}/${name}.exe`, source].map(each => each.replace(/(?<=.)\//g, '\\')));
  return readFileSync(`${TMP}/${name}.exe`);
}
function release(fields = {}, by = key, file = files['/good.exe']) {
  const manifest = JSON.stringify({format: 1, version: '9.9.9', build: '999.0.0.100', url: `${origin}/good.exe`, size: file.length,
    sha256: createHash('sha256').update(file).digest('hex'), notes: 'Что нового', ...fields});
  return JSON.stringify({manifest, signature: signature(manifest, by)});
}
const state = () => view.eval('chrome.velaPrivate.getUpdateState()');
// What chrome://settings/help says: it shows the same updates.
const FIND = `(() => { const find = root => { for (const e of root.querySelectorAll('*')) { if (e.localName === 'settings-about-page') return e; const x = e.shadowRoot && find(e.shadowRoot); if (x) return x; } }; return find(document)?.shadowRoot; })()`;
const words = () => about.eval(`${FIND}?.querySelector('.cr-padded-text')?.innerText.trim()`);
const button = id => about.eval(`Boolean(${FIND}.querySelector('#${id}')?.checkVisibility())`);
const press = id => about.eval(`${FIND}.querySelector('#${id}').click()`);
async function check(text) {
  answer = text; asked = [];
  rmSync(MARK, {force: true});
  await view.eval('chrome.velaPrivate.checkForUpdate()');
  return until(async () => { const now = await state(); return !['checking', 'downloading', 'installing'].includes(now.stage) && now; }, 'end of the check');
}

before(async () => {
  rmSync(TMP, {recursive: true, force: true});
  mkdirSync(TMP, {recursive: true});
  files = {'/good.exe': program('good', 0), '/bad.exe': program('bad', 5)};
  server = createServer(({url}, response) => {
    asked.push(url);
    const body = url === '/velum.json' ? answer : files[url];
    response.writeHead(body ? 200 : 404).end(body);
  }).listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  origin = `http://127.0.0.1:${server.address().port}`;
  browser = await launch('updates', {args: [`--velum-update-feed=${origin}/velum.json`, `--velum-update-key=${publicOf(key)}`]});
  view = await browser.open(page('hints/index.html'));
  await until(async () => (await state()).installable, 'ready');
  answer = release({build: '1.0.0.0'});
  about = await browser.open('chrome://settings/help');
  await until(async () => (await words())?.includes('Velum обновлен') || (await state()).stage === 'idle' && asked.length, 'the first check');
});
after(async () => { await browser?.close(); server?.close(); });

test('a release of a stranger is not even downloaded', async () => {
  for (const text of [release({}, stranger), release().replace('9.9.9', '9.9.8'), '{}', 'nonsense']) {
    const {stage, reason} = await check(text);
    assert.deepEqual([stage, reason, asked], ['failed', 'signature', ['/velum.json']]);
  }
});
test('a package at another address is refused although it is signed', async () => {
  assert.equal((await check(release({url: 'http://localhost:1/good.exe'}))).reason, 'signature');
});
test('an older version and the same one are not installed', async () => {
  const {chromium} = await state();
  for (const build of ['1.0.0.0', chromium]) {
    assert.equal((await check(release({build}))).stage, 'idle');
    assert.deepEqual(asked, ['/velum.json']);
  }
});
test('a damaged package is not started', async () => {
  const {stage, reason} = await check(release({sha256: '0'.repeat(64)}));
  assert.deepEqual([stage, reason, existsSync(MARK)], ['failed', 'damaged', false]);
  assert.equal((await check(release({size: files['/good.exe'].length - 1}))).stage, 'failed');
  assert.ok(!existsSync(MARK));
});
test('an installer that fails is told to the user', async () => {
  const {stage, reason} = await check(release({url: `${origin}/bad.exe`}, key, files['/bad.exe']));
  assert.deepEqual([stage, reason, existsSync(MARK)], ['failed', 'install', true]);
  await until(async () => (await words()).includes('не установилось'), 'words');
});
test('the button of the page looks for a release', async () => {
  answer = release({build: '1.0.0.0'}); asked = [];
  assert.ok(await button('checkForUpdate'));
  await press('checkForUpdate');
  await until(async () => asked.length && (await state()).stage === 'idle', 'the check');
  assert.deepEqual(asked, ['/velum.json']);
});
test('automatic updates can be switched off', async () => {
  await about.eval(`${FIND}.querySelector('[pref-key="vela.updates.automatic"]').click()`);
  await until(async () => (await state()).automatic === false, 'saved');
});
test('a good release is installed and asks for a restart', async () => {
  const {stage, newVersion, notes} = await check(release());
  assert.deepEqual([stage, newVersion, notes], ['ready', '9.9.9', 'Что нового']);
  assert.equal(readFileSync(MARK, 'utf8'), '--do-not-launch-chrome');
  await until(async () => await button('relaunch') && !await button('checkForUpdate'), 'button');
  assert.ok(!existsSync('E:/BrowserSSD/profiles/test-updates/profile/Velum Update'));
  if (process.env.SHOT) writeFileSync(`${process.env.SHOT}-updates.png`, Buffer.from((await about.cdp('Page.captureScreenshot')).data, 'base64'));
});
test('a busy computer does not turn an update into a link', async () => {
  // Tasks of the lowest priority never run here, as when something else takes all of the processor.
  const busy = await launch('updates-busy', {args: ['--disable-best-effort-tasks', `--velum-update-feed=${origin}/velum.json`, `--velum-update-key=${publicOf(key)}`]});
  try {
    const own = await busy.open(page('hints/index.html')), now = () => own.eval('chrome.velaPrivate.getUpdateState()');
    answer = release(); rmSync(MARK, {force: true});
    await own.eval('chrome.velaPrivate.checkForUpdate()');
    await until(async () => (await now()).stage === 'ready', 'installed', 8000).catch(async () => assert.deepEqual(await now(), 'ready'));
  } finally { await busy.close(); }
});
test('sites are told the version of Chromium, not ours', async () => {
  const [full, own] = await view.eval(`Promise.all([navigator.userAgentData.getHighEntropyValues(['uaFullVersion']).then(v => v.uaFullVersion), chrome.velaPrivate.getUpdateState().then(s => s.chromium)])`);
  assert.equal(full, own.replace(/\d+$/, part => Math.floor(part / 100)));
});
