// Two browsers and one storage. Test data only.
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import test, {after, before} from 'node:test';
import {BUILT_IN, launch, until} from '../cdp.mjs';
import {storage} from './storage.mjs';

const ID = 'chrome-extension://licifohjoibdhepofcjkfeopmfemedmi';
const PASSWORD = 'проверочный пароль 1';
let place, a, b, recovery;

async function computer(name) {
  const browser = await launch(`sync-${name}`);
  const page = await browser.open(`${ID}/options/index.html`);
  await page.eval(`(async () => { for (const [name, file] of Object.entries({s: 'sync/sync.js', t: 'ntp/store.js', x: 'ntp/assets.js', g: 'sync/google.js', p: 'sync/providers.js'})) window[name] = await import('${ID}/' + file); })()`);
  return {name, browser, page, eval: text => page.eval(text), close: () => browser.close()};
}
const join = (self, secret, categories = ['tablo', 'bookmarks', 'passwords']) => self.eval(`s.join({type: 'webdav', url: '${place.origin}/dav/', user: 'я', password: 'app'},
    {...${JSON.stringify(secret)}, categories: ${JSON.stringify(BUILT_IN ? categories : categories.slice(0, 2))}, device: '${self.name}', iterations: 600000})`);
const sync = async (self, options) => { const result = await self.eval(`s.sync(${JSON.stringify(options ?? {})})`); return result.state === 'ok' ? 'ok' : result; };
const urls = self => self.eval(`t.readAll().then(items => t.children(items).map(item => item.url ?? item.custom.name))`);
const bar = self => self.eval(`chrome.bookmarks.getTree().then(([top]) => { const show = node => node.url ? node.title : node.title + '(' + node.children.map(show).join(' ') + ')'; return top.children[0].children.map(show).join(' '); })`);
const barId = `(await chrome.bookmarks.getTree())[0].children[0].id`;

before(async () => { place = await storage(); [a, b] = await Promise.all([computer('a'), computer('b')]); });
after(async () => { await Promise.all([a?.close(), b?.close()]); place?.close(); });

test('the first computer makes the vault, the storage sees nothing of the data', async () => {
  await a.eval(`(async () => {
    const mine = Object.values(await t.readAll()).filter(item => !item.deleted); for (const item of mine) await t.remove(item.id);
    const logo = await x.putAsset(new Blob(['<svg xmlns="http://www.w3.org/2000/svg"/>'], {type: 'image/svg+xml'}));
    await t.add({url: 'https://one.example/', name: 'Secret tile'}); const second = await t.add({url: 'https://two.example/'});
    await t.update(second.id, {custom: {logo}});
    const f = await chrome.bookmarks.create({parentId: ${barId}, title: 'Folder'}); await chrome.bookmarks.create({parentId: f.id, title: 'Page', url: 'https://page.example/'});
  })()`);
  recovery = await join(a, {password: PASSWORD});
  assert.match(recovery, /^[0-9A-Z-]{69}$/);
  assert.equal(await sync(a), 'ok');
  assert.ok(place.files.size >= 4, [...place.files.keys()].join());
  const all = Buffer.concat([...place.files.values()]).toString('latin1');
  for (const word of ['example', 'Secret', 'svg', 'Folder']) assert.ok(!all.includes(word), word);
});
test('a wrong password does not open it, the recovery key does', async () => {
  await assert.rejects(join(b, {password: 'совсем другой пароль'}), /password/);
  await b.eval(`(async () => { for (const item of Object.values(await t.readAll())) if (!item.deleted) await t.remove(item.id); await t.add({url: 'https://two.example/'}); await t.add({url: 'https://three.example/'}); })()`);
  assert.equal(await join(b, {recovery}), undefined);
  assert.equal(await sync(b), 'ok');
  assert.deepEqual(await urls(b), ['https://one.example/', 'https://two.example/', 'https://three.example/']);
  assert.equal(await bar(b), 'Folder(Page)');
  assert.equal(await b.eval(`t.readAll().then(items => x.getAsset(Object.values(items).find(item => item.custom?.logo).custom.logo)).then(blob => blob.type)`), 'image/svg+xml');
  assert.equal(await sync(a), 'ok');
  assert.deepEqual(await urls(a), await urls(b));
});
test('changes go both ways, nothing is written without a change', async () => {
  await a.eval(`(async () => { const items = await t.readAll(); await t.remove(Object.values(items).find(item => item.url === 'https://one.example/').id);
    const [folder] = await chrome.bookmarks.getChildren(${barId}); await chrome.bookmarks.update(folder.id, {title: 'Renamed'}); })()`);
  await b.eval(`(async () => { await chrome.bookmarks.create({parentId: ${barId}, title: 'New', url: 'https://new.example/', index: 0}); })()`);
  for (const self of [a, b, a]) assert.equal(await sync(self), 'ok');
  assert.equal(await bar(a), 'New Renamed(Page)');
  assert.equal(await bar(b), 'New Renamed(Page)');
  assert.deepEqual(await urls(b), ['https://two.example/', 'https://three.example/']);
  for (const self of [b, a, b]) await sync(self);
  place.writes.length = 0;
  for (const self of [a, b, a, b]) assert.equal(await sync(self), 'ok');
  assert.deepEqual(place.writes, []);
});
test('passwords travel sealed and their deletion too', {skip: !BUILT_IN}, async () => {
  const manager = async self => { self.manager ??= await self.browser.open('chrome://password-manager/passwords'); return self.manager; };
  const list = async self => (await manager(self)).eval(`chrome.passwordsPrivate.getSavedPasswordList().then(all => all.map(each => each.affiliatedDomains[0].name + ' ' + each.username).sort())`);
  const add = async (self, site, user, password) => (await manager(self)).eval(`chrome.passwordsPrivate.addPassword({url: 'https://${site}/', username: '${user}', password: '${password}', note: 'n', useAccountStore: false})`);
  await add(a, 'mail.example', 'anna', 'Qwerty-Marker-1'); await add(b, 'bank.example', 'boris', 'Other-Marker-2');
  for (const self of [a, b, a]) assert.equal(await sync(self), 'ok');
  assert.deepEqual(await list(a), ['bank.example boris', 'mail.example anna']);
  assert.deepEqual(await list(b), await list(a));
  // The same login and password on the other side, and not a word in what the extension gets.
  const records = await Promise.all([a, b].map(self => self.eval(`chrome.velaPrivate.exportPasswords()`)));
  assert.deepEqual(records[0].map(each => each.id + each.tag).sort(), records[1].map(each => each.id + each.tag).sort());
  assert.ok(!/Marker|example|anna/.test(JSON.stringify(records)));
  const id = await (await manager(a)).eval(`chrome.passwordsPrivate.getSavedPasswordList().then(all => all.find(each => each.username === 'anna').id)`);
  await a.manager.eval(`chrome.passwordsPrivate.removeCredential(${id}, 'DEVICE')`);
  await until(async () => (await list(a)).length === 1, 'removed here');
  for (const self of [a, b, a]) assert.equal(await sync(self), 'ok');
  assert.deepEqual(await list(b), ['bank.example boris']);
  assert.deepEqual(await list(a), ['bank.example boris']);
});
test('passwords of somebody else are refused', {skip: !BUILT_IN}, async () => {
  await assert.rejects(a.eval(`chrome.velaPrivate.importPasswords([{id: 'AB', sealed: '${Buffer.alloc(60).toString('base64')}'}])`), /cannot be changed/);
  await assert.rejects(a.eval(`chrome.velaPrivate.setPasswordKey('c2hvcnQ=')`), /Not a key/);
});
test('an empty or a wrong storage changes nothing here', async () => {
  const before = [await urls(a), await bar(a)], kept = new Map(place.files);
  place.files.clear();
  assert.equal((await sync(a)).code, 'empty');
  assert.equal(place.files.size, 0);
  for (const [name, bytes] of kept) place.files.set(name, bytes);
  place.down = true; assert.equal((await sync(a)).code, 'server'); place.down = false;
  place.password = 'changed'; assert.equal((await sync(a)).code, 'login'); place.password = 'app';
  assert.deepEqual([await urls(a), await bar(a)], before);
  // Spoiled files hurt nobody, and their owners replace them.
  for (const each of kept.keys()) if (each.endsWith('-bookmarks.bin')) place.files.set(each, Buffer.from('spoiled file'));
  assert.equal((await sync(a)).code, 'damaged');
  assert.equal(await bar(a), before[1]);
  await sync(b);
  assert.equal(await sync(a), 'ok');
  assert.equal(await sync(b), 'ok');
  assert.deepEqual([await urls(b), await bar(b)], before);
});
test('the settings show the state and a category can be switched off', async () => {
  const page = await a.browser.open(`${ID}/sync/settings.html`);
  await until(() => page.eval(`document.getElementById('status').textContent.startsWith('Всё синхронизировано')`), 'state');
  assert.match(await page.eval(`document.getElementById('devices').textContent`), /^b, последние изменения/);
  await page.eval(`document.querySelector('#connected input[value=bookmarks]').click()`);
  await until(() => a.eval(`s.settings().then(now => !now.categories.includes('bookmarks'))`), 'saved');
  if (process.env.SHOT) writeFileSync(`${process.env.SHOT}-sync.png`, Buffer.from((await page.cdp('Page.captureScreenshot')).data, 'base64'));
  await until(async () => (await a.eval('s.status()')).state === 'ok', 'quiet');
  await a.eval('s.leave()');
  assert.equal(await a.eval('s.settings()'), undefined);
  if (BUILT_IN) await assert.rejects(a.eval('chrome.velaPrivate.exportPasswords()'), /No key/);
  await until(() => page.eval(`document.getElementById('setup').hidden === false || location.reload()`), 'setup');
  if (process.env.SHOT) writeFileSync(`${process.env.SHOT}-setup.png`, Buffer.from((await page.cdp('Page.captureScreenshot')).data, 'base64'));
});
test('a folder and Google Drive keep files in the same way', async () => {
  const use = `async storage => { const bytes = Uint8Array.from([1, 2, 3]); await storage.write('one.bin', bytes); const [first] = await storage.list(); await storage.write('one.bin', Uint8Array.from([4, 5, 6, 7])); const [second, ...more] = await storage.list();
    const read = [...await storage.read('one.bin')], none = await storage.read('two.bin'); await storage.remove('one.bin'); return [first.name, first.version !== second.version, more.length, read, none, (await storage.list()).length]; }`;
  const right = ['one.bin', true, 0, [4, 5, 6, 7], null, 0];
  assert.deepEqual(await a.eval(`navigator.storage.getDirectory().then(handle => (${use})(p.connect({type: 'folder', handle})))`), right);
  const service = `{sign: '${place.origin}/sign', token: '${place.origin}/token', api: '${place.origin}'}`;
  assert.deepEqual(await a.eval(`g.signIn({client: {id: 'velum', secret: 'open'}, service: ${service}}).then(settings => (${use})(p.connect(settings)))`), right);
  assert.equal((await a.browser.targets()).filter(({url}) => url.includes('47813')).length, 0);
});
