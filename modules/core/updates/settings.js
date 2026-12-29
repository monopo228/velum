const $ = id => document.getElementById(id);
const api = chrome.velaPrivate;

const REASONS = {
  network: 'Не удалось связаться с GitHub. Проверьте интернет и попробуйте ещё раз.',
  signature: 'Подпись обновления не подошла, поэтому Velum его не установил. Попробуйте позже.',
  damaged: 'Файл обновления скачался с ошибкой. Попробуйте ещё раз.',
  disk: 'Не удалось сохранить обновление. Проверьте, есть ли место на диске.',
  install: 'Обновление скачано, но не установилось. Попробуйте ещё раз или скачайте установщик с GitHub.',
};
const when = time => new Date(time).toLocaleString('ru', {day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit'});
// The last part also counts builds of Velum, see tools/version.py.
const chromium = build => build.replace(/\d+$/, part => Math.floor(part / 100));

function text(state) {
  const next = `Velum ${state.newVersion}`;
  switch (state.stage) {
    case 'off': return 'Адрес для обновлений в этой сборке ещё не задан.';
    case 'checking': return 'Проверяю…';
    case 'available': return `Вышел ${next}.`;
    case 'downloading': return `Скачиваю ${next}: ${Math.floor(state.progress * 100)}%`;
    case 'installing': return `Устанавливаю ${next}…`;
    case 'ready': return `${next} установлен. Перезапустите браузер, чтобы перейти на него.`;
    case 'failed': return REASONS[state.reason] ?? 'Не удалось обновиться.';
    default: return state.checked > 0 ? `У вас последняя версия. Проверено ${when(state.checked)}.` : 'Обновления ещё не проверялись.';
  }
}

async function show() {
  const state = await api.getUpdateState();
  const busy = ['checking', 'downloading', 'installing'].includes(state.stage);
  $('status').textContent = text(state);
  $('notes').textContent = state.notes ?? '';
  $('progress').hidden = !['downloading', 'installing'].includes(state.stage);
  if (state.stage === 'downloading') $('progress').value = state.progress; else $('progress').removeAttribute('value');
  $('check').hidden = state.stage === 'ready';
  $('check').disabled = busy || state.stage === 'off';
  $('check').textContent = state.stage === 'available' && state.installable ? 'Установить' : 'Проверить обновления';
  $('restart').hidden = state.stage !== 'ready';
  $('page').hidden = !(state.page && (state.stage === 'failed' || state.stage === 'available' && !state.installable));
  if (state.page) $('page').href = state.page;
  $('automatic').checked = state.automatic;
  $('version').textContent = `Velum ${state.version}, на основе Chromium ${chromium(state.chromium)}`;
  setTimeout(show, busy ? 300 : 2000);
}

$('check').addEventListener('click', () => { $('check').disabled = true; api.checkForUpdate(); });
$('restart').addEventListener('click', () => api.restartBrowser());
$('automatic').addEventListener('change', () => api.setAutomaticUpdates($('automatic').checked));
if (api?.getUpdateState) show(); else $('status').textContent = 'Обновления работают только в самом Velum.';
