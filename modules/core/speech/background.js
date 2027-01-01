// Reading aloud: owns the queue, the voices and the menu entries. The page part
// (content.js) only collects text, highlights it and shows the player.
import '../shared/t.js';
import {handle} from '../shared/messages.js';
import * as settings from '../shared/settings.js';
import {NeuralBackend} from './backends/neural.js';
import {SystemBackend, chooseVoice, listVoices} from './backends/system.js';
import {DEFAULTS, clampRate, neuralVoice} from './defaults.js';
import {VOICES as NEURAL_VOICES} from './neural/files.js';
import {plan} from './segment.js';
import {Reader} from './reader.js';
import * as setup from './setup.js';

const STATE_KEY = 'speech.queue';
const MENU = [
  {id: 'vela-speech-selection', title: $t('Озвучить выделенное'), contexts: ['selection']},
  {id: 'vela-speech-article', title: $t('Озвучить статью'), contexts: ['page']},
];

let options = DEFAULTS;
let source = null;       // {tabId, frameId}: where the text came from.
let keepAlive;
let notice = '';
const system = new SystemBackend(() => options);
const neural = new NeuralBackend(() => options, system);
const reader = new Reader(system, changed, failed);

// Everything asynchronous waits for the state left by the previous life of the
// service worker.
const ready = (async () => {
  const [stored, saved] = await Promise.all([
    settings.load('speech', DEFAULTS), chrome.storage.session.get(STATE_KEY)]);
  options = stored;
  const state = saved[STATE_KEY];
  if (state && reader.status === 'idle') {
    source = state.source;
    selectBackend();
    // Whatever was playing went silent together with the worker.
    reader.restore({...state, status: 'paused'});
  }
})();

const selectBackend = () => {
  reader.backend = options.engine === 'neural' && options.neuralAccepted ? neural : system;
};

export function init() {
  setup.init();
  handle('speech', {
    speakText: (message, sender) => speakText({tabId: sender.tab?.id, ...message}),
    speakSelection: (message, sender) => readTab(message.tabId ?? sender.tab?.id, 'selection', message.frameId ?? sender.frameId),
    speakArticle: (message, sender) => readTab(message.tabId ?? sender.tab?.id, 'article'),
    control: ({command, value}) => control(command, value),
    state: async () => { await ready; return snapshot(); },
    voices: async () => (await listVoices()).filter(voice => !voice.remote)
        .map(({voiceName, lang}) => ({voiceName, lang})),
    openSettings: () => chrome.tabs.create({url: 'chrome://settings/pages?vela=speech'}).then(() => null),
  });
  settings.onChange('speech', value => {
    const previous = options;
    options = {...DEFAULTS, ...value};
    const voiceChanged = ['engine', 'neuralAccepted', 'volume'].some(k => previous[k] !== options[k]) ||
        ['voices', 'neuralVoices'].some(k => JSON.stringify(previous[k]) !== JSON.stringify(options[k]));
    if (voiceChanged && reader.status !== 'idle') {
      selectBackend();
      reader.restart();  // Aborting reaches the old backend through the signal.
    }
    reader.setRate(clampRate(options.rate));
  });
  for (const item of MENU) {
    chrome.contextMenus.create(item, () => void chrome.runtime.lastError);  // Exists after a restart.
  }
  chrome.contextMenus.onClicked.addListener((info, tab) => {
    if (info.menuItemId === 'vela-speech-selection') fromMenu(tab?.id, 'selection', info.frameId, info.selectionText);
    if (info.menuItemId === 'vela-speech-article') fromMenu(tab?.id, 'article');
  });
  chrome.tabs.onRemoved.addListener(async tabId => {
    await ready;
    if (source?.tabId === tabId) reader.stop();
  });
  chrome.tabs.onUpdated.addListener(async (tabId, change) => {
    if (change.status !== 'complete') return;
    await ready;
    // The page was reloaded or left: keep reading, offer the player again.
    if (source?.tabId === tabId && reader.status !== 'idle') showPlayer(tabId, 0).then(notify, () => {});
  });
}

export async function speakText({text, lang, tabId}) {
  await ready;
  const blocks = String(text ?? '').split(/\n+/);
  await begin(blocks, lang, tabId === undefined ? null : {tabId, frameId: -1});
  return snapshot();
}

const fromMenu = (tabId, ...rest) => readTab(tabId, ...rest).catch(error =>
  chrome.tabs.sendMessage(tabId, {target: 'speech-ui', type: 'toast', text: error.message}, {frameId: 0}).catch(() => {}));

async function readTab(tabId, mode, frameId = 0, fallbackText = '') {
  await ready;
  let collected;
  try {
    if (tabId === undefined || tabId < 0) throw new Error($t('Нет вкладки'));
    const target = {tabId, frameIds: [frameId]};
    if (mode === 'article') {
      await chrome.scripting.executeScript({target, files: ['speech/vendor/readability/Readability.js']});
    }
    await chrome.scripting.executeScript({target, files: ['shared/t.js', 'shared/glass.js', 'speech/content.js']});
    const [{result}] = await chrome.scripting.executeScript(
        {target, func: how => globalThis.velaSpeech.collect(how), args: [mode]});
    collected = result;
  } catch {
    // Built-in pages and the PDF viewer do not accept scripts.
  }
  const blocks = collected?.blocks?.length ? collected.blocks : fallbackText.split(/\n+/).filter(Boolean);
  if (!blocks.length) throw new Error(mode === 'article' ? $t('На странице не найден текст статьи') : $t('Нет выделенного текста'));
  await begin(blocks, collected?.lang, {tabId, frameId: collected?.blocks?.length ? frameId : -1});
  return snapshot();
}

async function begin(blocks, lang, from) {
  const items = plan(blocks, lang || undefined);
  if (!items.length) throw new Error($t('Нет текста для чтения'));
  notice = '';
  source = from;
  selectBackend();
  if (from) {
    try {
      if (from.frameId >= 0) {
        await tell(from.frameId, {type: 'ranges',
          items: items.map(({block, start, end}) => ({block, start, end}))});
      }
      await showPlayer(from.tabId, 0);
    } catch {
      await chrome.windows.create({url: chrome.runtime.getURL('speech/player.html'),
        type: 'popup', width: 460, height: 130, focused: false}).catch(() => {});
    }
  }
  reader.start(items, {rate: clampRate(options.rate)});
}

const showPlayer = async (tabId, frameId) => {
  await chrome.scripting.executeScript({target: {tabId, frameIds: [frameId]}, files: ['shared/t.js', 'shared/glass.js', 'speech/content.js']});
  await chrome.tabs.sendMessage(tabId, {target: 'speech-ui', type: 'player'}, {frameId});
};

const tell = (frameId, message) =>
  chrome.tabs.sendMessage(source.tabId, {target: 'speech-ui', ...message}, {frameId});

async function control(command, value) {
  await ready;
  switch (command) {
    case 'toggle': reader.toggle(); break;
    case 'pause': reader.pause(); break;
    case 'resume': reader.resume(); break;
    case 'next': reader.next(); break;
    case 'previous': reader.previous(); break;
    case 'seek': reader.seek(value); break;
    case 'stop': reader.stop(); break;
    case 'rate':
      reader.setRate(clampRate(value));
      await settings.save('speech', {rate: clampRate(value)});
      break;
    case 'voice':
      if (value.engine === 'neural') await settings.save('speech', {neuralVoices: {...options.neuralVoices, [value.lang]: value.name}});
      else await settings.save('speech', {voices: {...options.voices, [value.lang]: value.name}});
      break;
    default: throw new Error(`unknown command ${command}`);
  }
  return snapshot();
}

function snapshot() {
  const item = reader.items[reader.index];
  return {
    status: reader.status, index: reader.index, count: reader.items.length, rate: reader.rate,
    text: item?.text ?? '', lang: item?.segments[reader.segment]?.lang ?? item?.segments[0]?.lang ?? '',
    engine: reader.backend === neural ? 'neural' : 'system',
    follow: options.follow, notice,
    // The good voice waits for the user to accept its terms.
    offer: !options.neuralAccepted,
  };
}

async function notify() {
  const state = snapshot();
  if (state.status !== 'idle') state.choices = await voiceChoices(state);
  const message = {target: 'speech-ui', type: 'state', state};
  chrome.runtime.sendMessage(message).catch(() => {});  // The separate player window, if any.
  if (source) chrome.tabs.sendMessage(source.tabId, message).catch(() => {});
}

async function voiceChoices({engine, lang}) {
  if (engine === 'neural') {
    return {selected: neuralVoice(options, lang), engine, lang: (lang || 'en').split('-')[0], list: NEURAL_VOICES.map(name => ({name,
      label: `${name[0] === 'F' ? $t('Женский') : $t('Мужской')} ${name[1]}`}))};
  }
  const voices = await listVoices();
  const {voice} = chooseVoice(voices, lang, options.voices);
  const code = voice?.lang?.split('-')[0] ?? lang.split('-')[0];
  return {selected: voice?.voiceName ?? '', engine, lang: code,
    list: voices.filter(v => !v.remote && v.lang?.startsWith(code))
        .map(v => ({name: v.voiceName, label: v.voiceName.replace(/^Microsoft | - .*$/g, '')}))};
}

function changed() {
  const playing = reader.status === 'playing';
  if (playing && !keepAlive) {
    // An extension API call resets the 30 s idle limit of the service worker,
    // which would otherwise cut a long sentence short.
    keepAlive = setInterval(() => chrome.runtime.getPlatformInfo(), 20000);
  } else if (!playing) {
    clearInterval(keepAlive);
    keepAlive = undefined;
  }
  // storage.session stays in memory: the text never reaches the disk.
  if (reader.status === 'idle') chrome.storage.session.remove(STATE_KEY);
  else {
    const {items, index, segment, rate} = reader;
    chrome.storage.session.set({[STATE_KEY]: {items, index, segment, rate, source}}).catch(() => {});
  }
  notify();
}

function failed(error) {
  if (reader.backend !== neural) {
    notice = error.message === 'interrupted' ? '' : error.message;
    return false;
  }
  notice = $t('Живой голос недоступен, читает голос Windows');
  reader.backend = system;
  notify();
  return true;
}
