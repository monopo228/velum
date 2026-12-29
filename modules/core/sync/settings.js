import '../shared/frame.js';
import {MIN_PASSWORD} from './crypto.js';
import {CLIENT, signIn} from './google.js';
import {choose, inspect, join, leave, settings as current, status, STATUS, sync} from './sync.js';

const $ = id => document.getElementById(id);
const TYPES = {folder: $t('Папка на компьютере'), webdav: 'WebDAV', google: $t('Google Диск')};
const NAMES = {tablo: [$t('Табло'), $t('Сайты, папки, порядок и логотипы')], bookmarks: [$t('Закладки'), ''],
  passwords: [$t('Пароли'), $t('Шифруются отдельным ключом внутри браузера. Из браузера в открытом виде не выходят')]};
const ERRORS = {
  network: $t('Нет связи с хранилищем. Velum попробует ещё раз сам.'),
  login: $t('Хранилище не пустило: проверьте логин и пароль приложения.'),
  access: $t('Нет доступа к папке. Отключите синхронизацию и выберите папку снова.'),
  missing: $t('Папка не найдена. Проверьте, подключён ли диск.'),
  empty: $t('В хранилище нет данных Velum. Возможно, выбрана другая папка или диск ещё не загрузился. На этом компьютере ничего не изменилось.'),
  other: $t('В этом хранилище данные другой синхронизации. На этом компьютере ничего не изменилось.'),
  full: $t('В хранилище закончилось место.'),
  server: $t('Хранилище ответило ошибкой. Velum попробует ещё раз сам.'),
  insecure: $t('Нужен адрес, который начинается с https://, иначе пароль уйдёт открыто.'),
  damaged: $t('Файл в хранилище повреждён. Velum его не использовал.'),
  newer: $t('Данные записаны более новой версией Velum. Обновите браузер.'),
  password: $t('Пароль не подошёл.'),
  recovery: $t('Ключ не подошёл. Проверьте, нет ли опечатки.'),
  weak: $t`Нужно не меньше ${MIN_PASSWORD} символов.`,
  cancelled: $t('Вход отменён.'),
  unknown: $t('Не получилось. Velum попробует ещё раз сам.'),
};
const say = error => {
  if (error) console.error(error);
  $('message').textContent = error ? ERRORS[error.code] ?? $t`Не получилось: ${error.message}` : '';
};
let storage, exists, folder;

for (const box of document.querySelectorAll('.categories')) {
  for (const [id, [title, about]] of Object.entries(NAMES)) {
    const label = document.createElement('label'), input = document.createElement('input'), text = document.createElement('div'), more = document.createElement('div');
    Object.assign(input, {type: 'checkbox', value: id, checked: id !== 'passwords'});
    input.disabled = id === 'passwords' && !chrome.velaPrivate?.exportPasswords;
    more.className = 'dim';
    more.textContent = about;
    text.append(title, more);
    label.append(input, text);
    box.append(label);
  }
}
const chosen = box => [...box.querySelectorAll('input:checked')].map(input => input.value);
const only = id => { for (const each of ['setup', 'secret', 'keyCard', 'connected']) $(each).hidden = each !== id; };

/** Runs an action of a button: no second press, errors in words. */
async function during(button, action) {
  say();
  button.disabled = true;
  try { await action(); } catch (error) { if (error.name !== 'AbortError') say(error); } finally { button.disabled = false; }
}

// ---------- 1. storage ----------

const type = () => document.querySelector('[name=type]:checked').value;
$('types').addEventListener('change', () => {
  for (const part of document.querySelectorAll('[data-type]')) part.hidden = part.dataset.type !== type();
});
if (!CLIENT.id) {
  $('googleOption').querySelector('input').disabled = true;
  $('googleText').textContent = $t('Вход прямо в Velum появится позже. Сейчас можно поставить программу Google Диск и выбрать её папку выше.');
}
$('pick').addEventListener('click', () => during($('pick'), async () => {
  folder = await showDirectoryPicker({id: 'velum-sync', mode: 'readwrite'});
  $('picked').textContent = folder.name;
}));
$('setup').addEventListener('submit', event => {
  event.preventDefault();
  during($('next'), async () => {
    if (type() === 'folder' && !folder) throw new Error($t('выберите папку'));
    storage = type() === 'folder' ? {type: 'folder', handle: folder}
        : type() === 'webdav' ? {type: 'webdav', url: $('url').value.trim(), user: $('user').value.trim(), password: $('appPassword').value}
        : await signIn();
    exists = await inspect(storage);
    $('secretTitle').textContent = exists ? $t('Пароль синхронизации') : $t('Придумайте пароль синхронизации');
    $('secretText').textContent = exists ? $t('В хранилище уже есть данные Velum. Введите пароль, который придумали на первом компьютере.')
        : $t`Им шифруются данные, и он понадобится на каждом новом компьютере. Не меньше ${MIN_PASSWORD} символов, лучше несколько случайных слов. Не берите пароль от почты или диска.`;
    $('repeatRow').hidden = exists;
    $('recoveryLink').hidden = !exists;
    $('recoveryRow').hidden = true;
    only('secret');
    $('password').focus();
  });
});

// ---------- 2. password ----------

$('device').value = $t`Компьютер (${navigator.userAgentData?.platform ?? 'Windows'})`;
$('useRecovery').addEventListener('click', () => { $('recoveryRow').hidden = false; $('recoveryLink').hidden = true; $('recovery').focus(); });
$('back').addEventListener('click', () => { say(); only('setup'); });
$('secret').addEventListener('submit', event => {
  event.preventDefault();
  during($('connect'), async () => {
    if (!exists && $('password').value !== $('repeat').value) throw new Error($t('пароли не совпадают'));
    const key = await join(storage, {password: $('password').value, recovery: exists ? $('recovery').value.trim() : '',
      categories: chosen($('secret')), device: $('device').value.trim() || $t('Компьютер')});
    for (const id of ['password', 'repeat', 'recovery', 'appPassword']) $(id).value = '';
    sync();
    if (!key) { await show(); return; }
    $('key').textContent = key.replaceAll('-', ' ');
    only('keyCard');
  });
});
$('save').addEventListener('click', () => {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([$t`Резервный ключ синхронизации Velum\r\n\r\n${$('key').textContent}\r\n\r\nКто знает этот ключ и попадёт в ваше хранилище, прочитает закладки и пароли.\r\n`], {type: 'text/plain'}));
  link.download = $t('Velum, резервный ключ.txt');
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
});
$('saved').addEventListener('click', () => { $('key').textContent = ''; show(); });

// ---------- 3. working ----------

const when = time => new Date(time).toLocaleString($t.language, {day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit'});
function showStatus({state, at, code, problems = [], text}) {
  const problem = problems[0];
  const mass = problems.find(each => each.code === 'mass-delete');
  $('status').textContent = state === 'running' || state === 'waiting' ? $t('Синхронизирую…')
      : state === 'ok' ? $t`Всё синхронизировано ${when(at)}.`
      : mass ? $t`${NAMES[mass.category][0]}: с прошлого раза пропало ${mass.count}. Если вы их не удаляли, ничего не нажимайте.`
      : `${problem ? `${NAMES[problem.category][0]}: ` : ''}${ERRORS[code] ?? ERRORS.unknown}`;
  $('status').title = text ?? problem?.text ?? '';
  $('status').classList.toggle('error', state === 'error');
  $('allow').hidden = !mass;
  if (mass) $('allow').textContent = $t('Я удалил их сам, удалить везде');
}
async function show() {
  const config = await current();
  if (!config) { only('setup'); return; }
  only('connected');
  showStatus(await status());
  $('where').textContent = `${TYPES[config.type]}, «${config.device.name}»`;
  for (const input of $('connected').querySelectorAll('.categories input')) input.checked = config.categories.includes(input.value);
  const others = Object.values(config.devices);
  $('devices').textContent = others.length ? others.map(({name, at}) => $t`${name}, последние изменения ${when(at)}`).join('; ') : $t('Других устройств пока нет.');
}
$('now').addEventListener('click', () => during($('now'), () => sync()));
$('allow').addEventListener('click', () => during($('allow'), () => sync({allowMassDelete: true})));
$('leave').addEventListener('click', () => during($('leave'), async () => {
  if (!confirm($t('Отключить синхронизацию? Табло, закладки и пароли останутся и здесь, и в хранилище.'))) return;
  await leave();
  await show();
}));
$('connected').querySelector('.categories').addEventListener('change', async () => { await choose(chosen($('connected'))); sync(); });
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes[STATUS]?.newValue && !$('connected').hidden) show();
});
show();
