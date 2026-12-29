import test, {before} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {decode, prepare} from '../../modules/core/qr/decode.js';
import {safeLink} from '../../modules/core/qr/link.js';
import {CODES, scene} from './support.mjs';

before(() => {
  const file = readFileSync(new URL('../../modules/core/qr/vendor/zxing-wasm/zxing_reader.wasm', import.meta.url));
  prepare({wasmBinary: file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength)});
});
const texts = async image => (await decode(image)).map(code => code.text).sort();
const {link, text} = CODES;

test('plain, small, rotated, inverted, noisy', async () => {
  const at = {name: 'link', cx: 320, cy: 240};
  assert.deepEqual(await texts(scene(640, 480, [{...at, size: 300}])), [link.text]);
  assert.deepEqual(await texts(scene(800, 600, [{...at, size: 75}])), [link.text]);
  assert.deepEqual(await texts(scene(640, 480, [{...at, size: 200, angle: 0.6}])), [link.text]);
  assert.deepEqual(await texts(scene(640, 480, [{...at, size: 250, inverted: true}])), [link.text]);
  assert.deepEqual(await texts(scene(640, 480, [{...at, size: 250}], {contrast: 0.25, noise: 50})), [link.text]);
});

test('several codes, Cyrillic text, corners', async () => {
  const image = scene(800, 600, [{name: 'link', cx: 200, cy: 200, size: 220}, {name: 'text', cx: 600, cy: 400, size: 220}]);
  assert.deepEqual(await texts(image), [link.text, text.text].sort());
  const [x, y] = (await decode(image)).find(code => code.text === link.text).points[0];
  assert.ok(Math.abs(x * 800 - 103) < 12 && Math.abs(y * 600 - 103) < 12, `${x * 800} ${y * 600}`);
});

test('nothing found in a picture without a code', async () => {
  assert.deepEqual(await texts(scene(800, 600, [])), []);
  assert.deepEqual(await texts(scene(640, 480, [], {noise: 120})), []);
});

test('only http and https become links', () => {
  assert.equal(safeLink('https://example.org/a?b=1'), 'https://example.org/a?b=1');
  assert.equal(safeLink(' HTTP://Example.org '), 'http://example.org/');
  assert.equal(new URL(safeLink('https://google.com@evil.example/')).host, 'evil.example');
  for (const bad of ['javascript:alert(1)', 'data:text/html,x', 'file:///C:/x', 'chrome://settings', 'example.org',
    'https://', 'https://a.b/\njavascript:x', 'WIFI:T:WPA;S:x;;', 'http:/x y']) {
    assert.equal(safeLink(bad), null, bad);
  }
});
