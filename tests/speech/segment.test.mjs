import test from 'node:test';
import assert from 'node:assert/strict';
import {detect} from '../../modules/core/speech/langdetect.js';
import {plan, segments, sentences} from '../../modules/core/speech/segment.js';

const split = text => sentences(text).map(({start, end}) => text.slice(start, end));
const langs = (text, hint) => segments(text, hint).map(s => [text.slice(s.start, s.end).trim(), s.lang]);

test('language of short texts', () => {
  const cases = {
    'Сегодня хорошая погода': 'ru', 'Как дела': 'ru', 'Молоко стоит дорого': 'ru',
    'Добар дан': 'sr-Cyrl', 'Данас је леп дан': 'sr-Cyrl', 'Хвала вам на помоћи': 'sr-Cyrl',
    'Dobar dan, kako ste?': 'sr-Latn', 'Šetnja kroz grad': 'sr-Latn', 'Danas je lep dan': 'sr-Latn',
    'The quick brown fox jumps over the lazy dog': 'en', 'Good morning': 'en', 'Google Chrome': 'en',
    'Сьогодні гарна погода і їжа': 'uk',
  };
  for (const [text, lang] of Object.entries(cases)) assert.equal(detect(text), lang, text);
  assert.equal(detect('12 345'), null);
  assert.equal(detect('Příliš žluťoučký kůň', 'cs'), 'cs');
  assert.equal(detect('Der Hund schläft', 'de'), 'de');
});

test('sentences: abbreviations, initials, decimals, long text', () => {
  assert.deepEqual(split('Он живёт на ул. Ленина в г. Москва. Это рядом!'),
      ['Он живёт на ул. Ленина в г. Москва.', 'Это рядом!']);
  assert.deepEqual(split('А. С. Пушкин родился в 1799 г. в Москве. Он поэт.'),
      ['А. С. Пушкин родился в 1799 г. в Москве.', 'Он поэт.']);
  assert.deepEqual(split('Dr. Smith paid 3.50 dollars. Then he left.'),
      ['Dr. Smith paid 3.50 dollars.', 'Then he left.']);
  assert.deepEqual(split('Voće, npr. jabuke, je zdravo. Jedite ga.'),
      ['Voće, npr. jabuke, je zdravo.', 'Jedite ga.']);
  assert.deepEqual(split('Это было в 2020 г. Потом всё изменилось.').length >= 1, true);
  assert.deepEqual(split('«Как дела?» спросил он. Да!'), ['«Как дела?» спросил он.', 'Да!']);
  const long = 'слово и ещё одно слово, '.repeat(40);
  const parts = split(long);
  assert.ok(parts.length > 2 && parts.every(p => p.length <= 280));
  assert.equal(parts.join(' ').replace(/\s+/g, ''), long.replace(/\s+/g, ''));
  assert.deepEqual(split('*** --- ***'), []);
});

test('mixed-language sentences switch voices', () => {
  assert.deepEqual(langs('Я открыл Google Chrome и нажал кнопку.'),
      [['Я открыл', 'ru'], ['Google Chrome', 'en'], ['и нажал кнопку.', 'ru']]);
  assert.deepEqual(langs('Он сказал: «The weather is nice today» и ушёл.').map(s => s[1]), ['ru', 'en', 'ru']);
  assert.deepEqual(langs('По-сербски это звучит так: „Dobar dan, kako ste?“').map(s => s[1]), ['ru', 'sr-Latn']);
  assert.deepEqual(langs('Volim Windows jer je brz.'),
      [['Volim', 'sr-Latn'], ['Windows', 'en'], ['jer je brz.', 'sr-Latn']]);
  assert.deepEqual(langs('Користим Google сваки дан.').map(s => s[1]), ['sr-Cyrl', 'en', 'sr-Cyrl']);
});

test('numbers, Roman numerals and single letters stay with the sentence', () => {
  assert.deepEqual(langs('В XXI веке 45 процентов людей в группе A.').map(s => s[1]), ['ru']);
  assert.deepEqual(langs('Диск на 512 гигабайт').map(s => s[1]), ['ru']);
});

test('segments cover the sentence without gaps', () => {
  const text = 'Программа Adobe Photoshop (версия 25) вышла в 2024 году вместе с Windows 11.';
  const parts = segments(text);
  assert.equal(parts.map(p => text.slice(p.start, p.end)).join(''), text);
});

test('plan keeps offsets into the original block', () => {
  const blocks = ['  Первое   предложение. Второе\n предложение про iPhone.', '', 'Добар дан. Како сте?'];
  const items = plan(blocks);
  assert.equal(items.length, 4);
  for (const item of items) {
    assert.equal(blocks[item.block].slice(item.start, item.end).replace(/\s+/g, ' '), item.text);
  }
  assert.deepEqual(items[1].segments.map(s => s.lang), ['ru', 'en']);
  assert.deepEqual(items.slice(2).flatMap(i => i.segments.map(s => s.lang)), ['sr-Cyrl', 'sr-Cyrl']);
});
