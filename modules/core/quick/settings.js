import '../shared/frame.js';
import {fromFile, fromSite} from './icon.js';
import {PRESETS} from './presets.js';

const $ = id => document.getElementById(id);
const api = chrome.velaPrivate;
let state;

for (const [id, {title}] of Object.entries(PRESETS)) $('site').append(new Option(title, id));
$('site').append(new Option($t('Другой сайт'), 'custom'));

async function show() {
  state = await api.getQuickButton();
  const preset = Object.keys(PRESETS).find(id => PRESETS[id].url === state.url);
  const own = state.iconUrl === state.url;
  $('visible').checked = state.visible;
  $('site').value = preset ?? 'custom';
  $('custom').hidden = Boolean(preset);
  $('url').value = state.url;
  $('title').value = own ? state.title : '';
  $('icon').hidden = !(own && state.png);
  if (own && state.png) $('icon').src = `data:image/png;base64,${state.png}`;
}

async function run(text, action) {
  $('status').textContent = text;
  try {
    await action();
    $('status').textContent = '';
  } catch (error) {
    $('status').textContent = error.message;
  }
  await show();
}

const iconOf = ({url, icon}) => icon ? fetch(icon).then(r => r.blob()).then(fromFile) : fromSite(url);

// The address is saved even when the site has no usable icon.
async function open(site) {
  await api.setQuickButton({url: site.url, title: site.title});
  await api.setQuickButton({url: site.url, title: site.title, png: await iconOf(site)});
}

$('visible').addEventListener('change', () => api.setQuickButton({visible: $('visible').checked}));
$('site').addEventListener('change', () => {
  const preset = PRESETS[$('site').value];
  if (preset) return run($t('Загрузка значка…'), () => open(preset));
  $('custom').hidden = false;
  $('url').value = $('title').value = '';
  $('url').focus();
});
$('custom').addEventListener('submit', event => {
  event.preventDefault();
  const url = new URL($('url').value);
  run($t('Загрузка значка…'), () => open({url: url.href, title: $('title').value.trim() || url.hostname.replace(/^www\./, '')}));
});
const setIcon = async png => api.setQuickButton({url: state.url,
  title: (state.iconUrl === state.url && state.title) || new URL(state.url).hostname, png});
$('auto').addEventListener('click', () => run($t('Загрузка значка…'), async () =>
  setIcon(await iconOf(Object.values(PRESETS).find(p => p.url === state.url) ?? {url: state.url}))));
$('replace').addEventListener('click', () => $('file').click());
$('file').addEventListener('change', () => {
  const [file] = $('file').files;
  $('file').value = '';
  if (file) run('', async () => setIcon(await fromFile(file)));
});
await show();
