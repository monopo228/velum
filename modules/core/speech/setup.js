// The terms accepted in the setup window include the licence of the voice
// model. The voice is then downloaded and switched on without further questions.
import * as settings from '../shared/settings.js';
import {openOffscreen} from '../shared/offscreen.js';
import {DEFAULTS} from './defaults.js';
import * as store from './neural/store.js';

const ALARM = 'speech.setup';
let running;

export function init() {
  chrome.alarms.onAlarm.addListener(alarm => { if (alarm.name === ALARM) run(); });
  chrome.runtime.onStartup.addListener(run);
  chrome.runtime.onInstalled.addListener(run);
}

export function run() {
  running ??= setUp().catch(error => {
    console.warn('[vela] voice setup:', error.message);
  }).finally(() => { running = undefined; });
  return running;
}

async function setUp() {
  // Another profile of the same user starts with its own settings.
  const version = await chrome.velaPrivate?.getAcceptedTerms?.();
  if (!version) return;
  const options = await settings.load('speech', DEFAULTS);
  // Later choices of the user are not overruled.
  if (options.acceptedTerms === version) return;
  if (!options.neuralAccepted) await settings.save('speech', {neuralAccepted: true});
  if (!(await store.status()).installed) {
    // Goes on after a lost connection, a stopped worker and a closed browser:
    // finished files are kept, and a running download is only joined.
    chrome.alarms.create(ALARM, {periodInMinutes: 2});
    await openOffscreen();
    const reply = await chrome.runtime.sendMessage({target: 'speech-offscreen', type: 'install'});
    if (!reply?.ok) throw new Error(reply?.error ?? 'no answer');
  }
  await settings.save('speech', {engine: 'neural', acceptedTerms: version});
  await chrome.alarms.clear(ALARM);
}
