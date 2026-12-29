import * as settings from '../shared/settings.js';
import {call} from '../shared/messages.js';
import {DEFAULTS, RATES, neuralVoice} from './defaults.js';
import {LICENSE_URL, TOTAL_BYTES, VOICES} from './neural/files.js';
import * as store from './neural/store.js';

const $ = id => document.getElementById(id);
const save = patch => settings.save('speech', patch);
const megabytes = bytes => `${Math.round(bytes / 1e6)} МБ`;
const NAMES = {ru: 'Русский', en: 'Английский', sr: 'Сербский'};

let options = await settings.load('speech', DEFAULTS);
$('size').textContent = megabytes(TOTAL_BYTES);
$('license').href = LICENSE_URL;

const voices = await call('speech', 'voices');
const missing = [];
for (const [code, name] of Object.entries(NAMES)) {
  const list = voices.filter(voice => voice.lang?.toLowerCase().startsWith(code));
  if (!list.length) {
    missing.push(name.toLowerCase());
    continue;
  }
  const label = $('voices').appendChild(document.createElement('label'));
  label.append(name);
  const select = label.appendChild(document.createElement('select'));
  select.append(...list.map(({voiceName}) => new Option(voiceName, voiceName)));
  select.value = options.voices[code] ?? list[0].voiceName;
  select.addEventListener('change', async () => {
    options.voices = {...options.voices, [code]: select.value};
    await save({voices: options.voices});
  });
}
$('missing').textContent = missing.length ?
  `В Windows нет голоса: ${missing.join(', ')}. Такой текст прочитает другой голос, с акцентом. ` +
  'Голоса добавляются в параметрах Windows: «Время и язык» → «Речь».' : '';

$('rate').append(...RATES.map(rate => new Option(`${String(rate).replace('.', ',')}×`, rate)));
$('rate').value = options.rate;
$('rate').addEventListener('change', () => save({rate: Number($('rate').value)}));
$('volume').value = options.volume;
$('volume').addEventListener('change', () => save({volume: Number($('volume').value)}));
$('follow').checked = options.follow;
$('follow').addEventListener('change', () => save({follow: $('follow').checked}));

for (const [code, name] of Object.entries(NAMES)) {
  const label = $('neuralVoices').appendChild(document.createElement('label'));
  label.append(name);
  const select = label.appendChild(document.createElement('select'));
  select.append(...VOICES.map(voice =>
    new Option(`${voice[0] === 'F' ? 'Женский' : 'Мужской'} ${voice[1]}`, voice)));
  select.value = neuralVoice(options, code);
  select.addEventListener('change', () => {
    options.neuralVoices = {...options.neuralVoices, [code]: select.value};
    save({neuralVoices: options.neuralVoices});
  });
}
// Accepting the terms and having the model is all it takes to use the voice.
async function useNeural() {
  if (!options.neuralAccepted || !(await store.status()).installed) return;
  options.engine = 'neural';
  await save({engine: 'neural'});
}
$('accept').checked = options.neuralAccepted;
$('accept').addEventListener('change', async () => {
  options.neuralAccepted = $('accept').checked;
  await save({neuralAccepted: options.neuralAccepted});
  await useNeural();
  refresh();
});
$('neural').addEventListener('change', () => {
  options.engine = $('neural').checked ? 'neural' : 'system';
  save({engine: options.engine});
});

let download;
async function refresh() {
  const {installed, bytes} = await store.status();
  const usable = installed && options.neuralAccepted;
  $('install').disabled = installed || !options.neuralAccepted;
  $('install').textContent = download ? 'Остановить' : bytes && !installed ? 'Продолжить загрузку' : 'Загрузить';
  $('remove').disabled = !bytes || Boolean(download);
  $('neural').disabled = !usable;
  $('neural').checked = usable && options.engine === 'neural';
  if (installed) $('status').textContent = `Модель загружена, занимает ${megabytes(bytes)}.`;
}
$('install').addEventListener('click', async () => {
  if (download) return download.abort();
  download = new AbortController();
  $('progress').hidden = false;
  $('status').textContent = 'Загрузка. Не закрывайте эту вкладку.';
  refresh();
  try {
    await store.install({signal: download.signal, onProgress: (done, total) => {
      $('progress').max = total;
      $('progress').value = done;
    }});
    await useNeural();
  } catch (error) {
    $('status').textContent = error.name === 'AbortError' ? 'Загрузка остановлена.' : `Не удалось загрузить: ${error.message}`;
  }
  download = undefined;
  $('progress').hidden = true;
  refresh();
});
$('remove').addEventListener('click', async () => {
  options.engine = 'system';
  await save({engine: 'system'});
  await store.remove();
  $('status').textContent = 'Модель удалена.';
  refresh();
});
refresh();
