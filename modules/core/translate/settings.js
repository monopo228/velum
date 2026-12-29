import '../shared/frame.js';
import * as settings from '../shared/settings.js';
import {call} from '../shared/messages.js';
import {DEFAULTS, SECRETS} from './defaults.js';
import {LANGUAGES, languageName} from './languages.js';
import {PROVIDERS, byId} from './providers/index.js';
import {availability} from './providers/builtin.js';

const $ = id => document.getElementById(id);
const options = await settings.load('translate', DEFAULTS);
const keys = (await chrome.storage.local.get(SECRETS))[SECRETS] ?? {};
const save = patch => {
  Object.assign(options, patch);
  return settings.save('translate', patch);
};

for (const id of ['target', 'secondary']) {
  $(id).append(...Object.entries(LANGUAGES).map(([code, name]) => new Option(name, code)));
}
$('provider').append(...PROVIDERS.map(({id, name}) => new Option(name, id)));
$('fallback').append(new Option($t('Нет'), ''), ...PROVIDERS.map(({id, name}) => new Option(name, id)));
for (const id of ['target', 'secondary', 'provider', 'fallback', 'server']) {
  $(id).value = options[id];
  $(id).addEventListener('change', () => save({[id]: $(id).value.trim()}).then(render));
}
for (const id of ['hover', 'subtitles']) {
  $(id).checked = options[id];
  $(id).addEventListener('change', () => save({[id]: $(id).checked}));
}
$('never').value = options.never.join(', ');
$('never').addEventListener('change', () => save({never: $('never').value.toLowerCase().split(/[\s,;]+/)
    .map(host => host.replace(/^https?:\/\/|^www\.|\/.*$/g, '')).filter(Boolean)}));
function showAlways() {
  $('always').replaceChildren(...options.always.map(code => {
    const button = document.createElement('button');
    button.textContent = `${languageName(code)} ✕`;
    button.title = $t('Убрать');
    button.addEventListener('click', () => save({always: options.always.filter(each => each !== code)}).then(showAlways));
    return button;
  }));
  if (!options.always.length) $('always').textContent = $t('нет');
}
showAlways();
$('key').addEventListener('change', async () => {
  keys[options.provider] = $('key').value.trim();
  await chrome.storage.local.set({[SECRETS]: keys});
});

const pair = () => ({sourceLanguage: options.secondary, targetLanguage: options.target});
async function render() {
  const provider = byId(options.provider);
  $('note').textContent = provider.note;
  $('serverRow').hidden = !provider.needsServer;
  $('keyRow').hidden = !provider.needsKey && !provider.optionalKey;
  $('keyLabel').textContent = provider.optionalKey ?? $t('Ключ API');
  $('key').value = keys[provider.id] ?? '';
  $('status').textContent = '';
  $('load').hidden = provider.id !== 'builtin' ||
      !/^downloada?/.test(await availability(pair().sourceLanguage, pair().targetLanguage));
}

$('check').addEventListener('click', async () => {
  $('status').textContent = $t('Проверка…');
  const text = options.target === 'en' ? 'Доброе утро' : 'Good morning';
  try {
    const answer = await call('translate', 'translate', {text, to: options.target});
    $('status').textContent = `${text} → ${answer.text} (${byId(answer.provider).name})`;
  } catch (error) {
    $('status').textContent = error.message;
  }
});
// Creating a translator needs a click, which the service worker never has.
$('load').addEventListener('click', async () => {
  $('status').textContent = $t('Загрузка…');
  try {
    const {sourceLanguage: a, targetLanguage: b} = pair();
    await Translator.create({sourceLanguage: a, targetLanguage: b});
    await Translator.create({sourceLanguage: b, targetLanguage: a});
    $('status').textContent = $t('Готово');
    $('load').hidden = true;
  } catch (error) {
    $('status').textContent = $t`Не удалось загрузить: ${error.message}`;
  }
});
render();
