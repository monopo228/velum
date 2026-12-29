import assert from 'node:assert/strict';
import test, {beforeEach} from 'node:test';

let data = {};
const clone = value => value === undefined ? undefined : JSON.parse(JSON.stringify(value));
globalThis.chrome = {storage: {local: {
  get: async key => { await null; return {[key]: clone(data[key])}; },
  set: async patch => { await null; Object.assign(data, clone(patch)); },
}, onChanged: {addListener() {}, removeListener() {}}}};
const store = await import('../../modules/core/ntp/store.js');
beforeEach(() => { data = {}; });

const urls = async (parent = null) => store.children(await store.readAll(), parent).map(item => item.url ?? item.custom.name);
const seed = async (...names) => {
  const ids = [];
  for (const name of names) ids.push((await store.add({url: name})).id);
  return ids;
};

test('keys between keys stay ordered and short', () => {
  let keys = [store.between(null, null)];
  for (let i = 0; i < 400; i++) keys.push(store.between(keys.at(-1), null));
  assert.ok(keys.at(-1).length <= 4);
  let random = 7;
  for (let i = 0; i < 600; i++) {
    random = random * 1103515245 + 12345 & 0x7fffffff;
    const at = random % (keys.length + 1);
    keys.splice(at, 0, store.between(keys[at - 1] ?? null, keys[at] ?? null));
  }
  for (let i = 1; i < keys.length; i++) assert.ok(keys[i - 1] < keys[i]);
  let low = null;
  for (let i = 0, high = 'V001'; i < 60; i++) { low = store.between(null, high); assert.ok(low < high); high = low; }
  assert.throws(() => store.between('b', 'a'));
});

test('addresses', () => {
  assert.equal(store.normalizeUrl(' example.com/a '), 'https://example.com/a');
  assert.equal(store.normalizeUrl('localhost:8080'), 'http://localhost:8080/');
  assert.equal(store.normalizeUrl('яндекс.рф'), 'https://xn--d1acpjx3f.xn--p1ai/');
  for (const bad of ['', 'слово', 'javascript:alert(1)', 'data:text/html,x', null]) assert.equal(store.normalizeUrl(bad), null);
});

test('a move changes only the moved tile', async () => {
  const [a, b, c] = await seed('a', 'b', 'c');
  const before = await store.readAll();
  await store.move(c, null, 0);
  const after = await store.readAll();
  assert.deepEqual(await urls(), ['c', 'a', 'b']);
  assert.deepEqual(after[a], before[a]);
  assert.deepEqual(after[b], before[b]);
  assert.ok(after[c].modifiedAt > before[c].modifiedAt);
});

test('pinned tiles stay first', async () => {
  const [a, , c] = await seed('a', 'b', 'c');
  await store.setPinned(c, true);
  assert.deepEqual(await urls(), ['c', 'a', 'b']);
  await store.move(a, null, 0);
  assert.deepEqual(await urls(), ['c', 'a', 'b']);
  await store.setPinned(c, false);
  assert.deepEqual(await urls(), ['c', 'a', 'b']);
});

test('folders: create, join, leave, dissolve, delete with undo', async () => {
  const [a, b, c, d] = await seed('a', 'b', 'c', 'd');
  await store.combine(c, a, 'F');
  assert.deepEqual(await urls(), ['F', 'b', 'd']);
  const folder = store.children(await store.readAll())[0].id;
  assert.deepEqual(await urls(folder), ['a', 'c']);
  await store.combine(d, folder);
  assert.deepEqual(await urls(folder), ['a', 'c', 'd']);
  await store.move(a, null, Infinity);
  assert.deepEqual(await urls(), ['F', 'b', 'a']);
  const removed = await store.remove(folder);
  assert.equal(removed.length, 3);
  assert.deepEqual(await urls(), ['b', 'a']);
  await store.undo(removed);
  assert.deepEqual(await urls(), ['F', 'b', 'a']);
  assert.deepEqual(await urls(folder), ['c', 'd']);
  await store.ungroup(folder);
  assert.deepEqual(await urls(), ['c', 'd', 'b', 'a']);
  assert.ok((await store.readAll())[folder].deleted);
  assert.ok(b);
});

test('a folder never goes into a folder', async () => {
  const [a] = await seed('a');
  const folder = await store.add({type: 'folder', name: 'F'});
  const other = await store.add({type: 'folder', name: 'G'});
  await store.combine(other.id, folder.id);
  await store.move(other.id, folder.id, 0);
  assert.equal(store.parentOf(await store.readAll(), (await store.readAll())[other.id]), null);
  assert.ok(a);
});

test('locked tiles and changed addresses ignore detection results', async () => {
  const [a] = await seed('a');
  await store.setAuto(a, {bg: '#111111'}, 'other');
  assert.equal((await store.readAll())[a].auto, null);
  await store.setAuto(a, {bg: '#111111'}, 'a');
  await store.update(a, {locked: true});
  await store.setAuto(a, {bg: '#222222'}, 'a');
  assert.equal((await store.readAll())[a].auto.bg, '#111111');
});

test('detection does not count as a user edit', async () => {
  const [a] = await seed('a');
  const {modifiedAt} = (await store.readAll())[a];
  await store.setAuto(a, {bg: '#111111'}, 'a');
  assert.equal((await store.readAll())[a].modifiedAt, modifiedAt);
});

test('user overrides sit on top of the automatic look', () => {
  const item = {url: 'https://www.a.b/', auto: {kind: 'icon', logo: 'x', bg: '#000000', fg: '#ffffff', name: 'A', showName: true}, custom: {}};
  assert.equal(store.lookOf(item).name, 'A');
  const look = store.lookOf({...item, custom: {bg: '#ffffff', name: 'B', logo: 'y'}});
  assert.deepEqual([look.bg, look.fg, look.name, look.logo, look.showName], ['#ffffff', null, 'B', 'y', false]);
  assert.equal(store.lookOf({...item, auto: null}).name, 'a.b');
});

test('merge is symmetric, deletions win ties, look and edits merge apart', () => {
  const base = {id: '1', type: 'site', url: 'u', custom: {}, auto: {v: 1}, autoAt: 5, modifiedAt: 10};
  const renamed = {...base, custom: {name: 'N'}, modifiedAt: 20};
  const redetected = {...base, auto: {v: 2}, autoAt: 30};
  const merged = store.mergeItem(renamed, redetected);
  assert.deepEqual(merged, store.mergeItem(redetected, renamed));
  assert.deepEqual([merged.custom.name, merged.auto.v], ['N', 2]);
  const dead = store.tombstone(base, 10);
  assert.ok(store.mergeItem(dead, base).deleted);
  assert.equal(store.mergeItem(dead, {...base, modifiedAt: 99}).deleted, undefined);
  const x = {...base, custom: {name: 'x'}};
  const y = {...base, custom: {name: 'y'}};
  assert.deepEqual(store.mergeItem(x, y), store.mergeItem(y, x));
  assert.deepEqual(Object.keys(store.mergeAll({1: base}, {2: {...base, id: '2'}})), ['1', '2']);
});

test('equal order keys from two devices are repaired by the next move', async () => {
  const [a, b, c] = await seed('a', 'b', 'c');
  await store.applyRemote({[b]: {...(await store.readAll())[b], order: 'V005', modifiedAt: 9e15}, [c]: {...(await store.readAll())[c], order: 'V005', modifiedAt: 9e15}});
  await store.move(a, null, 1);
  assert.equal((await urls())[1], 'a');
});

test('parallel changes do not lose each other; old tombstones go away', async () => {
  await Promise.all(Array.from({length: 20}, (_, i) => store.add({url: `u${i}`})));
  assert.equal((await urls()).length, 20);
  const old = {id: 'z', type: 'site', deleted: true, modifiedAt: 1};
  assert.deepEqual(store.dropOldTombstones({z: old, y: {...old, modifiedAt: Date.now()}}, Date.now()).z, undefined);
});
