// New tab page. Paints from the snapshot first, then from the store. Heavy
// parts (design engine, editor, settings) are imported when they are needed.
import '../shared/t.js';
import '../shared/glass.js';
import * as store from './store.js';
import {assetUrl, collectGarbage, getAsset} from './assets.js';
import {createTile, el, viewOf} from './tile.js';
import {DEFAULTS, PALETTES, SCENES, searchUrl} from './config.js';
import * as settingsStore from '../shared/settings.js';

const $ = id => document.getElementById(id);
const root = document.documentElement;
const grid = $('grid');
// How much of their colour menus keep, see ntp.css.
$glass.level().then(level => root.style.setProperty('--see', ['100%', '74%', '62%'][level]));
const snapshot = window.ntpSnapshot;
let items = {};
let settings = {...DEFAULTS};
// Palette and scene of this page while they are not the chosen ones.
let look = window.ntpLook ?? null;
let openFolder = null;
const pending = new Set();
// Looks replaced while the page is open: shown from the next opening on, so
// that nothing changes under the eyes of the user.
const held = new Map();

const complete = saved => ({...DEFAULTS, ...saved, background: {...DEFAULTS.background, ...saved?.background}});

// ---------- drawing ----------

const LOOKS = {palettes: PALETTES.map(([id]) => id), scenes: SCENES.map(([id]) => id).filter(id => id !== 'plain')};
const shuffles = () => settings.shuffle !== 'off' && settings.background.type === 'theme';

const newLook = () => {
  look = window.ntpNewLook(LOOKS, look);
  return chrome.storage.session.set({'ntp.look': look});
};
/** The first page after a start of the browser chooses for all the others. */
const lookOfSession = () => navigator.locks.request('ntp.look', async () => {
  const {'ntp.look': chosen} = await chrome.storage.session.get('ntp.look');
  if (chosen) look = chosen;
  else await newLook();
});

const hexTone = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) || 0);

function pageStyle() {
  const {background} = settings;
  const image = background.type === 'image' && background.asset;
  const mean = background.tone ?? [40, 44, 52];
  const css = {
    '--cols': settings.columns || DEFAULTS.columns, '--rows': settings.rows, '--scale': settings.fill ? 1 : settings.scale,
    '--cap': settings.captions ? '26px' : '0px',
    '--head': `${(settings.clock ? 64 : 0) + (settings.search ? 48 : 0) + (settings.clock && settings.search ? 20 : 0) + (settings.clock || settings.search ? 32 : 0)}px`,
    '--aspect': settings.aspect, '--gap': `${settings.gap}px`, '--radius': `${settings.radius}px`,
    '--page': background.type === 'color' ? background.color : image ? `rgb(${mean})` : 'var(--surface)',
    '--dim': image ? background.dim : 0, '--blur': `${image ? background.blur : 0}px`,
  };
  // Controls on the page must stay visible on any background.
  const tone = background.type === 'color' ? hexTone(background.color) : image ? mean.map(v => v * (1 - background.dim)) : null;
  const on = tone ? (0.3 * tone[0] + 0.59 * tone[1] + 0.11 * tone[2] > 150 ? 'light' : 'dark') : 'theme';
  const {palette, scene} = shuffles() && look || settings;
  return {css, looks: shuffles() ? LOOKS : undefined, data: {theme: settings.theme, palette, scene, on, page: background.type, fill: String(settings.fill)}};
}

function applySettings() {
  if (!shuffles()) look = null;
  else if (!look) newLook();
  const {css, data} = pageStyle();
  for (const [name, value] of Object.entries(css)) root.style.setProperty(name, value);
  Object.assign(root.dataset, data);
  const {background} = settings;
  if (background.type === 'image' && background.asset) {
    assetUrl(background.asset).then(url => { if (url) $('wallpaper').style.backgroundImage = `url("${url}")`; });
  } else {
    $('wallpaper').style.backgroundImage = '';
  }
  window.ntpTint();
  $('search').hidden = !settings.search;
  $('clock').hidden = !settings.clock;
  tick();
}

let clockTimer;
function tick() {
  clearTimeout(clockTimer);
  if (!settings.clock) return;
  const now = new Date();
  $('clock').textContent = now.toLocaleTimeString($t.language, {hour: '2-digit', minute: '2-digit'});
  clockTimer = setTimeout(tick, 60000 - now % 60000);
}

/** Updates a grid in place: unchanged tiles keep their elements and images. */
function fill(container, views, source, extra) {
  const focused = container.contains(document.activeElement) && document.activeElement.closest('.cell')?.dataset.key;
  const old = new Map([...container.children].map(cell => [cell.dataset.key, cell]));
  const cells = views.map(view => {
    const signature = JSON.stringify([view, settings.captions, settings.pinMarks]);
    let cell = old.get(view.id);
    if (cell?.signature !== signature) {
      const next = createTile(view, source, settings);
      next.dataset.key = view.id;
      next.signature = signature;
      cell = next;
    }
    return cell;
  });
  if (extra) cells.push(extra);
  const keep = new Set(cells);
  for (const cell of [...container.children]) if (!keep.has(cell)) cell.remove();
  cells.forEach((cell, i) => { if (container.children[i] !== cell) container.insertBefore(cell, container.children[i] ?? null); });
  // Moving or replacing an element drops its focus.
  if (focused) cells.find(cell => cell.dataset.key === focused)?.querySelector('.tile').focus();
}

const addCell = parent => el('div', {class: 'cell fixed', role: 'listitem'},
    el('button', {type: 'button', class: 'tile add', 'aria-label': $t('Добавить сайт'), title: $t('Добавить сайт'), onclick: () => addSite(parent)},
       el('span', {class: 'box'}, el('span', {class: 'plus', 'aria-hidden': 'true'}))));
const rootAdd = addCell(null);
// The button must not start a row of its own below the visible ones.
const wantsAdd = count => {
  const columns = settings.columns || DEFAULTS.columns;
  return settings.addTile && count > 0 && (count < columns * settings.rows || count % columns !== 0);
};

function render() {
  if (root.classList.contains('dragging')) return;
  const shown = held.size ? Object.fromEntries(Object.entries(items).map(([id, item]) => [id, held.get(id)?.modifiedAt === item.modifiedAt ? {...item, auto: held.get(id).auto} : item])) : items;
  const top = store.children(shown);
  fill(grid, top.map(item => viewOf(shown, item, pending.has(item.id))), assetUrl, wantsAdd(top.length) ? rootAdd : null);
  $('empty').hidden = top.length > 0;
  if (!openFolder) return;
  const folder = items[openFolder.id];
  if (!folder || folder.deleted) return openFolder.close();
  openFolder.heading.textContent = folder.custom.name || $t('Папка');
  fill(openFolder.grid, store.children(shown, folder.id).map(item => viewOf(shown, item, pending.has(item.id))), assetUrl, openFolder.add);
}

const dataUrl = blob => new Promise(resolve => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result);
  reader.readAsDataURL(blob);
});

/** Large pictures are kept in the size of a tile. */
async function compact(blob) {
  if (blob.size < 40000) return blob;
  const image = new Image();
  image.src = URL.createObjectURL(blob);
  try {
    await image.decode();
    const k = Math.min(1, 560 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = new OffscreenCanvas(Math.max(1, Math.round(image.naturalWidth * k)), Math.max(1, Math.round(image.naturalHeight * k)));
    const context = canvas.getContext('2d');
    context.imageSmoothingQuality = 'high';
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const small = await canvas.convertToBlob({type: 'image/webp', quality: 0.92});
    return small.size < blob.size ? small : blob;
  } catch {
    return blob;
  } finally {
    URL.revokeObjectURL(image.src);
  }
}

/** Keeps a synchronous copy of the page for the next new tab. */
async function saveSnapshot() {
  const views = store.children(items).map(item => viewOf(items, item));
  const images = {};
  let budget = 3000000;
  for (const view of views.flatMap(each => each.folder ? each.minis : [each])) {
    if (!view.logo || images[view.logo]) continue;
    if (snapshot?.images[view.logo]) {
      images[view.logo] = snapshot.images[view.logo];
      budget -= images[view.logo].length;
      continue;
    }
    const stored = await getAsset(view.logo);
    const blob = stored && await compact(stored);
    if (!blob || blob.size * 1.4 > budget) continue;
    images[view.logo] = await dataUrl(blob);
    budget -= images[view.logo].length;
  }
  try {
    const next = JSON.stringify({...pageStyle(), settings, views, images});
    if (localStorage.getItem('ntp.snapshot') !== next) localStorage.setItem('ntp.snapshot', next);
  } catch {
    localStorage.removeItem('ntp.snapshot');
  }
}
let snapshotTimer;
function changed() {
  render();
  clearTimeout(snapshotTimer);
  snapshotTimer = setTimeout(saveSnapshot, 500);
}

const announce = text => { $('live').textContent = text; };

// ---------- detection ----------

const RETRY = [3600e3, 24 * 3600e3, 7 * 24 * 3600e3];
let active = 0;
const waiting = [];

/** Sites that have no design yet, failed earlier, or were just visited. */
async function planDetection() {
  await recheck();
  const {'ntp.live': live = {}} = await chrome.storage.local.get('ntp.live');
  for (const item of Object.values(items)) {
    if (item.deleted || item.type !== 'site' || item.locked || pending.has(item.id)) continue;
    const {auto} = item;
    const failed = auto?.error && !auto.live && Date.now() - item.autoAt > RETRY[Math.min(2, Math.max(0, (auto.tries ?? 1) - 1))];
    if (auto && !failed && !auto.redo && !live[item.id]) continue;
    pending.add(item.id);
    waiting.push({id: item.id, live: live[item.id]});
  }
  if (!waiting.length) return;
  render();
  pump();
}

/** Looks made by an older engine: only a rejected or blurred picture is redone. */
async function recheck() {
  const old = Object.values(items).filter(item => !item.deleted && !item.locked && item.auto?.v && item.auto.v < 3);
  if (!old.length) return;
  const {review, VERSION} = await import('./engine/detect.js');
  for (const {id, url, auto} of old) {
    const seen = auto.logo ? await review(await getAsset(auto.logo).catch(() => null)) : {};
    if (!seen) items[id] = {...items[id], auto: null};
    // The old look stays until there is a better one.
    else if (seen.soft) items[id] = {...items[id], auto: {...auto, v: VERSION, px: seen.px, quality: Math.min(auto.quality, 20), live: false, redo: true}};
    else items[id] = {...items[id], auto: {...auto, v: VERSION, px: seen.px}};
    await store.setAuto(id, items[id].auto, url);
  }
}

function pump() {
  while (active < 3 && waiting.length) {
    active++;
    designTile(waiting.shift()).finally(() => { active--; pump(); });
  }
}

async function designTile({id, live}) {
  const item = items[id];
  try {
    if (!item || item.deleted) return;
    // Two new tabs opened together must not both download the same site.
    await navigator.locks.request(`ntp.detect.${id}`, {ifAvailable: true}, async lock => {
      if (!lock) return;
      const {detect} = await import('./engine/detect.js');
      const {auto} = await detect(item.url, {live});
      // A failed retry must not replace a good design with a worse one.
      const worse = auto.error && item.auto && item.auto.quality > auto.quality;
      if (item.auto && !held.has(id)) held.set(id, {auto: item.auto, modifiedAt: item.modifiedAt});
      const tries = auto.error ? (item.auto?.tries ?? 0) + 1 : 0;
      await store.setAuto(id, {...(worse ? {...item.auto, redo: undefined} : auto), tries, live: Boolean(live)}, item.url);
      if (live) await dropLive(id);
    });
  } catch (error) {
    console.warn('[ntp] detection failed', error);
  } finally {
    pending.delete(id);
    render();
  }
}

const dropLive = id => navigator.locks.request('ntp.live', async () => {
  const {'ntp.live': live = {}} = await chrome.storage.local.get('ntp.live');
  if (!live[id]) return;
  delete live[id];
  await chrome.storage.local.set({'ntp.live': live});
});

/** Tells the service worker which sites are worth a look when visited. */
async function saveWanted() {
  const wanted = {};
  if (settings.learn) {
    for (const item of Object.values(items)) {
      if (item.deleted || item.type !== 'site' || item.locked || !item.auto || item.auto.live || item.auto.source === 'tableau') continue;
      if (item.auto.kind === 'wordmark' && item.auto.quality >= 95) continue;
      const {protocol, hostname} = new URL(item.url);
      if (/^https?:$/.test(protocol)) wanted[item.id] = hostname.replace(/^www\./, '');
    }
  }
  const {'ntp.wanted': before = {}} = await chrome.storage.local.get('ntp.wanted');
  if (JSON.stringify(before) !== JSON.stringify(wanted)) await chrome.storage.local.set({'ntp.wanted': wanted});
}

// ---------- actions ----------

const addSite = async (parent = null) => (await import('./adder.js')).open(parent, items, announce);

async function removeItem(id) {
  const {toast} = await import('./ui.js');
  const {name} = viewOf(items, items[id]);
  const folder = items[id].type === 'folder';
  const removed = await store.remove(id);
  toast(folder ? $t`Папка «${name}» удалена` : $t`Плитка «${name}» удалена`, $t('Вернуть'), () => store.undo(removed));
}

const edit = async id => (await import('./editor.js')).open(items[id], () => {
  [...document.querySelectorAll(`.tile[data-id="${id}"]`)].at(-1)?.focus();
});
const showSettings = async () => (await import('./settings-panel.js')).open(settings);

async function combine(dragged, target) {
  const existing = items[target].type === 'folder';
  await store.combine(dragged, target, $t('Папка'));
  announce(existing ? $t('Сайт добавлен в папку') : $t('Создана папка'));
}

async function showFolder(id) {
  const [{openDialog}, {enableDrag}] = await Promise.all([import('./ui.js'), import('./dnd.js')]);
  if (openFolder) return;
  const ui = openDialog(items[id].custom.name || $t('Папка'), {className: 'folder-view', onClose: () => {
    openFolder = null;
    grid.querySelector(`[data-id="${id}"]`)?.focus();
  }});
  const inner = el('div', {class: 'grid', role: 'list'});
  ui.body.dataset.scroll = '';
  ui.body.append(inner);
  const rename = el('button', {type: 'button', class: 'round', 'aria-label': $t('Название и цвет папки'), title: $t('Название и цвет папки'), onclick: () => edit(id)}, '✎');
  ui.heading.after(rename);
  openFolder = {id, grid: inner, heading: ui.heading, close: ui.close, add: addCell(id)};
  bindGrid(inner);
  enableDrag(inner, {
    pinnedCount: () => store.children(items, id).filter(item => item.pinned).length,
    canCombine: () => false,
    onMove: (each, index) => store.move(each, id, index),
    outside: ui.dialog,
    onOutside: each => store.move(each, null, Infinity),
    onEnd: refresh,
  });
  render();
  inner.querySelector('.tile')?.focus();
}

const refresh = async () => { items = await store.readAll(); changed(); };

async function menuFor(id, x, y, tile) {
  const item = items[id];
  if (!item) return;
  const {showMenu} = await import('./ui.js');
  const folder = item.type === 'folder';
  const inside = store.parentOf(items, item);
  const folders = store.children(items).filter(each => each.type === 'folder' && each.id !== inside);
  showMenu([
    ...(folder ? [{label: $t('Открыть'), key: 'Enter', action: () => showFolder(id)}] : [
      {label: $t('Открыть в новой вкладке'), action: () => chrome.tabs.create({url: item.url, active: false})},
      {label: $t('Открыть в новом окне'), action: () => chrome.windows.create({url: item.url})},
      {label: $t('Открыть в режиме инкогнито'), action: () => chrome.windows.create({url: item.url, incognito: true})},
      {label: $t('Копировать адрес'), action: () => navigator.clipboard.writeText(item.url)},
    ]), null,
    {label: folder ? $t('Название и цвет…') : $t('Оформление…'), key: 'F2', action: () => edit(id)},
    {label: item.pinned ? $t('Открепить') : $t('Закрепить'), key: 'P', action: () => store.setPinned(id, !item.pinned)},
    ...(folder ? [{label: $t('Разобрать папку'), action: () => store.ungroup(id)}] : [
      ...(inside ? [{label: $t('Вынести из папки'), action: () => store.move(id, null, Infinity)}]
          : [{label: $t('Новая папка с этим сайтом'), action: () => store.wrap(id, $t('Папка'))}]),
      ...folders.slice(0, 8).map(each => ({label: $t`В папку «${each.custom.name || $t('Папка')}»`, action: () => store.combine(id, each.id)})),
    ]), null,
    {label: $t('Удалить'), key: 'Del', danger: true, action: () => removeItem(id)},
  ], x, y, tile);
}

// ---------- input ----------

function bindGrid(container) {
  container.addEventListener('click', event => {
    const tile = event.target.closest('.tile[data-id]');
    if (!tile) return;
    if (tile.classList.contains('folder')) return showFolder(tile.dataset.id);
    if (event.ctrlKey || event.metaKey || event.shiftKey) return;
    // A page may not follow links to file: and chrome:, but tabs.update may. It
    // also shows the address at once, a link only when the site answers.
    event.preventDefault();
    if (settings.newTab) chrome.tabs.create({url: tile.href});
    else chrome.tabs.update({url: tile.href});
  });
  container.addEventListener('contextmenu', event => {
    const tile = event.target.closest('.tile[data-id]');
    if (!tile) return;
    event.preventDefault();
    event.stopPropagation();
    const r = tile.getBoundingClientRect();
    const keyboard = event.button !== 2;
    menuFor(tile.dataset.id, keyboard ? r.left + 20 : event.clientX, keyboard ? r.top + 20 : event.clientY, tile);
  });
  container.addEventListener('keydown', event => {
    const tile = event.target.closest('.tile');
    if (!tile) return;
    const tiles = [...container.querySelectorAll('.tile')];
    const i = tiles.indexOf(tile);
    const columns = getComputedStyle(container).gridTemplateColumns.split(' ').length;
    const step = {ArrowLeft: -1, ArrowRight: 1, ArrowUp: -columns, ArrowDown: columns}[event.key];
    const {id} = tile.dataset;
    if (step) {
      event.preventDefault();
      if (id && event.ctrlKey && event.shiftKey) return moveByKey(container, id, i + step);
      tiles[Math.max(0, Math.min(tiles.length - 1, i + step))].focus();
    } else if (event.key === 'Home') { event.preventDefault(); tiles[0].focus(); }
    else if (event.key === 'End') { event.preventDefault(); tiles.at(-1).focus(); }
    else if (!id || event.ctrlKey || event.altKey || event.metaKey) return;
    else if (event.key === 'Delete') { event.preventDefault(); (tiles[i + 1] ?? tiles[i - 1])?.focus(); removeItem(id); }
    else if (event.key === 'F2') { event.preventDefault(); edit(id); }
    else if (event.code === 'KeyP') { event.preventDefault(); store.setPinned(id, !items[id].pinned); }
  });
}

async function moveByKey(container, id, index) {
  await store.move(id, container === grid ? null : openFolder.id, Math.max(0, index));
  await refresh();
  container.querySelector(`[data-id="${id}"]`)?.focus();
  announce($t`Место ${[...container.querySelectorAll('.tile')].findIndex(tile => tile.dataset.id === id) + 1}`);
}

bindGrid(grid);
$('settings').addEventListener('click', showSettings);
$('add').addEventListener('click', () => addSite());
$('first').addEventListener('click', () => addSite());
$('search').addEventListener('submit', event => {
  event.preventDefault();
  const query = event.target.q.value.trim();
  if (!query) return;
  // "example.com" typed here is an address, like in the address bar.
  const address = /^(https?:\/\/\S+|[\p{L}\p{N}-]+(\.[\p{L}\p{N}-]+)*\.\p{L}{2,}(\/\S*)?)$/iu.test(query) && store.normalizeUrl(query);
  chrome.tabs.update({url: address || searchUrl(settings, query)});
});
addEventListener('contextmenu', async event => {
  if (event.target.closest('.tile, dialog, input, .menu')) return;
  event.preventDefault();
  const {showMenu} = await import('./ui.js');
  showMenu([
    {label: $t('Добавить сайт…'), action: () => addSite()},
    {label: $t('Создать папку'), action: () => store.add({type: 'folder', name: $t('Папка')})},
    {label: $t('Настройки новой вкладки…'), action: showSettings},
  ], event.clientX, event.clientY);
});
// A link dropped on the page becomes a tile.
addEventListener('dragover', event => {
  if (event.dataTransfer.types.includes('text/uri-list') && !event.target.closest('dialog')) event.preventDefault();
});
addEventListener('drop', event => {
  if (event.target.closest('dialog')) return;
  const url = store.normalizeUrl(event.dataTransfer.getData('text/uri-list').split('\n').find(line => line && line[0] !== '#'));
  if (!url) return;
  event.preventDefault();
  store.add({url});
});

// ---------- start ----------

matchMedia('(prefers-color-scheme: dark)').addEventListener('change', window.ntpTint);

if (snapshot) {
  settings = complete(snapshot.settings);
  applySettings();
  fill(grid, snapshot.views, id => snapshot.images[id] ?? assetUrl(id), wantsAdd(snapshot.views.length) ? rootAdd : null);
  $('empty').hidden = snapshot.views.length > 0;
  // Pictures take a moment to load even from memory. The grid appears whole.
  const pictures = [...grid.querySelectorAll('img[src]')];
  for (const mask of grid.querySelectorAll('.mask')) {
    const picture = new Image();
    picture.src = mask.style.getPropertyValue('--mask').slice(5, -2);
    if (picture.src) pictures.push(picture);
  }
  grid.classList.add('arriving');
  Promise.race([Promise.allSettled(pictures.map(each => each.decode())), new Promise(done => setTimeout(done, 250))])
      .then(() => { grid.classList.remove('arriving'); performance.mark('ntp-whole'); });
}
performance.mark('ntp-first-tiles');

async function start() {
  [items, settings] = await Promise.all([store.readAll(), settingsStore.load('ntp', DEFAULTS)]);
  settings = complete(settings);
  if (shuffles()) await (settings.shuffle === 'start' || !look ? lookOfSession() : chrome.storage.session.set({'ntp.look': look}));
  applySettings();
  changed();
  performance.mark('ntp-ready');

  store.onChange(next => {
    items = next;
    changed();
    planDetection();
    saveWanted();
  });
  settingsStore.onChange('ntp', next => {
    settings = complete(next);
    applySettings();
    changed();
    saveWanted();
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && Object.keys(changes['ntp.live']?.newValue ?? {}).length) planDetection();
  });
  const {enableDrag} = await import('./dnd.js');
  enableDrag(grid, {
    pinnedCount: () => store.children(items).filter(item => item.pinned).length,
    canCombine: (dragged, target) => items[dragged]?.type === 'site' && !items[dragged].pinned && Boolean(items[target]),
    onMove: (id, index) => store.move(id, null, index),
    onCombine: combine,
    outside: null,
    onEnd: refresh,
  });
  if (location.hash === '#settings') showSettings();
  requestIdleCallback(() => {
    planDetection();
    saveWanted();
    const used = store.referencedAssets(items);
    if (settings.background.asset) used.add(settings.background.asset);
    collectGarbage(used).catch(() => {});
    import('../hints/card.js').then(hints => hints.start(store.children(items).length > 0)).catch(error => console.warn('[ntp] tips', error));
  }, {timeout: 1500});
}
start();
