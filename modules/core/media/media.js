// The download window under the page menu. It works with the tab in front and
// closes when another one is chosen; the downloads go on without it.
import '../shared/t.js';
import * as settings from '../shared/settings.js';
import {clock, digest, explain, parseClock, pick, size} from './info.js';
import {loadPicture, savePicture} from './picture.js';

const $ = id => document.getElementById(id);
const api = chrome.velaPrivate;
const options = await settings.load('media', {height: 1080, menu: true});

// ---------- the page ----------

// ?tab= is for tests, where the window is an ordinary tab.
const given = Number(new URLSearchParams(location.search).get('tab'));
const tab = given ? await chrome.tabs.get(given) : (await chrome.tabs.query({active: true, currentWindow: true}))[0];
let frame = 0;  // Of the player.
const inPage = (func, args = [], frameId = frame) =>
    chrome.scripting.executeScript({target: {tabId: tab.id, frameIds: [frameId]}, func, args}).then(([each]) => each?.result, () => null);

async function look() {
  try {
    await chrome.scripting.executeScript({target: {tabId: tab.id, allFrames: true}, files: ['shared/t.js', 'shared/glass.js', 'media/page.js']});
    const found = await chrome.scripting.executeScript({target: {tabId: tab.id, allFrames: true}, func: () => globalThis.velaMedia?.collect()});
    return found.filter(each => each.result).map(({frameId, result}) => ({frameId, ...result}));
  } catch {
    return [];
  }
}
const frames = await look();
const top = frames.find(each => each.frameId === 0) ?? {url: tab?.url ?? '', title: tab?.title ?? '', streams: [], list: []};
const playing = frames.filter(each => each.player).sort((a, b) => b.player.value - a.player.value)[0];
frame = playing?.frameId ?? 0;

const host = (() => { try { return new URL(top.url).hostname.replace(/^(www|m)\./, ''); } catch { return ''; } })();

// ---------- what to download ----------

let kind;
let source = null;    // {url, referrer, item}
let info = null;      // digest() of it
let looking = null;   // Promise of the search
let entries = null;
let state = playing?.player ?? null;
let part = 'whole';
let from = 0, to = 0;

const duration = () => info?.duration || (entries ? 0 : state?.duration) || 0;
// While an advertisement plays, the player shows something else.
const inStep = () => Boolean(state && !state.live && (!info?.duration || Math.abs(state.duration - info.duration) < 3));

/** Addresses worth asking about, the likely ones first. */
function candidates() {
  const list = [{url: top.url}];
  if (playing && playing.frameId !== 0 && /^https?:/.test(playing.url)) list.push({url: playing.url, referrer: top.url});
  for (const each of playing ? [playing, ...frames.filter(f => f !== playing)] : frames) {
    for (const url of each.streams) list.push({url, referrer: each.url});
  }
  if (playing?.player.direct) list.push({url: playing.player.direct, referrer: playing.url});
  return list.filter((each, i) => list.findIndex(other => other.url === each.url) === i).slice(0, 5);
}

const CACHE = 'media.found';
async function describe(each) {
  const cache = (await chrome.storage.session.get(CACHE))[CACHE] ?? [];
  const old = cache.find(entry => entry.url === each.url && Date.now() - entry.when < 15 * 60000);
  if (old) return old.info;
  const {json, error} = await api.describeMedia({url: each.url, ...(each.referrer && {referrer: each.referrer})});
  if (error) throw new Error(error);
  const found = digest(json);
  await chrome.storage.session.set({[CACHE]: [{url: each.url, when: Date.now(), info: found}, ...cache.filter(entry => entry.url !== each.url)].slice(0, 8)});
  return found;
}

async function ask(list) {
  let problem;
  for (const each of list) {
    try {
      const found = await describe(each);
      if (found.entries && !found.entries.length) continue;
      return {source: each, found};
    } catch (error) {
      const said = explain(error.message);
      console.info('[vela]', error.message);
      // The first real answer says more than "nothing here" about the rest.
      if (!problem || problem.none) problem = said;
    }
  }
  throw Object.assign(new Error('nothing'), {problem: problem ?? explain('no video found')});
}

async function search(list = candidates()) {
  let result;
  try {
    result = await ask(list);
  } catch (error) {
    if (!error.problem?.retry || !await api.updateMediaTools(5).catch(() => false)) throw error;
    result = await ask(list);
  }
  source = result.source;
  if (result.found.entries) {
    entries = result.found.entries;
    // The one that plays, if it can be told by its length.
    const best = state?.duration ? entries.find(each => Math.abs((each.duration || 0) - state.duration) < 2) : null;
    if (best || entries.length === 1) await choose(best ?? entries[0]);
  } else {
    info = result.found;
  }
}

/** One of several media of the page. */
async function choose(entry) {
  if (entry.qualities) {
    info = entry;
    source = {...source, item: entry.item};
  } else {
    const {source: found, found: digest} = await ask([{url: entry.url, referrer: top.url}]);
    info = digest;
    source = found;
  }
}

function find(work = search()) {
  $('problem').hidden = true;
  looking = work.then(() => {
    if (info?.drm) problem($t('Видео защищено от копирования (DRM), скачать его нельзя.'));
    else if (info?.live) problem($t('Это прямой эфир. Скачать его можно будет, когда он закончится.'));
  }, error => {
    console.info('[vela]', error);
    problem(error.problem?.text ?? $t('Не получилось найти видео.'));
  }).finally(() => {
    looking = null;
    if (to === 0 || to > duration()) to = duration();
    draw();
  });
  draw();
}

function problem(text) {
  $('problem').textContent = text;
  $('problem').hidden = false;
}

// ---------- video and sound ----------

const radio = (box, items, chosen, act) => {
  box.replaceChildren(...items.map(item => {
    const button = document.createElement('button');
    button.setAttribute('role', 'radio');
    button.setAttribute('aria-checked', String(item.value === chosen));
    button.append(item.text);
    if (item.small) button.append(Object.assign(document.createElement('small'), {textContent: item.small}));
    if (item.title) button.title = item.title;
    button.onclick = () => act(item.value);
    return button;
  }));
};

function draw() {
  $('film').hidden = kind === 'photo';
  $('photos').hidden = kind !== 'photo';
  for (const button of document.querySelectorAll('[data-kind]')) button.setAttribute('aria-selected', String(button.dataset.kind === kind));
  if (kind === 'photo') return;

  $('title').textContent = info?.title || top.title;
  $('site').textContent = host;
  $('length').textContent = duration() ? clock(duration()) : '';
  const poster = info?.thumbnail || playing?.player.poster;
  if (poster && /^(https?|data:image\/)/.test(poster) && $('poster').src !== poster) {
    $('poster').src = poster;
    $('poster').onload = () => { $('poster').hidden = false; };
  }

  $('entries').hidden = !entries || entries.length < 2;
  if (entries?.length > 1) {
    radio($('entries'), entries.slice(0, 12).map(each => ({value: each, text: each.title, small: each.duration ? clock(each.duration) : ''})), entries.find(each => each === info || each.chosen), each => {
      entries.forEach(other => { other.chosen = other === each; });
      info = null;
      from = to = 0;
      find(choose(each));
    });
  }

  const usable = Boolean(info) && !info.drm && !info.live;
  $('part').hidden = !(duration() > 1) || (Boolean(info) && !usable);
  $('section').hidden = part !== 'section';
  for (const button of document.querySelectorAll('[data-part]')) button.setAttribute('aria-checked', String(button.dataset.part === part));
  drawSection();

  const box = $('quality');
  box.hidden = false;
  const share = part === 'section' && duration() ? (to - from) / duration() : 1;
  if (looking) {
    box.replaceChildren(Object.assign(document.createElement('span'), {className: 'wait', textContent: kind === 'audio' ? $t('Ищу звук на странице…') : $t('Узнаю, в каком качестве есть видео…')}));
  } else if (usable && kind === 'video' && info.qualities.length) {
    const chosen = pick(info.qualities, options.height);
    const list = info.qualities.slice(0, 7);
    radio(box, (list.includes(chosen) ? list : [...list.slice(0, 6), chosen]).map(q => ({value: q, text: `${q.label}p`, small: q.bytes ? `≈ ${size(q.bytes * share)}` : ''})), chosen, q => {
      options.height = q.label;
      settings.save('media', {height: q.label});
      draw();
    });
  } else {
    box.hidden = true;
  }

  const start = $('start');
  start.hidden = Boolean(info) && !usable || Boolean(entries && !info && !looking);
  start.disabled = Boolean(looking) || part === 'section' && !(to > from);
  start.textContent = !info && !looking ? $t('Поискать на странице')
      : $t`Скачать ${kind === 'audio' ? $t('звук в MP3') : $t('видео')}${part === 'section' && to > from ? `, ${clock(to - from)}` : ''}`;
}

function drawSection() {
  const all = duration();
  if (part !== 'section' || !all) return;
  const at = time => `${Math.min(100, time / all * 100)}%`;
  $('from').style.left = at(from);
  $('to').style.left = at(to);
  $('taken').style.left = at(from);
  $('taken').style.width = at(Math.max(0, to - from));
  for (const [id, value] of [['from', from], ['to', to]]) {
    const grip = $(id), text = $(`${id}-text`);
    grip.setAttribute('aria-valuemin', 0);
    grip.setAttribute('aria-valuemax', Math.round(all));
    grip.setAttribute('aria-valuenow', Math.round(value));
    grip.setAttribute('aria-valuetext', clock(value, true));
    if (document.activeElement !== text) {
      text.value = clock(value, true);
      text.removeAttribute('aria-invalid');
    }
  }
  $('taken-length').textContent = to > from ? clock(to - from, true) : '';
  drawNow();
}

function drawNow() {
  const steady = inStep();
  $('now').hidden = !steady;
  if (steady) $('now').style.left = `${Math.min(100, state.time / duration() * 100)}%`;
  for (const id of ['from-here', 'to-here', 'try']) $(id).disabled = !steady;
  $('here-note').hidden = steady;
  $('here-note').textContent = state ? $t('Сейчас на странице идёт другое видео, например реклама. Кнопки заработают после неё.') : $t('Видео на странице не запущено, поэтому время можно задать полосой или цифрами.');
}

let seekTimer, seekTo;
function showMoment(time) {
  if (!inStep()) return;
  seekTo = time;
  seekTimer ??= setTimeout(() => {
    seekTimer = undefined;
    inPage(at => globalThis.velaMedia?.seek(at), [seekTo]);
  }, 120);
}

function move(end, time, show = true) {
  const all = duration();
  time = Math.round(Math.min(all, Math.max(0, time)) * 10) / 10;
  if (end === 'from') from = Math.min(time, Math.max(0, to - 0.5));
  else to = Math.max(time, Math.min(all, from + 0.5));
  stopTrial();
  if (show) showMoment(end === 'from' ? from : to);
  draw();
}

$('strip').addEventListener('pointerdown', event => {
  const strip = $('strip');
  const box = strip.getBoundingClientRect();
  const time = x => (x - box.left) / box.width * duration();
  const here = time(event.clientX);
  const end = event.target.closest('.grip')?.id ?? (Math.abs(here - from) <= Math.abs(here - to) ? 'from' : 'to');
  // The grip stays under the finger where it was taken.
  const shift = event.target.closest('.grip') ? here - (end === 'from' ? from : to) : 0;
  event.preventDefault();
  $(end).focus({focusVisible: false});
  strip.setPointerCapture(event.pointerId);
  const drag = now => move(end, time(now.clientX) - shift);
  if (!shift) drag(event);
  strip.onpointermove = drag;
  strip.onpointerup = strip.onpointercancel = () => { strip.onpointermove = null; };
});
for (const end of ['from', 'to']) {
  $(end).addEventListener('keydown', event => {
    const step = (event.shiftKey ? 10 : event.ctrlKey ? 0.1 : 1) * ({ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1}[event.key] ?? 0);
    const time = event.key === 'Home' ? 0 : event.key === 'End' ? duration() : (end === 'from' ? from : to) + step;
    if (!step && !/^(Home|End)$/.test(event.key)) return;
    event.preventDefault();
    move(end, time);
  });
  const text = $(`${end}-text`);
  text.addEventListener('input', () => {
    const time = parseClock(text.value);
    const good = time !== null && time <= duration() + 1 && (end === 'from' ? time < to : time > from);
    text.setAttribute('aria-invalid', String(!good));
    if (good) move(end, time, false);
  });
  text.addEventListener('blur', () => drawSection());
  text.addEventListener('keydown', event => { if (event.key === 'Enter') text.blur(); });
  text.addEventListener('focus', () => text.select());
  $(`${end}-here`).addEventListener('click', async () => {
    const now = await inPage(() => globalThis.velaMedia?.state());
    if (!now) return;
    state = now;
    if (!inStep()) { drawNow(); return; }
    // A start after the old end, or the other way round, moves the other end.
    if (end === 'from' && now.time >= to - 0.5) to = duration();
    if (end === 'to' && now.time <= from + 0.5) from = 0;
    move(end, now.time, false);
  });
}

let trial = false;
function stopTrial() {
  if (!trial) return;
  trial = false;
  $('try').setAttribute('aria-pressed', 'false');
  $('try').textContent = $t('Посмотреть участок');
  inPage(() => globalThis.velaMedia?.play(false));
}
$('try').onclick = () => {
  if (trial) { stopTrial(); return; }
  trial = true;
  $('try').setAttribute('aria-pressed', 'true');
  $('try').textContent = $t('Остановить');
  inPage((start, end) => globalThis.velaMedia?.play(true, start, end), [from, to]);
};
setInterval(async () => {
  if (kind === 'photo' || part !== 'section' || !playing) return;
  const now = await inPage(() => globalThis.velaMedia?.state());
  if (!now) return;
  const known = duration();
  state = now;
  if (trial && now.paused && now.time >= to - 0.3) stopTrial();
  if (!known && duration()) { to = duration(); draw(); }
  drawNow();
}, 300);

for (const button of document.querySelectorAll('[data-part]')) {
  button.onclick = () => {
    part = button.dataset.part;
    if (part === 'whole') stopTrial();
    if (!to) to = duration();
    draw();
  };
}

$('start').onclick = async () => {
  if (!info) { find(); return; }
  stopTrial();
  const chosen = kind === 'video' ? pick(info.qualities, options.height) : null;
  const section = part === 'section';
  const request = {
    id: crypto.randomUUID(), url: source.url, audio: kind === 'audio',
    ...(source.referrer && {referrer: source.referrer}), ...(source.item && {item: source.item}),
    ...(chosen && {height: chosen.height}), ...(section && {start: from, end: to}),
  };
  await run(request, info.title || top.title, [kind === 'audio' ? 'MP3' : chosen ? `${chosen.label}p` : $t('видео'), section && `${clock(from)} – ${clock(to)}`].filter(Boolean).join(', '));
};

// ---------- downloads ----------

const NAMES = 'media.names';
const names = (await chrome.storage.session.get(NAMES))[NAMES] ?? {};
const tasks = new Map();

async function run(request, title, note) {
  names[request.id] = {title, note, request};
  await chrome.storage.session.set({[NAMES]: Object.fromEntries(Object.entries(names).slice(-20))});
  await api.startMedia(request);
}

function drawTask(task) {
  let row = tasks.get(task.id);
  if (task.state === 'canceled') { row?.remove(); tasks.delete(task.id); return; }
  if (!row) {
    row = document.createElement('li');
    row.innerHTML = '<b></b><progress max="100"></progress><span class="state"></span><span class="act"></span>';
    tasks.set(task.id, row);
    $('tasks').prepend(row);
  }
  const name = names[task.id] ?? {title: task.file || task.url, note: ''};
  row.querySelector('b').textContent = row.querySelector('b').title = task.file || name.title;
  const bar = row.querySelector('progress');
  const busy = task.state === 'running' || task.state === 'finishing';
  bar.hidden = !busy;
  if (task.state === 'running' && task.percent > 0) bar.value = task.percent;
  else bar.removeAttribute('value');
  const line = row.querySelector('.state');
  line.classList.toggle('bad', task.state === 'error');
  line.textContent = task.state === 'done' ? $t`Готово, ${size(task.size)}`
      : task.state === 'error' ? explain(task.error).text
      : task.state === 'finishing' ? $t`Собираю файл… ${name.note}`
      : task.percent > 0 ? [`${Math.floor(task.percent)} %`, name.request?.audio || !(task.part > 0) ? '' : task.part > 1 ? $t('звук') : $t('видео'), task.speed > 0 ? $t`${size(task.speed)}/с` : '', name.note].filter(Boolean).join(' · ')
      : $t`Начинаю… ${name.note}`;
  if (row.dataset.state === String(busy) + task.state) return;
  row.dataset.state = String(busy) + task.state;
  const act = row.querySelector('.act');
  const button = document.createElement('button');
  if (busy) {
    button.className = 'round';
    button.title = $t('Отменить');
    button.setAttribute('aria-label', $t('Отменить'));
    button.innerHTML = '<svg viewBox="0 0 16 16"><path d="m4 4 8 8m0-8-8 8"/></svg>';
    button.onclick = () => api.cancelMedia(task.id);
  } else if (task.state === 'done') {
    button.textContent = $t('Показать в папке');
    button.onclick = () => chrome.downloads.show(task.downloadId);
  } else if (name.request) {
    button.textContent = $t('Повторить');
    button.onclick = async () => {
      row.remove();
      button.disabled = true;
      await api.updateMediaTools(5).catch(() => false);
      await run({...name.request, id: crypto.randomUUID()}, name.title, name.note);
    };
  }
  act.replaceChildren(...(button.onclick ? [button] : []));
}
api.onMediaProgress.addListener(drawTask);
for (const task of await api.getMediaTasks()) drawTask(task);

// ---------- photos ----------

const pictures = frames.flatMap(each => each.list.map(picture => ({...picture, frameId: each.frameId})))
    .sort((a, b) => (b.frameId === 0) - (a.frameId === 0)).slice(0, 25);
let picture = pictures[0] ?? null;

function drawPhotos() {
  $('photo').hidden = $('photo-save').parentNode.hidden = $('photo-size').hidden = !picture;
  $('photo-none').hidden = Boolean(picture);
  if (!picture) return;
  const big = $('photo-big');
  big.src = picture.small;
  sizeOf(picture);
  big.onload = () => sizeOf(picture);
  $('others').replaceChildren(...(pictures.length > 1 ? pictures : []).map(each => {
    const button = document.createElement('button');
    button.setAttribute('role', 'option');
    button.setAttribute('aria-selected', String(each === picture));
    button.setAttribute('aria-label', $t('Фото'));
    const image = new Image();
    image.src = each.small;
    image.alt = '';
    image.onerror = () => button.remove();
    button.append(image);
    button.onclick = () => { picture = each; drawPhotos(); };
    return button;
  }));
}
function sizeOf(each) {
  // The page may show a reduced copy of what will be saved.
  $('photo-size').textContent = !each.copy && each.url !== each.small ? $t('Скачается в исходном размере') : each.w && each.h ? `${each.w} × ${each.h}` : '';
}
async function photo(button, work, done) {
  const label = button.dataset.label ??= button.textContent;
  button.disabled = true;
  try {
    await work();
    button.textContent = done;
  } catch (error) {
    console.info('[vela]', error);
    button.textContent = $t('Не получилось');
  }
  button.disabled = false;
  setTimeout(() => { button.textContent = label; }, 2000);
}
$('photo-copy').onclick = event => photo(event.currentTarget, () =>
    navigator.clipboard.write([new ClipboardItem({'image/png': loadPicture([picture.copy, picture.url, picture.small], {convert: true}).then(({blob}) => blob)})]), $t('Скопировано'));
$('photo-save').onclick = event => photo(event.currentTarget, () => savePicture([picture.url, picture.small], top.title), $t('Скачивается'));

// ---------- start ----------

function open(next) {
  if (next === 'photo') stopTrial();
  kind = next;
  if (kind === 'photo') drawPhotos();
  // Without a player the search waits for a click: most pages have nothing.
  else if (!info && !looking && !entries && (playing || frames.some(each => each.streams.length)) && $('problem').hidden) { find(); return; }
  draw();
}
for (const button of document.querySelectorAll('[data-kind]')) button.onclick = () => open(button.dataset.kind);
$('close').onclick = () => window.close();
to = duration();
// Small moving decorations lose to a photo that fills the page.
const weak = !playing || playing.player.value < 60000 && (pictures[0]?.share ?? 0) > 0.3;
open(weak && pictures.length ? 'photo' : playing?.player.sound ? 'audio' : 'video');
api.updateMediaTools(24 * 60).catch(() => {});
