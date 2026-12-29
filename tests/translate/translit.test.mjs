import test from 'node:test';
import assert from 'node:assert/strict';
import {toCyrillic, toLatin, toScript} from '../../modules/core/translate/translit.js';

test('Cyrillic to Latin', () => {
  assert.equal(toLatin('Његош и Љубав, Џеп, ђак, ћирилица, чаша, шума, жаба'),
      'Njegoš i Ljubav, Džep, đak, ćirilica, čaša, šuma, žaba');
  assert.equal(toLatin('ЊЕГОШ, ЉУБАВ, ЏЕП'), 'NJEGOŠ, LJUBAV, DŽEP');
});

test('Latin to Cyrillic, digraphs and exceptions', () => {
  assert.equal(toCyrillic('Njegoš i ljubav, džep, đak'), 'Његош и љубав, џеп, ђак');
  assert.equal(toCyrillic('NJEGOŠ'), 'ЊЕГОШ');
  assert.equal(toCyrillic('injekcija, konjugacija, nadživeti, Tanjug'), 'инјекција, конјугација, надживети, Танјуг');
});

test('foreign words, links and markup are not transliterated', () => {
  assert.equal(toCyrillic('Otvori www.example.com ili https://test.rs/put'), 'Отвори www.example.com или https://test.rs/put');
  assert.equal(toCyrillic('<a i="1">Dobar dan</a> &amp; Windows'), '<a i="1">Добар дан</a> &amp; Windows');
});

test('round trip and passthrough', () => {
  const text = 'Чешће цеђење мрежастим џаком побољшава фертилизацију генских хибрида.';
  assert.equal(toCyrillic(toLatin(text)), text);
  assert.equal(toScript('Привет', 'ru'), 'Привет');
});
