// The voice after the setup window, with the parts of the browser replaced.
import {test} from 'node:test';
import assert from 'node:assert/strict';

const local = {};
const alarms = new Set();
const sent = [];
let version = '', reply = {ok: true}, present = new Set();
globalThis.chrome = {
  storage: {local: {
    get: async key => ({[key]: local[key]}),
    set: async values => { Object.assign(local, structuredClone(values)); },
  }, onChanged: {addListener() {}}},
  runtime: {getContexts: async () => [{}], sendMessage: async message => { sent.push(message.type); return reply; }},
  alarms: {create: async name => { alarms.add(name); }, clear: async name => alarms.delete(name)},
  velaPrivate: {getAcceptedTerms: async () => version},
};
globalThis.caches = {has: async () => true, open: async () => ({match: async key => present.has(key)})};
const {run} = await import('../../modules/core/speech/setup.js');
const speech = () => local['settings.speech'];

test('without accepted terms nothing is downloaded', async () => {
  await run();
  assert.deepEqual([sent, speech(), alarms.size], [[], undefined, 0]);
});
test('a failed download is tried again and does not switch the voice on', async () => {
  version = '2026-12-29';
  reply = {ok: false, error: 'offline'};
  await run();
  assert.deepEqual(sent, ['install']);
  assert.deepEqual(speech(), {neuralAccepted: true});
  assert.equal(alarms.size, 1);
});
test('the voice is on as soon as it is here', async () => {
  reply = {ok: true};
  await run();
  assert.deepEqual(speech(), {neuralAccepted: true, engine: 'neural', acceptedTerms: version});
  assert.equal(alarms.size, 0);
});
test('a later choice of the user stays', async () => {
  local['settings.speech'] = {...speech(), engine: 'system', neuralAccepted: false};
  sent.length = 0;
  await run();
  assert.deepEqual([sent, speech().engine, speech().neuralAccepted], [[], 'system', false]);
});
