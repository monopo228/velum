import test from 'node:test';
import assert from 'node:assert/strict';
import {Reader} from '../../modules/core/speech/reader.js';
import {chooseVoice, respellForRussian} from '../../modules/core/speech/backends/system.js';

const tick = () => new Promise(resolve => setTimeout(resolve, 0));
const items = [
  {segments: [{text: 'a1', lang: 'ru'}, {text: 'a2', lang: 'en'}]},
  {segments: [{text: 'b1', lang: 'ru'}]},
  {segments: [{text: 'c1', lang: 'ru'}]},
];

class FakeBackend {
  log = [];
  live = false;
  speak(segment, {rate, signal}) {
    this.log.push(`${segment.text}@${rate}`);
    return new Promise((resolve, reject) => {
      const abort = () => { this.log.push('abort'); reject(signal.reason); };
      this.end = async () => { signal.removeEventListener('abort', abort); resolve(); await tick(); };
      this.fail = async error => { reject(error); await tick(); };
      signal.addEventListener('abort', abort);
    });
  }
  prepare(segments) { this.prepared = segments.map(s => s.text); }
  pause() { this.log.push('pause'); }
  resume() { this.log.push('resume'); }
  setRate() { return this.live; }
}
const make = onError => {
  const backend = new FakeBackend(), states = [];
  const reader = new Reader(backend, r => states.push(`${r.status}:${r.index}`), onError);
  return {backend, reader, states};
};

test('reads every segment in order and prepares what follows', async () => {
  const {backend, reader, states} = make();
  reader.start(items);
  assert.deepEqual(backend.prepared, ['a2', 'b1']);
  for (let i = 0; i < 4; i++) await backend.end();
  assert.deepEqual(backend.log, ['a1@1', 'a2@1', 'b1@1', 'c1@1']);
  assert.deepEqual(states, ['playing:0', 'playing:1', 'playing:2', 'idle:0']);
});

test('pause and resume keep the position', async () => {
  const {backend, reader} = make();
  reader.start(items);
  reader.pause();
  reader.resume();
  assert.deepEqual(backend.log, ['a1@1', 'pause', 'resume']);
});

test('moving while paused stays paused, then starts from the new sentence', async () => {
  const {backend, reader} = make();
  reader.start(items);
  reader.pause();
  reader.next();
  await tick();
  assert.equal(reader.status, 'paused');
  assert.equal(reader.index, 1);
  reader.resume();
  assert.equal(backend.log.at(-1), 'b1@1');
});

test('previous, bounds, next after the last sentence stops', async () => {
  const {backend, reader} = make();
  reader.start(items, {index: 1});
  reader.previous();
  reader.previous();
  await tick();
  assert.equal(reader.index, 0);
  assert.equal(backend.log.at(-1), 'a1@1');
  reader.seek(99);
  assert.equal(reader.index, 2);
  reader.next();
  assert.equal(reader.status, 'idle');
});

test('late end of a cancelled sentence does not move the queue', async () => {
  const {backend, reader} = make();
  reader.start(items);
  const staleEnd = backend.end;
  reader.next();
  await staleEnd();
  assert.equal(reader.index, 1);
});

test('speed: live when the backend can, otherwise the segment restarts', async () => {
  const {backend, reader} = make();
  reader.start(items);
  await backend.end();
  reader.setRate(2);
  await tick();
  assert.deepEqual(backend.log, ['a1@1', 'a2@1', 'abort', 'a2@2']);
  backend.live = true;
  reader.setRate(1.5);
  assert.equal(backend.log.length, 4);
});

test('restored queue continues after the worker was stopped', async () => {
  const {backend, reader} = make();
  reader.restore({items, index: 1, segment: 0, status: 'paused', rate: 1.25});
  reader.resume();
  assert.deepEqual(backend.log, ['b1@1.25']);
});

test('backend failure: retry with a fallback or stop', async () => {
  const first = make(() => true);
  first.reader.start(items);
  await first.backend.fail(new Error('gpu'));
  assert.deepEqual(first.backend.log.filter(x => x !== 'abort'), ['a1@1', 'a1@1']);
  const second = make(() => false);
  second.reader.start(items);
  await second.backend.fail(new Error('gpu'));
  assert.equal(second.reader.status, 'idle');
});

test('voice choice: preference, relatives, Russian stand-in for Serbian', () => {
  const voice = (voiceName, lang) => ({voiceName, lang, remote: false});
  const voices = [voice('Irina', 'ru-RU'), voice('Pavel', 'ru-RU'), voice('Zira', 'en-US')];
  assert.equal(chooseVoice(voices, 'ru').voice.voiceName, 'Irina');
  assert.equal(chooseVoice(voices, 'ru', {ru: 'Pavel'}).voice.voiceName, 'Pavel');
  assert.deepEqual(chooseVoice(voices, 'sr-Latn'), {voice: voices[0], respell: true});
  assert.equal(chooseVoice([...voices, voice('Matej', 'hr-HR')], 'sr-Cyrl').voice.voiceName, 'Matej');
  assert.equal(chooseVoice(voices, 'de').voice, undefined);
  assert.match(respellForRussian('Ljubav i Његош, ђак'), /^любав и нэгош|^любав и негош/);
  assert.doesNotMatch(respellForRussian('Њујорк, ћирилица, џеп, јагода, љуљашка, ђак'), /[ђјљњћџ]/);
});
