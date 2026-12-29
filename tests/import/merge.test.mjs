import assert from 'node:assert/strict';
import test from 'node:test';
import {addresses, onlyNew, readBookmarks, readTablo, siteKey} from '../../modules/core/import/merge.js';
import {tablo} from './support.mjs';

const url = (name, address) => ({type: 'url', name, url: address});
const folder = (name, ...children) => ({type: 'folder', name, children});

test('bookmarks of both files, folders of their own go to "other"', () => {
  const found = readBookmarks([JSON.stringify({roots: {bookmark_bar: folder('bar', url('A', 'https://a.example/'), folder('F', url('B', 'https://b.example/'))),
    collections: folder('collections', url('C', 'https://c.example/')), synced: folder('m'), version: 1}}),
  JSON.stringify({roots: {bookmark_bar: folder('bar', url('D', 'https://d.example/'), url('bad', 'javascript:alert(1)'))}}), 'not json'], 'x');
  assert.deepEqual(found['bookmarks-bar'].map(each => each.title), ['A', 'F', 'D']);
  assert.deepEqual(found.other, [{title: 'Коллекции', children: [{title: 'C', url: 'https://c.example/'}]}]);
  assert.deepEqual(addresses(found['bookmarks-bar']), ['https://a.example/', 'https://b.example/', 'https://d.example/']);
});
test('what is here already and empty folders are left out', () => {
  const nodes = [{title: 'A', url: 'a'}, {title: 'F', children: [{title: 'B', url: 'b'}]}, {title: 'G', children: [{title: 'C', url: 'c'}, {title: 'A2', url: 'a'}]}];
  assert.deepEqual(onlyNew(nodes, new Set(['a', 'b'])), [{title: 'G', children: [{title: 'C', url: 'c'}]}]);
});
test('tiles of Yandex Browser; a spoiled file gives nothing', () => {
  const bytes = tablo(['https://one.example/', 'https://пример.рф/', 'browser://tune']);
  assert.deepEqual(readTablo(bytes), ['https://one.example/', 'https://пример.рф/']);
  assert.deepEqual(readTablo(bytes.subarray(0, bytes.length - 5)), []);
  assert.deepEqual(readTablo(new Uint8Array()), []);
  for (let i = 0; i < 300; i++) readTablo(crypto.getRandomValues(new Uint8Array(200)));
});
test('one site is one tile', () => {
  assert.equal(siteKey('https://www.a.example/'), siteKey('https://a.example'));
  assert.notEqual(siteKey('https://a.example/?q=1'), siteKey('https://a.example/'));
});
