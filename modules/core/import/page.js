import '../shared/frame.js';
import {browsers, run} from './import.js';

const $ = id => document.getElementById(id);
const NAMES = {bookmarks: $t('закладки'), history: $t('история'), tiles: $t('Табло')};
const WORDS = {
  bookmarks: n => $t`закладок: ${n}`, history: n => $t`страниц истории: ${n}`, tiles: n => $t`плиток Табло: ${n}`,
};

// ---------- bookmarks, history, tiles ----------

let found = [];
const chosen = () => {
  const [browser, profile] = JSON.parse($('from').value);
  const one = found.find(each => each.browser === browser);
  return {one, profile: one.profiles.find(each => each.id === profile)};
};

function offer() {
  const {one, profile} = chosen();
  for (const name of Object.keys(NAMES)) {
    const box = $('form').elements[name];
    if (box.disabled && profile[name]) box.checked = true;
    box.disabled = !profile[name];
    if (box.disabled) box.checked = false;
  }
  $('tiles-name').textContent = one.browser === 'yandex' ? $t('Табло') : $t('Ссылки с новой вкладки');
  if (GUIDES[one.browser]) { $('guide').value = one.browser; steps(); }
}

$('from').addEventListener('change', offer);
$('form').addEventListener('submit', async event => {
  event.preventDefault();
  const {one, profile} = chosen();
  const what = Object.fromEntries(Object.keys(NAMES).map(name => [name, $('form').elements[name].checked]));
  if (!Object.values(what).some(Boolean)) { $('status').textContent = $t('Отметьте, что перенести.'); return; }
  $('go').disabled = true;
  $('progress').hidden = false;
  $('progress').removeAttribute('value');
  try {
    const result = await run(one.browser, profile.id, what, (name, done, total) => {
      $('status').textContent = $t`Переношу: ${NAMES[name]}${total ? $t`, ${done} из ${total}` : ''}…`;
      if (total) $('progress').value = done / total; else $('progress').removeAttribute('value');
    });
    const added = Object.keys(NAMES).filter(name => result[name]).map(name => WORDS[name](result[name]));
    const failed = result.failed.map(name => NAMES[name]);
    $('status').textContent = [
      added.length ? $t`Готово. Перенесено: ${added.join(', ')}.` : failed.length ? '' : $t('Нового не нашлось, всё уже здесь.'),
      failed.length ? $t`Не удалось перенести: ${failed.join(', ')}. Закройте ${one.name} и попробуйте ещё раз.` : '',
    ].filter(Boolean).join(' ');
  } catch (error) {
    console.warn('[import]', error.message);
    $('status').textContent = $t`Не удалось прочитать данные. Закройте ${one.name} и попробуйте ещё раз.`;
  }
  $('progress').hidden = true;
  $('go').disabled = false;
});

// ---------- passwords ----------

const FILE = $t('Сохраните файл, например на рабочий стол.');
// [name, address to open there, what to press]
const GUIDES = {
  yandex: [$t('Яндекс Браузер'), 'browser://passwords', $t('Откройте «Настройки», найдите экспорт паролей и подтвердите его паролем Windows или мастер-паролем.')],
  chrome: ['Google Chrome', 'chrome://password-manager/settings', $t('В строке «Экспорт паролей» нажмите «Скачать файл» и подтвердите паролем Windows.')],
  edge: ['Microsoft Edge', 'edge://settings/passwords', $t('Найдите меню «⋯» рядом с сохранёнными паролями, выберите экспорт и подтвердите паролем Windows.')],
  opera: ['Opera', 'opera://password-manager/settings', $t('В строке «Экспорт паролей» нажмите «Скачать файл» и подтвердите паролем Windows.')],
  brave: ['Brave', 'brave://password-manager/settings', $t('В строке «Экспорт паролей» нажмите «Скачать файл» и подтвердите паролем Windows.')],
  vivaldi: ['Vivaldi', 'chrome://password-manager/settings', $t('В строке «Экспорт паролей» нажмите «Скачать файл» и подтвердите паролем Windows.')],
  firefox: ['Firefox', 'about:logins', $t('Откройте меню «⋯» справа вверху и выберите экспорт паролей.')],
};
const item = (...content) => { const li = document.createElement('li'); li.append(...content); return li; };
function steps() {
  const [name, address, press] = GUIDES[$('guide').value];
  const code = document.createElement('code');
  code.textContent = address;
  $('steps').replaceChildren(
      item($t`Откройте ${name} и вставьте в адресную строку `, code),
      item(press), item(FILE),
      item($t('Вернитесь сюда, нажмите «Открыть пароли Velum», затем «Импорт паролей» и выберите этот файл.')),
      item($t('Проверьте вход на паре сайтов и удалите файл.')));
}
$('guide').append(...Object.entries(GUIDES).map(([id, [name]]) => new Option(name, id)));
$('guide').addEventListener('change', steps);
steps();
$('manager').addEventListener('click', () => chrome.tabs.create({url: 'chrome://password-manager/settings'}));

// A page may not follow links to chrome:, but tabs.create may.
document.addEventListener('click', event => {
  const link = event.target.closest('a[href^="chrome:"]');
  if (!link) return;
  event.preventDefault();
  chrome.tabs.create({url: link.href});
});

found = await browsers().catch(() => []);
$('none').hidden = found.length > 0;
$('form').hidden = !found.length;
if (found.length) {
  $('from').append(...found.flatMap(each => each.profiles.map(profile =>
      new Option(each.profiles.length > 1 ? `${each.name}: ${profile.name || profile.id}` : each.name, JSON.stringify([each.browser, profile.id])))));
  const wanted = new URLSearchParams(location.search).get('from');
  const index = [...$('from').options].findIndex(option => JSON.parse(option.value)[0] === wanted);
  if (index >= 0) $('from').selectedIndex = index;
  offer();
}
document.documentElement.dataset.ready = '';
