// Merging, bookmarks and encryption without a browser.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as bookmarks from '../../modules/core/sync/bookmarks.js';
import * as vaults from '../../modules/core/sync/crypto.js';
import * as engine from '../../modules/core/sync/engine.js';
import * as tablo from '../../modules/core/sync/tablo.js';

const tagOf = value => JSON.stringify(value);
// A device with things {[id]: value} and an honest implementation of a run.
const device = (name, local = {}) => ({name, local, state: {records: {}, seen: {}}});
function run(self, others, now, options = {}) {
  const all = others.reduce((records, other) => engine.mergeRecords(records, other.state.records), self.state.records);
  let state = engine.noteLocal({records: all, seen: self.state.seen}, self.local, {tagOf, device: self.name, now, ...options});
  const changes = engine.wanted(state.records, self.local, tagOf);
  for (const [id, value] of Object.entries(changes)) {
    if (options.refuse === id) continue;
    if (value === null) delete self.local[id]; else self.local[id] = value;
  }
  self.state = engine.noteApplied(state, changes, self.local, tagOf);
}

test('two devices end with the same', () => {
  const a = device('a', {x: 1, y: 2}), b = device('b', {z: 3});
  run(a, [b], 100); run(b, [a], 200); run(a, [b], 300);
  assert.deepEqual(a.local, {x: 1, y: 2, z: 3});
  assert.deepEqual(b.local, a.local);
  delete a.local.x; a.local.y = 20; b.local.w = 4;
  run(a, [b], 400); run(b, [a], 500); run(a, [b], 600);
  assert.deepEqual(a.local, {y: 20, z: 3, w: 4});
  assert.deepEqual(b.local, a.local);
});
test('a computer with a slow clock is heard as well', () => {
  const a = device('a', {x: 1}), b = device('b');
  run(a, [b], 10_000); run(b, [a], 5);
  b.local.x = 2;
  run(b, [a], 6); run(a, [b], 10_001);
  assert.equal(a.local.x, 2);
});
test('what could not be stored here is not deleted elsewhere', () => {
  const a = device('a', {x: 1, y: 2}), b = device('b');
  run(a, [b], 100);
  for (let time = 200; time < 210; time++) run(b, [a], time, {refuse: 'x'});
  run(a, [b], 300);
  assert.deepEqual(a.local, {x: 1, y: 2});
  assert.deepEqual(b.local, {y: 2});
});
test('at the first meeting the newer value wins, not the newcomer', () => {
  const a = device('a', {x: 'new', y: 'old'}), b = device('b', {x: 'old', y: 'new'});
  const timeOf = value => value === 'new' ? 90 : 10;
  run(a, [], 100, {timeOf});
  a.state.records.x.t = 90; a.state.records.y.t = 10;
  run(b, [a], 200, {timeOf}); run(a, [b], 300, {timeOf});
  assert.deepEqual(a.local, {x: 'new', y: 'new'});
  assert.deepEqual(b.local, a.local);
});
test('losing nearly everything is not taken for deleting', () => {
  const a = device('a', Object.fromEntries(Array.from({length: 50}, (_, i) => [`i${i}`, i])));
  run(a, [], 100);
  a.local = {i1: 1};
  assert.throws(() => run(a, [], 200), {code: 'mass-delete', count: 49});
  assert.equal(Object.values(a.state.records).filter(record => 'v' in record).length, 50);
  run(a, [], 300, {allowMassDelete: true});
  assert.equal(Object.values(a.state.records).filter(record => 'v' in record).length, 1);
});
test('any order of meetings gives the same, chosen at random', () => {
  let seed = 7;
  const random = n => (seed = seed * 1103515245 + 12345 & 0x7fffffff) % n;
  for (let round = 0; round < 200; round++) {
    const all = ['a', 'b', 'c'].map(name => device(name));
    let time = 1000;
    for (let step = 0; step < 30; step++) {
      const self = all[random(3)];
      const id = `k${random(5)}`;
      if (random(3)) self.local[id] = random(100); else delete self.local[id];
      if (random(2)) run(self, all.filter(other => other !== self && random(2)), time += random(50) - 10);
    }
    for (let i = 0; i < 3; i++) for (const self of all) run(self, all.filter(other => other !== self), time += 100);
    assert.deepEqual(all[1].local, all[0].local);
    assert.deepEqual(all[2].local, all[0].local);
  }
});

// ---------- bookmarks ----------

/** chrome.bookmarks in short, with its habit of counting the moved one. */
function fakeBookmarks(prefix) {
  let next = 1;
  const nodes = new Map();
  const add = (parentId, fields) => { const node = {id: `${prefix}${next++}`, parentId, ...fields}; if (!node.url) node.children = []; nodes.set(node.id, node); return node; };
  const top = add(undefined, {title: ''});
  const roots = Object.fromEntries(bookmarks.ROOTS.map(folderType => { const node = add(top.id, {title: folderType, folderType}); top.children.push(node); return [folderType, node]; }));
  const parentOf = node => nodes.get(node.parentId);
  const api = {
    async create({parentId, title, url}) { const node = add(parentId, {title, ...(url && {url})}); nodes.get(parentId).children.push(node); return node; },
    async update(id, fields) { Object.assign(nodes.get(id), fields); },
    async move(id, {parentId, index}) {
      const node = nodes.get(id), from = parentOf(node).children, to = nodes.get(parentId ?? node.parentId).children, at = from.indexOf(node);
      for (let each = nodes.get(parentId); each; each = parentOf(each)) assert.notEqual(each, node, 'a folder into itself');
      let place = index ?? to.length;
      if (from === to && at < place) place--;
      from.splice(at, 1); to.splice(place, 0, node); node.parentId = parentId ?? node.parentId;
    },
    async getChildren(id) { return [...nodes.get(id).children]; },
    async removeTree(id) { const node = nodes.get(id); if (!node) throw new Error('gone'); parentOf(node).children.splice(parentOf(node).children.indexOf(node), 1); const drop = each => { nodes.delete(each.id); each.children?.forEach(drop); }; drop(node); },
  };
  const show = node => node.url ? `${node.title}` : `${node.title}(${node.children.map(show).join(' ')})`;
  return {api, roots, tree: () => [top], show: () => show(top)};
}
const computer = name => ({name, browser: fakeBookmarks(name), ids: {}, state: {records: {}, seen: {}}});
async function meet(self, others, now) {
  const {tagOf} = bookmarks;
  const all = others.reduce((records, other) => engine.mergeRecords(records, other.state.records), self.state.records);
  const found = bookmarks.read(self.browser.tree(), self.ids, all, self.state.seen);
  const state = engine.noteLocal({records: all, seen: self.state.seen}, found.local, {tagOf, device: self.name, now});
  const changes = engine.wanted(state.records, found.local, tagOf);
  await bookmarks.apply(state.records, changes, found, self.ids, self.browser.api);
  self.state = engine.noteApplied(state, changes, bookmarks.read(self.browser.tree(), self.ids, state.records).local, tagOf);
  return Object.keys(changes).length;
}
const settle = async (all, now) => { let changed; for (let i = 0; i < 6; i++) { changed = 0; for (const self of all) changed += await meet(self, all.filter(other => other !== self), now += 10); } return changed; };

test('the same bookmarks on two computers do not double', async () => {
  const [a, b] = [computer('a'), computer('b')];
  for (const {browser: {api, roots}} of [a, b]) {
    const folder = await api.create({parentId: roots['bookmarks-bar'].id, title: 'News'});
    await api.create({parentId: folder.id, title: 'One', url: 'https://one/'});
  }
  await b.browser.api.create({parentId: b.browser.roots.other.id, title: 'Two', url: 'https://two/'});
  await settle([a, b], 100);
  assert.equal(a.browser.show(), '(bookmarks-bar(News(One)) other(Two) mobile())');
  assert.equal(b.browser.show(), a.browser.show());
});
test('moving, renaming and deleting bookmarks reach the other computer', async () => {
  const [a, b] = [computer('a'), computer('b')], {api, roots} = a.browser;
  const bar = roots['bookmarks-bar'].id;
  const made = [];
  for (const title of ['1', '2', '3', '4', '5']) made.push(await api.create({parentId: bar, title, url: `https://${title}/`}));
  await settle([a, b], 100);
  await api.move(made[4].id, {parentId: bar, index: 0});
  await api.update(made[1].id, {title: 'two'});
  await api.removeTree(made[2].id);
  const folder = await api.create({parentId: bar, title: 'F'});
  await api.move(made[0].id, {parentId: folder.id});
  assert.equal(await settle([a, b], 1000), 0);
  assert.equal(b.browser.show(), '(bookmarks-bar(5 two 4 F(1)) other() mobile())');
  assert.equal(a.browser.show(), b.browser.show());
});
test('a move changes one record', () => {
  const old = {a: 1, b: 2, c: 3, d: 4};
  assert.deepEqual(bookmarks.places(['d', 'a', 'b', 'c'], id => old[id]), [0, 1, 2, 3]);
  assert.deepEqual(bookmarks.places(['a', 'c', 'b', 'd'], id => old[id]).filter((k, i) => k !== old[['a', 'c', 'b', 'd'][i]]).length, 1);
});
test('a folder deleted here and filled there gives its new bookmark back', async () => {
  const [a, b] = [computer('a'), computer('b')];
  const folder = await a.browser.api.create({parentId: a.browser.roots.other.id, title: 'F'});
  await a.browser.api.create({parentId: folder.id, title: 'old', url: 'https://old/'});
  await settle([a, b], 100);
  await a.browser.api.removeTree(folder.id);
  const there = b.browser.roots.other.children[0];
  await b.browser.api.create({parentId: there.id, title: 'new', url: 'https://new/'});
  assert.equal(await settle([a, b], 1000), 0);
  assert.equal(a.browser.show(), '(bookmarks-bar() other(new) mobile())');
  assert.equal(b.browser.show(), a.browser.show());
});
test('two folders put into each other stay reachable', async () => {
  const [a, b] = [computer('a'), computer('b')];
  for (const title of ['X', 'Y']) await a.browser.api.create({parentId: a.browser.roots.other.id, title});
  await settle([a, b], 100);
  const [ax, ay] = a.browser.roots.other.children, [bx, by] = b.browser.roots.other.children;
  await a.browser.api.move(ax.id, {parentId: ay.id});
  await b.browser.api.move(by.id, {parentId: bx.id});
  await settle([a, b], 1000);
  assert.equal(a.browser.show(), b.browser.show());
  assert.match(a.browser.show(), /X/); assert.match(a.browser.show(), /Y/);
});
test('random edits on three computers end the same', async () => {
  let seed = 11;
  const random = n => (seed = seed * 1103515245 + 12345 & 0x7fffffff) % n;
  for (let round = 0; round < 25; round++) {
    const all = ['a', 'b', 'c'].map(computer);
    let time = 1000;
    for (let step = 0; step < 40; step++) {
      const self = all[random(3)], {api, roots} = self.browser;
      const every = []; const walk = node => { every.push(node); node.children?.forEach(walk); }; Object.values(roots).forEach(walk);
      const folders = every.filter(node => node.children), node = every[random(every.length)], into = folders[random(folders.length)];
      const free = !node.folderType;
      const inside = (each, of) => each === of || Boolean(of.children?.some(child => inside(each, child)));
      switch (random(5)) {
        case 0: await api.create({parentId: into.id, title: `f${step}`}); break;
        case 1: case 2: await api.create({parentId: into.id, title: `s${step}`, url: `https://${step}/`}); break;
        case 3: if (free && !inside(into, node)) await api.move(node.id, {parentId: into.id, index: random(into.children.length + 1)}); break;
        case 4: if (free) await (random(2) ? api.removeTree(node.id) : api.update(node.id, {title: `r${step}`})); break;
      }
      if (!random(3)) await meet(self, all.filter(other => other !== self && random(2)), time += random(40));
    }
    await settle(all, time + 1000);
    assert.equal(all[1].browser.show(), all[0].browser.show(), `round ${round}`);
    assert.equal(all[2].browser.show(), all[0].browser.show(), `round ${round}`);
  }
});

// ---------- start page ----------

test('tiles of a second computer go behind the common ones, without doubles', () => {
  const site = (id, url, order, more) => ({id, type: 'site', url, order, parent: null, pinned: false, custom: {}, createdAt: 1, modifiedAt: 1, ...more});
  const remote = {r1: site('r1', 'https://a/', 'V001'), r2: site('r2', 'https://b/', 'V005')};
  const local = {l1: site('l1', 'https://c/', 'V001'), l2: site('l2', 'https://b/', 'V002'),
    f: {id: 'f', type: 'folder', order: 'V003', parent: null, pinned: false, custom: {}, modifiedAt: 1}, l3: site('l3', 'https://a/', 'V001', {parent: 'f'}), l4: site('l4', 'https://d/', 'V002', {parent: 'f'})};
  const merged = tablo.merge(tablo.merge(local, tablo.join(local, remote, 50)), remote);
  const live = Object.values(merged).filter(item => !item.deleted && !item.parent).sort((x, y) => x.order < y.order ? -1 : 1);
  assert.deepEqual(live.map(item => item.id), ['r1', 'r2', 'l1', 'f']);
  assert.ok(merged.l2.deleted && merged.l3.deleted && !merged.l4.deleted);
  assert.deepEqual(tablo.join(local, {}), {});
});

// ---------- encryption ----------

const ITERATIONS = 600_000;
test('the vault opens with the password and with the recovery key, and with nothing else', async () => {
  const {master, vault} = await vaults.createVault('правильный пароль', ITERATIONS);
  const written = await vaults.writeKey(master);
  assert.match(written, /^([0-9A-Z]{4}-){13}[0-9A-Z]{4}$/);
  assert.deepEqual(await vaults.openVault(vault, {password: 'правильный пароль'}), master);
  assert.deepEqual(await vaults.openVault(vault, {recovery: written.toLowerCase().replaceAll('-', ' ').replaceAll('0', 'o')}), master);
  await assert.rejects(vaults.openVault(vault, {password: 'неправильный пароль'}), {code: 'password'});
  await assert.rejects(vaults.openVault(vault, {recovery: written.replace(/^./, c => c === 'A' ? 'B' : 'A')}), {code: 'recovery'});
  await assert.rejects(vaults.openVault(vault, {recovery: await vaults.writeKey(vaults.random(32))}), {code: 'recovery'});
  await assert.rejects(vaults.openVault({...vault, iterations: 1000}, {password: 'правильный пароль'}), {code: 'damaged'});
  await assert.rejects(vaults.createVault('короткий'), {code: 'weak'});
  assert.ok(!JSON.stringify(vault).includes(vaults.toBase64(master)));
});
test('a file that was changed or renamed in the storage is refused', async () => {
  const keys = await vaults.deriveKeys(vaults.random(32));
  const bytes = await vaults.sealJson(keys.data, 'one', {secret: 'https://example.com/'});
  assert.deepEqual(await vaults.openJson(keys.data, 'one', bytes), {secret: 'https://example.com/'});
  assert.ok(!new TextDecoder().decode(bytes).includes('example'));
  await assert.rejects(vaults.openJson(keys.data, 'two', bytes), {code: 'damaged'});
  bytes[40] ^= 1;
  await assert.rejects(vaults.openJson(keys.data, 'one', bytes), {code: 'damaged'});
  await assert.rejects(vaults.openJson((await vaults.deriveKeys(vaults.random(32))).data, 'one', bytes), {code: 'damaged'});
  await assert.rejects(crypto.subtle.exportKey('raw', keys.data));
});
