import '../shared/frame.js';

const api = chrome.velaPrivate, form = document.querySelector('fieldset');
const language = chrome.i18n.getUILanguage();
const names = new Intl.DisplayNames(language, {type: 'currency'});
const fill = (name, options) => document.querySelector(`[name=${name}]`).replaceChildren(...options.map(([value, text]) => new Option(text, value)));

async function show() {
  const state = await api.getSelectionOptions();
  const nameOf = code => names.of(code) === code ? code : `${code} — ${names.of(code)}`;
  // What people look for first is at the top, the rest by the alphabet.
  const often = [...new Set([state.usualCurrency, 'EUR', 'USD', 'GBP', 'CHF', 'RUB', 'RSD', 'TRY', 'CNY'])];
  const codes = [...often, ...state.currencies.filter(code => !often.includes(code)).sort()].map(code => [code, nameOf(code)]);
  fill('main', [['', `${$t('По стране')}: ${state.usualCurrency}`], ...codes]);
  for (const name of ['second', 'third']) fill(name, [['', $t('Автоматически')], ...codes]);
  fill('system', [['', `${$t('Как в Windows')}: ${state.usualMetric ? $t('метрические') : $t('американские')}`], ['metric', $t('Метрические')], ['imperial', $t('Американские')]]);
  fill('map', [['google', 'Google Maps'], ['osm', 'OpenStreetMap'], ['yandex', $t('Яндекс Карты')], ['bing', 'Bing Maps']]);
  for (const field of document.querySelectorAll('[name]')) {
    if (field.type === 'checkbox') field.checked = state[field.name];
    else if (field.tagName === 'SELECT') field.value = state[field.name];
  }
  form.disabled = !state.enabled;
}

document.addEventListener('change', async ({target}) => {
  await api.setSelectionOptions({[target.name]: target.type === 'checkbox' ? target.checked : target.value});
  if (target.name === 'enabled') form.disabled = !target.checked;
});
await show();
