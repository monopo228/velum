// Viewer page: gets the bytes (URL, file picker, drag and drop), chooses a
// renderer and drives the toolbar.
import '../shared/t.js';
import {FORMATS, IMAGE_EXT, sniff, typeByMime, typeByName, mergeSettings} from './types.js';
import {el, releaseUrls} from './render/common.js';
import {sourceOf, fromDisposition, baseName} from './lib/source.js';
import {ENCODINGS} from './lib/encoding.js';
import {load as loadSettings, save as saveSettings} from '../shared/settings.js';

const $ = id => document.getElementById(id);
const content = $('content');
const LIMIT = 500e6, OFFICE_LIMIT = 200e6, PARSE_TIMEOUT = 60000;
let doc = null, view = null, zoom = 1, current = 0, generation = 0, worker = null, fetching = null;

// ---------- Source ----------

async function openUrl(url) {
  const id = begin($t('Загрузка…'));
  let name = $t('документ');
  try { name = baseName(decodeURIComponent(url.pathname)) || name; } catch {}
  setName(name);
  fetching = new AbortController();
  let r;
  try {
    r = await fetch(url.href.replace(/#.*$/s, ''), {credentials: 'include', signal: fetching.signal, cache: 'force-cache'});
  } catch {
    if (id === generation) problem($t('Не удалось загрузить документ'), url.protocol === 'file:'
      ? $t('Файл не найден или браузеру не разрешён доступ к локальным файлам. Откройте его кнопкой «Открыть».')
      : $t('Сервер недоступен или соединение прервано.'), url);
    return;
  }
  name = baseName(fromDisposition(r.headers.get('content-disposition'))) || name;
  const mime = r.headers.get('content-type') ?? '';
  if (!r.ok) return problem($t`Сервер ответил ошибкой ${r.status}`, $t('Ссылка могла быть одноразовой или требовать повторного входа на сайт.'), url);
  if (/^text\/html/i.test(mime) && !typeByName(name)) return problem($t('Сервер прислал веб-страницу вместо документа'), $t('Ссылка могла быть одноразовой или требовать входа на сайт.'), url);
  const total = +r.headers.get('content-length') || 0, parts = [];
  let size = 0;
  try {
    for await (const chunk of r.body) {
      parts.push(chunk); size += chunk.length;
      if (size > LIMIT) { fetching.abort(); return problem($t('Файл слишком большой для просмотра'), $t('Предел составляет 500 МБ. Скачайте файл и откройте его в приложении.'), url); }
      if (total && id === generation) busy($t`Загрузка… ${Math.min(100, Math.round(size / total * 100))}%`);
    }
  } catch {
    if (id === generation) problem($t('Загрузка прервана'), $t('Соединение закрылось раньше, чем файл был получен.'), url);
    return;
  }
  if (id !== generation) return;
  await openBytes({bytes: new Uint8Array(await new Blob(parts).arrayBuffer()), name, mime, url, id});
}

async function openFile(file) {
  const id = begin($t('Чтение файла…'));
  if (file.size > LIMIT) return problem($t('Файл слишком большой для просмотра'), $t('Предел составляет 500 МБ.'));
  history.replaceState(null, '', location.pathname);
  try { await openBytes({bytes: new Uint8Array(await file.arrayBuffer()), name: file.name, mime: file.type, id}); }
  catch { problem($t('Не удалось прочитать файл'), ''); }
}

// ---------- Opening ----------

function begin(message) {
  generation++;
  fetching?.abort(); worker?.terminate(); worker = null;
  view?.destroy?.(); view = null; doc = null; current = 0;
  releaseUrls();
  document.adoptedStyleSheets = [];
  content.className = ''; content.scrollTo(0, 0);
  for (const id of ['toc', 'toc-toggle', 'pager', 'zoomer', 'encoding', 'ocr', 'native', 'print', 'save', 'tabs', 'notice']) $(id).hidden = true;
  $('toc-toggle').ariaExpanded = 'false';
  busy(message);
  return generation;
}
const busy = message => content.replaceChildren(el('p', {class: 'busy', role: 'status'}, message));

function problem(title, text, url) {
  const actions = el('div', {class: 'actions'});
  if (url && /^https?:/.test(url.protocol)) {
    actions.append(el('button', {onclick: () => openUrl(url)}, $t('Повторить')),
        el('button', {onclick: () => chrome.downloads.download({url: url.href})}, $t('Скачать оригинал')));
  }
  content.replaceChildren(el('div', {class: 'problem', role: 'alert'}, el('h1', {}, title), el('p', {}, text), actions));
  document.documentElement.dataset.state = 'error';
}

function setName(name) { $('name').textContent = name; $('name').title = name; document.title = name; }

function parse(bytes, hint, encoding) {
  return new Promise((ok, bad) => {
    worker?.terminate();
    const w = worker = new Worker('worker.js', {type: 'module', name: $t.language});
    const done = f => v => { clearTimeout(timer); w.terminate(); if (worker === w) worker = null; f(v); };
    const timer = setTimeout(() => done(bad)(new Error($t('Разбор документа занял слишком много времени и был остановлен'))), PARSE_TIMEOUT);
    w.onmessage = ({data}) => data.error ? done(bad)(Object.assign(new Error(data.error), {detail: data.detail})) : done(ok)(data.result);
    w.onerror = () => done(bad)(new Error($t('Не удалось разобрать документ')));
    w.postMessage({bytes, hint, encoding});
  });
}

async function openBytes({bytes, name, mime, url, id, encoding}) {
  document.documentElement.dataset.state = 'loading';
  doc = {bytes, name, mime, url};
  setName(name);
  $('save').hidden = false;
  if (!bytes.length) return problem($t('Файл пуст'), '');
  busy($t('Открываю документ…'));
  const guess = typeByName(name) ?? typeByMime(mime);
  let type = sniff(bytes), parsed = {};
  try {
    if (type !== 'pdf' && type !== 'image') {
      if (bytes.length > OFFICE_LIMIT) throw new Error($t('Документ слишком большой для просмотра'));
      parsed = await parse(bytes, guess, encoding);
      type = parsed.type;
    }
    if (id !== generation) return;
    content.replaceChildren();
    const v = await draw(type, parsed, bytes, mime);
    if (id !== generation) { v.destroy?.(); return; }
    view = v; doc.type = type;
    ready(parsed);
  } catch (e) {
    if (id !== generation) return;
    console.debug('[viewer]', type ?? 'unknown', e.detail ?? e.stack);
    problem($t('Не удалось открыть документ'), /[а-я]/i.test(e.message) ? e.message : $t('Файл повреждён или содержит неподдерживаемые возможности.'));
  }
}

async function draw(type, p, bytes, mime) {
  switch (type) {
    case 'pdf': return (await import('./render/pdf.js')).render(bytes.slice(), content, {askPassword});
    case 'image': return (await import('./render/image.js')).render(bytes, /^image\/(?!svg)/.test(mime) ? mime : 'image/png', content);
    case 'docx': return (await import('./render/office.js')).docx(p.zip, content);
    case 'pptx': return (await import('./render/office.js')).pptx(p.zip, content);
    case 'doc': case 'rtf': case 'odt': return (await import('./render/flow.js')).render(p.model, content);
    case 'ppt': case 'odp': return (await import('./render/slides.js')).render(p.model, content);
    case 'xls': case 'xlsx': case 'ods': case 'csv': return (await import('./render/sheet.js')).render(p.model, content, {onTab: markTab});
    case 'md': return (await import('./render/text.js')).md(p.text, content);
    default: return (await import('./render/text.js')).txt(p.text, content);
  }
}

function ready({encoding}) {
  const v = view;
  if (v.pages.length > 1) { $('pager').hidden = false; $('pages').textContent = `/ ${v.pages.length}`; markPage(0); }
  $('zoomer').hidden = $('print').hidden = false;
  $('fit').hidden = !v.width;
  const space = content.clientWidth - 40;
  setZoom(v.width && (v.startFit || v.fitDown || v.width > space) ? Math.min(v.fitDown || !v.startFit ? 1 : 1.25, space / v.width) : 1);
  content.scrollTo(0, 0);
  if (v.tabs?.length > 1) {
    $('tabs').replaceChildren(...v.tabs.map((t, i) => el('button', {role: 'tab', 'aria-selected': String(i === 0), onclick: () => v.show(i)}, t)));
    $('tabs').hidden = false;
  }
  if (v.outline?.length > 1) {
    $('toc').replaceChildren(...v.outline.slice(0, 5000).map(o => {
      const b = el('button', {onclick: o.go}, o.title || '…');
      b.style.paddingLeft = `${o.level * 12}px`;
      return b;
    }));
    $('toc-toggle').hidden = false;
  }
  if (encoding) { $('encoding').value = encoding; $('encoding').hidden = false; }
  $('ocr').hidden = !v.ocr;
  $('native').hidden = !(v.pdf && doc.url);
  if (v.notice) notice(v.notice);
  v.allText?.then(empty => {
    if (view !== v || !empty) return;
    document.documentElement.dataset.text = 'ready';
    if (empty.length) notice(empty.length === v.pages.length ? $t('Это скан без текста. Чтобы выделять, искать и переводить, распознайте текст.') : $t`Страниц без текста: ${empty.length}. Их можно распознать.`, $t('Распознать текст'), runOcr);
  });
  const page = /[#&]page=(\d+)/.exec(doc.url?.hash ?? '')?.[1];
  if (page) goPage(page - 1);
  document.documentElement.dataset.state = 'ready';
  content.focus({preventScroll: true});
}

function notice(text, action, run) {
  const [span, button] = $('notice').children;
  span.textContent = text;
  button.hidden = !action; button.textContent = action ?? ''; button.onclick = run;
  $('notice').hidden = false;
}
$('notice').querySelector('.close').onclick = () => { $('notice').hidden = true; };

// ---------- Navigation and zoom ----------

function markPage(i) { current = i; if (document.activeElement !== $('page')) $('page').value = i + 1; $('prev').disabled = i <= 0; $('next').disabled = i >= view.pages.length - 1; }
function goPage(i) {
  const n = view?.pages.length;
  if (!n) return;
  i = Math.max(0, Math.min(n - 1, i || 0));
  view.pages[i].scrollIntoView({block: 'start'}); markPage(i);
}
let ticking = false;
content.addEventListener('scroll', () => {
  if (ticking || !(view?.pages.length > 1)) return;
  ticking = true;
  requestAnimationFrame(() => {
    ticking = false;
    if (!view) return;
    // Pages are in order, so the one under the middle line is found by bisection.
    const box = content.getBoundingClientRect(), line = box.top + box.height / 3, p = view.pages;
    let lo = 0, hi = p.length - 1;
    while (lo < hi) { const m = lo + hi + 1 >> 1; if (p[m].getBoundingClientRect().top <= line) lo = m; else hi = m - 1; }
    markPage(lo);
  });
}, {passive: true});

function setZoom(z) {
  if (!view) return;
  z = Math.max(0.2, Math.min(5, z));
  const keep = content.scrollHeight ? (content.scrollTop + content.clientHeight / 2) / content.scrollHeight : 0;
  zoom = z; view.setZoom(z);
  content.scrollTop = keep * content.scrollHeight - content.clientHeight / 2;
  $('zoom').textContent = `${Math.round(z * 100)}%`;
}
const fit = () => view?.width && setZoom((content.clientWidth - 40) / view.width);

function markTab(i) { [...$('tabs').children].forEach((b, k) => { b.ariaSelected = String(k === i); b.tabIndex = k === i ? 0 : -1; }); content.scrollTo(0, 0); }

// ---------- Actions ----------

function save() {
  if (!doc) return;
  const url = URL.createObjectURL(new Blob([doc.bytes], {type: 'application/octet-stream'}));
  el('a', {href: url, download: doc.name}).click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

async function print() {
  if (!view) return;
  const target = $('print-pages'), v = view, sheet = new CSSStyleSheet();
  if (v.preparePrint) {
    notice($t('Подготовка к печати…'));
    await v.preparePrint(target, p => notice($t`Подготовка к печати… ${Math.round(p * 100)}%`));
    $('notice').hidden = true;
    if (v !== view) return target.replaceChildren();
    document.body.classList.add('printing');
  }
  if (v.pageSize) sheet.replaceSync(`@page { size: ${v.pageSize}; margin: ${v.pageMargin ?? 0}; }`);
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  const before = zoom;
  if (!v.preparePrint) v.setZoom(1);
  const done = () => {
    document.body.classList.remove('printing');
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter(s => s !== sheet);
    target.replaceChildren(); v.setZoom(before);
  };
  addEventListener('afterprint', done, {once: true});
  window.print();
}

let recognising = false;
async function runOcr() {
  if (recognising || !view?.ocr) return;
  recognising = true; $('ocr').disabled = true;
  const v = view;
  try {
    const {ocrLangs} = mergeSettings(await loadSettings('viewer', {}));
    notice($t('Распознавание: загрузка языков…'));
    const n = await v.ocr(ocrLangs.length ? ocrLangs : ['rus'], (p, i, all) => {
      if (v === view) notice($t`Распознавание… ${Math.round(p * 100)}%${all > 1 ? $t` (страница ${i} из ${all})` : ''}`);
    }, current);
    if (v === view) { notice(n ? $t`Готово, распознано строк: ${n}. Текст можно выделять и искать.` : $t('Текст не найден')); document.documentElement.dataset.ocr = n; }
  } catch (e) {
    console.debug('[viewer] ocr', String(e?.message ?? e));
    if (v === view) notice($t('Не удалось распознать текст'));
  } finally { recognising = false; $('ocr').disabled = false; }
}

function dialog(title, body, buttons) {
  const d = $('dialog');
  return new Promise(done => {
    const form = el('form', {method: 'dialog'}, el('h2', {}, title), ...body, el('div', {}, ...buttons.map(([v, t]) => el('button', {value: v}, t))));
    d.replaceChildren(form); d.returnValue = '';
    d.onclose = () => done(d.returnValue);
    d.showModal();
  });
}

async function askPassword(wrong) {
  const input = el('input', {type: 'password', autocomplete: 'off', 'aria-label': $t('Пароль')});
  const r = await dialog($t('Документ защищён паролем'), [el('p', {}, wrong ? $t('Пароль не подошёл, попробуйте ещё раз.') : $t('Введите пароль, чтобы открыть документ.')), input], [['ok', $t('Открыть')], ['', $t('Отмена')]]);
  return r === 'ok' ? input.value : null;
}

async function settings() {
  const {LANGS} = await import('./ocr.js');
  const s = mergeSettings(await loadSettings('viewer', {}));
  const box = (label, on) => { const i = el('input', {type: 'checkbox', checked: on}); return [i, el('label', {}, i, label)]; };
  const types = Object.entries(FORMATS).map(([k, f]) => [k, ...box(f.label, s.types[k])]);
  const langs = Object.entries(LANGS).map(([k, t]) => [k, ...box(t, s.ocrLangs.includes(k))]);
  const r = await dialog($t('Настройки просмотра'), [
    el('p', {}, $t('Открывать по ссылкам во вкладке, а не скачивать:')), el('div', {style: 'text-align:left;margin:0'}, ...types.map(t => t[2])),
    el('p', {}, $t('Файлы, которые сайт явно отдаёт на скачивание, всегда скачиваются.')),
    el('p', {}, $t('Языки распознавания текста:')), el('div', {style: 'text-align:left;margin:0'}, ...langs.map(t => t[2]))],
  [['ok', $t('Сохранить')], ['', $t('Отмена')]]);
  if (r === 'ok') await saveSettings('viewer', {types: Object.fromEntries(types.map(([k, i]) => [k, i.checked])), ocrLangs: langs.filter(l => l[1].checked).map(l => l[0])});
}

const pick = () => { $('file').value = ''; $('file').click(); };
function welcome() {
  content.replaceChildren(el('div', {class: 'welcome'}, el('h1', {}, $t('Просмотр документов')),
      el('p', {}, $t('Перетащите файл сюда или выберите его на компьютере. Документы обрабатываются только на этом устройстве.')),
      el('button', {onclick: pick}, $t('Выбрать файл')), el('p', {}, $t`${Object.values(FORMATS).map(f => f.label).join(', ')} и изображения`)));
  document.documentElement.dataset.state = 'idle';
}

$('file').accept = [...Object.values(FORMATS).flatMap(f => f.ext), ...IMAGE_EXT].map(e => `.${e}`).join(',');
$('file').onchange = e => e.target.files[0] && openFile(e.target.files[0]);
$('open').onclick = pick;
$('prev').onclick = () => goPage(current - 1);
$('next').onclick = () => goPage(current + 1);
$('page').onchange = e => { const n = parseInt(e.target.value, 10); e.target.blur(); goPage(Number.isNaN(n) ? current : n - 1); };
$('in').onclick = () => setZoom(zoom * 1.15);
$('out').onclick = () => setZoom(zoom / 1.15);
$('zoom').onclick = () => setZoom(1);
$('fit').onclick = fit;
$('print').onclick = print;
$('save').onclick = save;
$('ocr').onclick = runOcr;
$('settings').onclick = settings;
$('native').onclick = () => chrome.runtime.sendMessage({target: 'viewer', type: 'native', url: doc.url.href});
$('toc-toggle').onclick = e => { $('toc').hidden = !$('toc').hidden; e.target.ariaExpanded = String(!$('toc').hidden); };
$('encoding').append(...ENCODINGS.map(([v, t]) => el('option', {value: v}, t)));
$('encoding').onchange = e => { const d = doc, id = begin($t('Открываю документ…')); openBytes({...d, id, encoding: e.target.value}); };
$('tabs').addEventListener('keydown', e => {
  const step = {ArrowRight: 1, ArrowLeft: -1}[e.key], t = [...$('tabs').children], i = t.indexOf(document.activeElement);
  if (step && t[i + step]) { t[i + step].click(); t[i + step].focus(); }
});

addEventListener('keydown', e => {
  if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey && e.code !== 'Equal') return;
  const run = {KeyO: pick, KeyP: print, KeyS: save, Equal: () => setZoom(zoom * 1.15), NumpadAdd: () => setZoom(zoom * 1.15),
    Minus: () => setZoom(zoom / 1.15), NumpadSubtract: () => setZoom(zoom / 1.15), Digit0: () => setZoom(1), Numpad0: () => setZoom(1)}[e.code];
  if (!run || (!view && e.code !== 'KeyO')) return;
  e.preventDefault(); run();
}, true);
content.addEventListener('wheel', e => { if (e.ctrlKey && view) { e.preventDefault(); setZoom(zoom * Math.exp(-e.deltaY / 500)); } }, {passive: false});

let depth = 0;
const hasFile = e => e.dataTransfer?.types.includes('Files');
addEventListener('dragenter', e => { if (hasFile(e)) { depth++; $('drop').hidden = false; } });
addEventListener('dragleave', e => { if (hasFile(e) && --depth <= 0) { depth = 0; $('drop').hidden = true; } });
addEventListener('dragover', e => { if (hasFile(e)) e.preventDefault(); });
addEventListener('drop', e => {
  if (!hasFile(e)) return;
  e.preventDefault(); depth = 0; $('drop').hidden = true;
  if (e.dataTransfer.files[0]) openFile(e.dataTransfer.files[0]);
});

// Browsers never inject content scripts into extension pages, so the viewer
// loads Velum's own ones itself. This is what makes translation, reading aloud
// and QR recognition work inside documents.
async function loadCompanions() {
  const own = chrome.runtime.getManifest().content_scripts ?? [];
  const dynamic = await chrome.scripting?.getRegisteredContentScripts().catch(() => []) ?? [];
  for (const c of [...own, ...dynamic]) {
    if (!c.matches?.some(m => m === '<all_urls>' || m.startsWith('*://*/'))) continue;
    for (const f of c.css ?? []) document.head.append(el('link', {rel: 'stylesheet', href: chrome.runtime.getURL(f)}));
    for (const f of c.js ?? []) document.head.append(el('script', {src: chrome.runtime.getURL(f), async: false}));
  }
}

// Sites could frame this page to trick the user into clicking; refuse.
if (top !== window) document.body.replaceChildren();
else {
  loadCompanions();
  const src = sourceOf(location.href);
  if (src) openUrl(src); else welcome();
  if (location.hash === '#settings') settings();
}
