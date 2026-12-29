// Fast checks of the parsers and rules, without a browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
import {readCfb} from '../../modules/core/viewer/lib/cfb.js';
import {unzip, zipType} from '../../modules/core/viewer/lib/unzip.js';
import {parseXml} from '../../modules/core/viewer/lib/xml.js';
import {decodeText, detect} from '../../modules/core/viewer/lib/encoding.js';
import {sourceOf, fromDisposition, baseName} from '../../modules/core/viewer/lib/source.js';
import {parseRtf} from '../../modules/core/viewer/parsers/rtf.js';
import {parseDoc} from '../../modules/core/viewer/parsers/doc.js';
import {parsePpt} from '../../modules/core/viewer/parsers/ppt.js';
import {parseOdf} from '../../modules/core/viewer/parsers/odf.js';
import {parseSheet, parseCsv} from '../../modules/core/viewer/parsers/sheet.js';
import {DEFAULTS, sniff, mergeSettings} from '../../modules/core/viewer/types.js';
import {zipSync, strToU8} from '../../modules/core/viewer/vendor/fflate/fflate.js';

const read = f => new Uint8Array(fs.readFileSync(fileURLToPath(new URL(`samples/${f}`, import.meta.url))));
const plain = bs => bs.map(b => b.rows ? b.rows.map(r => r.cells.map(c => plain(c.b)).join('|')).join('\n') : (b.label ? `${b.label} ` : '') + (b.r ?? []).map(r => r.t ?? '').join('')).join('\n');
const PHRASES = ['съешь ещё этих мягких французских булок', 'the quick brown fox', 'čista ljubav, žut đak', 'љубав, њива, џем, ђак'];

const flows = {
  rtf: () => parseRtf(read('text.rtf')),
  doc: () => parseDoc(readCfb(read('text.doc'))),
  odt: () => parseOdf(unzip(read('text.odt')), false),
};
for (const [k, get] of Object.entries(flows)) test(`${k}: text, formatting, lists, table, link, picture, page break`, () => {
  const d = get(), text = plain(d.blocks), runs = d.blocks.flatMap(b => b.r ?? []);
  for (const p of PHRASES) assert.ok(text.includes(p), p);
  assert.match(text, /• Первый пункт\n• Второй пункт\n1\. Шаг один\n2\. Шаг два/);
  assert.match(text, /Товар\|Кол-во\|Цена\nЯблоки\|12\|99,50\nKruške\|7\|120,00/);
  assert.ok(runs.find(r => r.t === 'Жирный')?.b);
  assert.ok(runs.find(r => r.t === 'курсив')?.i);
  assert.match(runs.find(r => r.t === 'красный').c, /rgb\(255,0,0\)|#ff0000/i);
  assert.ok(runs.find(r => r.t === 'подчёркнутый')?.u);
  assert.equal(runs.find(r => r.href)?.href, 'https://example.com/');
  assert.equal(d.blocks.filter(b => b.pb).length, 1);
  assert.equal(d.images[0].mime, 'image/png');
  assert.equal(d.blocks.find(b => b.style?.h === 1).r[0].t, 'Документ Vela');
});

for (const [k, get] of Object.entries({ppt: () => parsePpt(readCfb(read('slides.ppt'))), odp: () => parseOdf(unzip(read('slides.odp')), true)})) {
  test(`${k}: slides, text, shape, picture`, () => {
    const d = get(), text = d.slides.map(s => s.shapes.map(x => plain(x.blocks ?? [])).join('\n'));
    assert.deepEqual([d.slides.length, Math.round(d.w), Math.round(d.h)], [3, 960, 540]);
    for (const p of PHRASES) assert.ok(text.join('\n').includes(p), p);
    const shape = d.slides[1].shapes.find(x => x.fill);
    assert.match(shape.fill, /rgb\(52,168,83\)|#34a853/i);
    assert.ok(d.slides[1].shapes.some(x => x.img !== undefined));
    assert.match(text[2], /Белград/);
  });
}

for (const k of ['xls', 'xlsx', 'ods']) test(`${k}: values, merges, styles, sheets`, () => {
  const b = read(`table.${k}`), {sheets} = parseSheet(b, k === 'xls' ? null : unzip(b), k), [s, second] = sheets;
  assert.equal(sheets.length, 2);
  assert.deepEqual(s.merges, [[0, 0, 0, 3]]);
  assert.equal(s.rows[4][0].t, 'Šljive i čaj');
  assert.equal(s.rows[5][0].t, 'Љубичасто грожђе');
  assert.match(s.rows[3][3].t, /^8[\s\u00a0,.]400[.,]00$/);
  assert.ok(s.styles[s.rows[1][0].s].b, 'bold header');
  assert.match(s.styles[s.rows[5][3].s].c, /#ff0000/i);
  assert.ok(second.rows.map(r => r[0].t).join('\n').includes(PHRASES[0]));
});

test('csv: delimiter, quotes, line breaks, encoding', () => {
  const s = parseCsv(decodeText(read('table.csv')).text).sheets[0];
  assert.equal(s.rows[1][0].t, 'Яблоки; "красные"');
  assert.equal(s.rows[3][0].t, 'Љубичасто грожђе');
  assert.deepEqual(parseCsv('a,"b\nc"\n1,2').sheets[0].rows.map(r => r.map(c => c.t)), [['a', 'b\nc'], ['1', '2']]);
});

test('encodings are detected', () => {
  assert.equal(detect(read('text.txt')), 'utf-8');
  assert.equal(detect(read('text-cp1251.txt')), 'windows-1251');
  for (const [enc, text] of [['ibm866', 'Привет, это обычный русский текст'], ['koi8-r', 'Привет, это обычный русский текст'], ['windows-1250', 'Šuma je čista, žut đak piše']]) {
    const map = new Map(Array.from({length: 256}, (_, i) => [new TextDecoder(enc).decode(Uint8Array.of(i)), i]));
    assert.equal(detect(Uint8Array.from(text, c => map.get(c))), enc);
  }
});

test('archives: limits, traversal, type', () => {
  assert.throws(() => unzip(zipSync({'word/a.xml': new Uint8Array(30e6)})), /слишком большой объём/);
  assert.throws(() => unzip(zipSync({a: strToU8('x'), b: strToU8('y')}), {entries: 1, entry: 9, total: 9, ratio: 9}), /слишком много/);
  assert.equal(zipType(unzip(read('text.docx'))), 'docx');
  assert.equal(zipType(unzip(read('slides.odp'))), 'odp');
});

test('xml: entities are not expanded, depth is limited', () => {
  const x = parseXml('<!DOCTYPE a [<!ENTITY b "bbbb">]><a k="1&gt;0">&b;&#1078;<b/></a>');
  assert.equal(x.c[0].a.k, '1>0');
  assert.equal(x.c[0].c[0], '&b;ж');
  assert.throws(() => parseXml('<a>'.repeat(300)), /вложенность/);
});

test('damaged office files fail instead of hanging', () => {
  for (const [f, parse] of [['text.doc', b => parseDoc(readCfb(b))], ['slides.ppt', b => parsePpt(readCfb(b))], ['text.rtf', parseRtf]]) {
    const good = read(f);
    for (let seed = 1; seed <= 25; seed++) {
      const b = good.slice(0, seed % 5 ? good.length : Math.floor(good.length / 2));
      let x = seed * 7919;
      for (let i = 0; i < 40; i++) { x = (x * 1103515245 + 12345) & 0x7fffffff; b[(f === 'text.rtf' ? 0 : 512) + x % (b.length - 512)] = x >> 8; }
      const start = performance.now();
      try { parse(b); } catch (e) { assert.ok(e instanceof Error); }
      assert.ok(performance.now() - start < 3000, `${f} seed ${seed}`);
    }
  }
});

test('addresses and names', () => {
  const page = 'chrome-extension://x/viewer/index.html';
  assert.equal(sourceOf(`${page}?src=http://a.b/c.docx?x=1&y=2#page=3`).href, 'http://a.b/c.docx?x=1&y=2#page=3');
  assert.equal(sourceOf(`${page}?src=${encodeURIComponent('https://a.b/ж.pdf?q=1&z=2')}`).search, '?q=1&z=2');
  for (const bad of ['javascript:alert(1)', 'data:text/html,x', 'chrome://settings', '%zz']) assert.equal(sourceOf(`${page}?src=${encodeURIComponent(bad)}`), null);
  assert.equal(fromDisposition("inline; filename*=UTF-8''%D0%96.docx"), 'Ж.docx');
  assert.equal(baseName('..\\..\\evil:name?.doc'), 'evil_name_.doc');
  assert.equal(sniff(read('slides.ppt')), 'ole');
  assert.deepEqual(mergeSettings({types: {pdf: false}}).types, {...DEFAULTS.types, pdf: false});
});
