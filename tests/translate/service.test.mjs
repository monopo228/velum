import test from 'node:test';
import assert from 'node:assert/strict';
import {Service, splitText} from '../../modules/core/translate/service.js';
import {pack, unpack} from '../../modules/core/translate/markup.js';
import {PROVIDERS} from '../../modules/core/translate/providers/index.js';

const fake = (id, many, extra = {}) => ({id, name: id, html: true, maxChars: 100, many, ...extra});
const upper = async ({texts}) => texts.map(text => ({text: text.toUpperCase().replace(/<(\/?)A( I=\d+)?>/g, m => m.toLowerCase()), from: 'en'}));
function service(providers, config = {}, extra = {}) {
  return new Service({byId: id => providers.find(p => p.id === id),
    config: async () => ({provider: 'a', fallback: '', target: 'ru', secondary: 'en', ...config}), ...extra});
}

test('cache and shared in-flight request', async () => {
  let calls = 0;
  const s = service([fake('a', async q => { calls++; return upper(q); })]);
  const [first, second] = await Promise.all([s.translate({text: 'hello there'}), s.translate({text: ' hello there '})]);
  assert.equal(first, second);
  assert.equal((await s.translate({text: 'hello there'})).text, 'HELLO THERE');
  assert.equal(calls, 1);
});

test('text already in the target language goes to the secondary one', async () => {
  const s = service([fake('a', upper)]);
  assert.equal((await s.translate({text: 'Сегодня хорошая погода'})).to, 'en');
  assert.equal((await s.translate({text: 'The weather is nice'})).to, 'ru');
  assert.equal(await service([], {target: 'sr-Cyrl'}).targetFor('Danas je lep dan'), 'en');
});

test('no fallback without permission, fallback when configured', async () => {
  const seen = [];
  const providers = [fake('a', async () => { seen.push('a'); throw new Error('down'); }),
    fake('b', async q => { seen.push('b'); return upper(q); })];
  await assert.rejects(service(providers).translate({text: 'x y'}), /a: down/);
  assert.deepEqual(seen, ['a']);
  assert.equal((await service(providers, {fallback: 'b'}).translate({text: 'x y'})).provider, 'b');
});

test('time limit, back-off after a limit answer, missing key', async () => {
  const slow = fake('a', ({signal}) => new Promise((_, reject) =>
    signal.addEventListener('abort', () => reject(signal.reason))));
  await assert.rejects(service([slow], {}, {timeout: 20}).translate({text: 'x y'}), /не ответил вовремя/);

  let calls = 0, clock = 0;
  const limited = fake('a', async () => { calls++; throw Object.assign(new Error('429'), {retryAfter: 60}); });
  const s = service([limited], {}, {now: () => clock});
  await assert.rejects(s.translate({text: 'x y'}));
  await assert.rejects(s.translate({text: 'x y'}), /ограничил/);
  assert.equal(calls, 1);
  clock = 61000;
  await assert.rejects(s.translate({text: 'x y'}), /429/);
  assert.equal(calls, 2);

  await assert.rejects(service([fake('a', upper, {needsKey: true})]).translate({text: 'x'}), /ключ/);
});

test('abort rejects the caller only', async () => {
  const s = service([fake('a', upper)]);
  await assert.rejects(s.translate({text: 'x y', signal: AbortSignal.abort()}), {name: 'AbortError'});
});

test('Serbian script is fixed locally', async () => {
  const s = service([fake('a', async ({texts}) => texts.map(() => ({text: 'Добро јутро', from: 'en'})))]);
  assert.equal((await s.translate({text: 'Good morning', to: 'sr-Latn'})).text, 'Dobro jutro');
  assert.equal((await s.translate({text: 'Good morning', to: 'sr-Cyrl'})).text, 'Добро јутро');
});

test('long text is split and joined with its white space', async () => {
  const s = service([fake('a', async q => {
    assert.ok(q.texts.every(t => t.length <= 100));
    return upper(q);
  })]);
  const text = Array.from({length: 30}, (_, i) => `sentence number ${i}.${i % 5 ? ' ' : '\n\n'}`).join('').trim();
  assert.equal((await s.translate({text})).text, text.toUpperCase());
  assert.ok(splitText('a'.repeat(250), 100).length === 3);
});

test('markup: inline structure survives', () => {
  const parts = ['\n  Click ', 'the red & green button', ' to ', 'open', ' the door.  '];
  assert.equal(pack(parts), '<a i=0>Click</a> <a i=1>the red &amp; green button</a> <a i=2>to</a> <a i=3>open</a> <a i=4>the door.</a>');
  const back = unpack('<a i=0>Нажмите</a> <a i="1">красную &amp; зелёную кнопку</a> <a i=2>, чтобы</a> <a i=3>открыть</a> <a i=4>дверь.</a>', parts);
  assert.deepEqual(back, ['\n  Нажмите ', 'красную & зелёную кнопку', ', чтобы ', 'открыть', ' дверь.  ']);
  assert.deepEqual(unpack('Просто <b>текст</b> &lt;3', ['Just text ']), ['Просто текст <3 ']);
  assert.deepEqual(unpack('без тегов', ['a ', 'b']), ['без тегов', '']);
  assert.equal(unpack('', ['a ', 'b']), null);
});

test('page blocks: shape kept, target language and numbers skipped', async () => {
  const s = service([fake('a', upper)]);
  const result = await s.translateBlocks({to: 'ru', blocks: [['Hello ', 'big', ' world'], ['Уже по-русски, это не нужно'], ['12 345'], ['Bye']]});
  assert.deepEqual(result, [['HELLO ', 'BIG', ' WORLD'], null, null, ['BYE']]);
  const noHtml = service([fake('a', upper, {html: false})]);
  assert.deepEqual(await noHtml.translateBlocks({to: 'ru', blocks: [['Hello ', 'big', ' world']]}), [['HELLO ', 'BIG', ' WORLD']]);
});

test('page blocks: a short word takes the language of the text around it', async () => {
  const seen = {};
  const s = service([fake('a', async q => { for (const text of q.texts) seen[text] = q.from; return upper(q); })]);
  const long = ['Београд је главни и највећи град Србије, лежи на ушћу Саве у Дунав.'];
  const [, short] = await s.translateBlocks({to: 'ru', blocks: [long, ['Назив']]});
  assert.deepEqual(short, ['НАЗИВ']);
  assert.equal(seen['<a i=0>Назив</a>'] ?? seen['Назив'], 'sr-Cyrl');
  assert.deepEqual(await s.translateBlocks({to: 'ru', blocks: [['Название'], ['Сегодня хорошая погода, пойдём гулять по старому городу.']]}), [null, null]);
});

test('every provider satisfies the interface', () => {
  for (const p of PROVIDERS) {
    assert.ok(p.id && p.name && p.note && p.maxChars > 0 && typeof p.html === 'boolean', p.id);
    assert.equal(typeof p.translate, 'function');
  }
});
