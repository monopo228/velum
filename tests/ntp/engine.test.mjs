import assert from 'node:assert/strict';
import test from 'node:test';
import {brandColor, contrast, distance, parseColor, readableOn, toHex, WHITE, INK} from '../../modules/core/ntp/engine/color.js';
import {analyse, findPlate, knockOut, realScale, toMask} from '../../modules/core/ntp/engine/image.js';
import {classify, design, legible, nameColor, paint, score, siteName} from '../../modules/core/ntp/engine/score.js';

/** Draws rectangles on a canvas; background null is transparent. */
function picture(w, h, background, rects) {
  const data = new Uint8ClampedArray(w * h * 4);
  const fill = (x0, y0, x1, y1, [r, g, b, a = 255]) => {
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) data.set([r, g, b, a], (y * w + x) * 4);
  };
  if (background) fill(0, 0, w, h, background);
  for (const [x, y, rw, rh, color] of rects) fill(x, y, x + rw, y + rh, color);
  return {data, w, h};
}
const letters = (color, n = 6) => Array.from({length: n}, (_, i) => [20 + i * 22, 20, 14, 30, color]);
const look = ({data, w, h}) => analyse(data, w, h);
const BLUE = [0, 119, 255];
const RED = [230, 20, 30];

test('CSS colours are parsed, nonsense is not', () => {
  assert.deepEqual(parseColor('#0f8'), [0, 255, 136, 1]);
  assert.deepEqual(parseColor('rgb(10 20 30 / 50%)'), [10, 20, 30, 0.5]);
  assert.deepEqual(parseColor('hsl(120, 100%, 25%)'), [0, 128, 0, 1]);
  assert.deepEqual(parseColor('221 83% 53%').slice(0, 3).map(v => Math.round(v / 10)), [4, 10, 24]);
  const [r, g, b] = parseColor('oklch(62.8% 0.2577 29.23)');
  assert.ok(distance([r, g, b], [255, 0, 0]) < 0.02);
  for (const bad of ['var(--x)', 'inherit', '#12', '#12345', 'rgb(1,2)', '', null, 'url(x)']) assert.equal(parseColor(bad), null);
  assert.equal(toHex([1, 2, 255]), '#0102ff');
});

test('contrast and readable ink', () => {
  assert.equal(Math.round(contrast(WHITE, [0, 0, 0])), 21);
  assert.equal(readableOn(BLUE), WHITE);
  assert.equal(readableOn([255, 220, 0]), INK);
  assert.equal(readableOn(WHITE), INK);
});

test('brand colour: similar votes add up, neutral ones lose, soft ones are not firm', () => {
  const {best, firm} = brandColor([{color: [255, 255, 255], weight: 90}, {color: BLUE, weight: 10}, {color: [4, 117, 250], weight: 10}, {color: RED, weight: 15}]);
  assert.ok(distance(best, BLUE) < 0.03);
  assert.ok(firm);
  assert.equal(brandColor([{color: RED, weight: 18, soft: true}]).firm, false);
  assert.equal(brandColor([{color: null, weight: 50}, {color: [120, 120, 120], weight: 50}]).best, null);
});

test('transparent margins are trimmed', () => {
  const info = look(picture(200, 80, null, letters(BLUE)));
  assert.deepEqual(info.box, {x: 20, y: 20, w: 124, h: 30});
  assert.equal(info.runs, 6);
  assert.deepEqual(info.mono, BLUE);
  assert.equal(info.plate, null);
});

test('uniform margins of an opaque image are trimmed too', () => {
  const info = look(picture(200, 80, WHITE, letters(RED)));
  assert.deepEqual(info.plate, WHITE);
  assert.deepEqual(info.box, {x: 20, y: 20, w: 124, h: 30});
  assert.deepEqual(info.mono, RED);
});

test('a rounded plate is recognised', () => {
  const {data, w, h} = picture(64, 64, BLUE, [[24, 20, 16, 24, WHITE], [0, 0, 6, 6, [0, 0, 0, 0]], [58, 58, 6, 6, [0, 0, 0, 0]]]);
  assert.deepEqual(findPlate(data, w, {x: 0, y: 0, w, h}), BLUE);
  assert.deepEqual(analyse(data, w, h).box, {x: 24, y: 20, w: 16, h: 24});
});

test('an enlarged small icon is told from a sharp one', () => {
  const sharp = picture(128, 128, null, [[20, 20, 40, 88, BLUE], [70, 20, 38, 88, RED]]);
  assert.equal(realScale(sharp.data, 128, 128), 1);
  // The same drawing made of 32 pixels and stretched four times.
  const small = picture(32, 32, null, [[5, 5, 10, 22, BLUE], [18, 5, 9, 22, RED]]).data;
  const data = new Uint8ClampedArray(128 * 128 * 4);
  const at = (x, y, c) => small[(Math.max(0, Math.min(31, y)) * 32 + Math.max(0, Math.min(31, x))) * 4 + c];
  for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++) for (let c = 0; c < 4; c++) {
    const [u, v] = [(x + 0.5) / 4 - 0.5, (y + 0.5) / 4 - 0.5];
    const [i, j] = [Math.floor(u), Math.floor(v)];
    const mix = (a, b, t) => a + (b - a) * t;
    data[(y * 128 + x) * 4 + c] = mix(mix(at(i, j, c), at(i + 1, j, c), u - i), mix(at(i, j + 1, c), at(i + 1, j + 1, c), u - i), v - j);
  }
  const share = realScale(data, 128, 128);
  assert.ok(share > 0.15 && share < 0.4, String(share));
});

test('empty and plain images', () => {
  assert.equal(look(picture(20, 20, null, [])), null);
  const plain = look(picture(20, 20, RED, []));
  assert.equal(score({source: 'header', vector: true}, plain), 0);
});

test('knock-out keeps the drawing, mask turns coverage into alpha', () => {
  const {data, w, h} = picture(40, 40, WHITE, [[10, 10, 20, 20, RED]]);
  knockOut(data, w, h, WHITE);
  assert.equal(data[3], 0);
  assert.equal(data[(20 * w + 20) * 4 + 3], 255);
  const half = new Uint8ClampedArray([255, 255, 255, 255, 0, 0, 0, 255, 99, 99, 99, 255]);
  toMask(half, WHITE, [0, 0, 0]);
  assert.equal(half[3], 0);
  assert.equal(half[7], 255);
  assert.ok(half[11] > 90 && half[11] < 200);
});

test('wordmark, icon and junk are told apart', () => {
  assert.equal(classify(look(picture(200, 80, null, letters(BLUE)))), 'wordmark');
  assert.equal(classify(look(picture(64, 64, null, [[8, 8, 48, 48, BLUE]]))), 'icon');
  assert.equal(classify(look(picture(400, 20, null, [[0, 8, 400, 3, BLUE]]))), 'junk');
});

const candidate = (source, image, extra = {}) => {
  const info = look(image);
  const c = {source, vector: true, width: info.box.w, height: info.box.h, ...extra};
  return {candidate: c, info, kind: classify(info, c), score: score(c, info)};
};

test('a header wordmark beats icons and needs no typed name', () => {
  const result = design([candidate('apple', picture(64, 64, BLUE, [[20, 20, 24, 24, WHITE]])),
                         candidate('header', picture(200, 80, null, letters(BLUE)), {hint: 20})], {name: 'Site'});
  assert.equal(result.kind, 'wordmark');
  assert.equal(result.showName, false);
  assert.equal(result.bg, toHex(BLUE));
  assert.equal(result.fg, '#ffffff');
  assert.equal(result.mono, true);
});

test('an icon extends its plate and gets a name; nothing gives a text tile', () => {
  const result = design([candidate('apple', picture(64, 64, BLUE, [[20, 20, 24, 24, WHITE]]))], {name: 'Site'});
  assert.deepEqual([result.kind, result.showName, result.bg], ['icon', true, toHex(BLUE)]);
  const text = design([], {name: 'Site'});
  assert.deepEqual([text.kind, text.showName, text.bg], ['text', true, nameColor('Site')]);
});

test("the site's own Tablo logo and colour win", () => {
  const result = design([candidate('header', picture(200, 80, null, letters(RED)), {hint: 30}),
                         candidate('tableau', picture(200, 80, null, letters(WHITE)), {titled: true, hinted: true})],
                        {name: '2ГИС', tileColor: [88, 170, 49], votes: [{color: [88, 170, 49], weight: 90}]});
  assert.equal(result.bg, '#58aa31');
  assert.equal(result.showName, false);
});

test('a multi-colour logo stays on a background where every part is visible', () => {
  const both = look(picture(200, 80, null, [...letters(RED, 3), ...letters([20, 20, 20], 6).slice(3)]));
  assert.equal(toHex(paint(both, {brand: RED}).bg), '#ffffff');
  const light = look(picture(200, 80, null, [...letters(WHITE, 4), ...letters(RED, 6).slice(4)]));
  const {bg} = paint(light, {brand: RED});
  assert.ok(legible(light.colors, bg) > 0.95, toHex(bg));
});

test('site names', () => {
  assert.equal(siteName([{text: 'YouTube', weight: 10}], 'www.youtube.com'), 'YouTube');
  assert.equal(siteName([{text: 'ВКонтакте | Добро пожаловать', weight: 10}, {text: 'ВКонтакте', weight: 20}], 'vk.com'), 'ВКонтакте');
  assert.equal(siteName([{text: 'Купить авиабилеты дёшево | Авиасейлс — поиск билетов', weight: 10}], 'aviasales.ru'), 'Авиасейлс');
  assert.equal(siteName([{text: 'Главная', weight: 10}], 'pumpe.rs'), 'Pumpe');
});

test('a sheet of small icons is not a logo, a two-line wordmark is', () => {
  const icons = [];
  for (let row = 0; row < 3; row++) for (let i = 0; i < 9 - row * 3; i++) icons.push([10 + i * 30, 10 + row * 30, 7, 7, i % 2 ? BLUE : WHITE]);
  assert.equal(look(picture(290, 90, null, icons)).sheet, true);
  assert.equal(look(picture(180, 70, null, letters(BLUE))).sheet, false);
  const lines = [...letters(BLUE), ...letters(BLUE).map(([x, , w, , color]) => [x + 4, 60, w, 10, color])];
  assert.equal(look(picture(180, 90, null, lines)).sheet, false);
});
