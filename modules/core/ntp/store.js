// Tile data model. This file is the contract with the sync module.
//
// chrome.storage.local["ntp.items"] = {[id]: Item}
//
// Item (site):
//   id          string   UUID, never reused, identical on every device
//   type        'site'
//   url         string
//   parent      string|null  folder id; null means the top level
//   order       string   fractional index: siblings sort by plain string
//                        comparison, so a move rewrites one item only
//   pinned      boolean  pinned siblings always come first
//   locked      boolean  the look is frozen: automatic detection must not run
//   custom      object   user overrides, each key optional:
//                        name, showName, logo, ratio, mono, bg, bgImage, fg, scale
//   auto        object|null  output of the design engine, replaced as a whole:
//                        v, kind, logo, ratio, mono, bg, fg, name, showName,
//                        palette, source, quality, live, error
//   autoAt      number   when `auto` was produced (ms)
//   createdAt   number
//   modifiedAt  number   last user edit of anything except `auto`; strictly
//                        grows for one item, even if the clock goes back
// Item (folder): same fields; type 'folder', no url and auto; custom holds
//   name and bg. Folders do not nest.
// Tombstone: {id, type, deleted: true, modifiedAt}. Kept for TOMBSTONE_TTL.
//
// `logo` and `bgImage` are asset ids: the SHA-256 of the bytes, see assets.js.
// Assets are immutable, so sync copies missing ids and never merges them.
//
// Merging (mergeItem): the record with the greater modifiedAt wins, with a
// deterministic tie-break. `auto` is merged separately by autoAt, so that a
// background re-detection on one device cannot undo a rename on another one.
// A child whose folder is deleted or missing is shown at the top level.
//
// The sync module needs: readAll(), applyRemote(items), onChange(), and
// referencedAssets(items) with getAsset/putAsset from assets.js.

export const KEY = 'ntp.items';
export const TOMBSTONE_TTL = 180 * 24 * 3600 * 1000;

const DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

// ---------- fractional index ----------

/** A key strictly between a and b; null means an open end. */
export function between(a, b) {
  if (a !== null && b !== null && a >= b) throw new Error('between: a >= b');
  if (b === null) return after(a);
  return midpoint(a ?? '', b);
}

function after(a) {
  // Fixed-width increment: appending many tiles keeps keys short.
  if (!a) return 'V001';
  let number = 0;
  for (let i = 0; i < 4; i++) number = number * 62 + Math.max(0, DIGITS.indexOf(a[i] ?? '0'));
  number++;
  if (number % 62 === 0) number++;
  if (number >= 62 ** 4) return midpoint(a, null);
  let key = '';
  for (let i = 0; i < 4; i++) {
    key = DIGITS[number % 62] + key;
    number = Math.floor(number / 62);
  }
  return key;
}

function midpoint(a, b) {
  if (b !== null) {
    let n = 0;
    while (n < b.length && (a[n] ?? '0') === b[n]) n++;
    if (n > 0) return b.slice(0, n) + midpoint(a.slice(n), b.slice(n));
  }
  const low = a ? DIGITS.indexOf(a[0]) : 0;
  const high = b ? DIGITS.indexOf(b[0]) : DIGITS.length;
  if (high - low > 1) return DIGITS[Math.round((low + high) / 2)];
  if (b && b.length > 1) return b[0];
  return DIGITS[low] + midpoint(a.slice(1), null);
}

// ---------- pure operations on the item map ----------

const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

export function parentOf(items, item) {
  const folder = item.parent && items[item.parent];
  return folder && !folder.deleted && folder.type === 'folder' ? item.parent : null;
}

/** Live children of a folder (null: top level) in display order. */
export function children(items, parent = null) {
  return Object.values(items)
      .filter(item => !item.deleted && parentOf(items, item) === parent)
      .sort((a, b) => Number(b.pinned) - Number(a.pinned) ||
                      compare(a.order, b.order) || compare(a.id, b.id));
}

export function touch(item, patch, now = Date.now()) {
  return {...item, ...patch, modifiedAt: Math.max(now, (item.modifiedAt ?? 0) + 1)};
}

export function normalizeUrl(input) {
  let text = String(input ?? '').trim();
  if (!text) return null;
  if (!/^[a-z][a-z0-9+.-]*:/i.test(text) || /^[^/:]+:\d+(\/|$)/.test(text)) text = `${/^(localhost|[\d.]+|\[[\da-f:]+\])(:|\/|$)/i.test(text) ? 'http' : 'https'}://${text}`;
  try {
    const url = new URL(text);
    if (!/^(https?|file|chrome|vela|ftp):$/.test(url.protocol)) return null;
    if (/^https?:$/.test(url.protocol) && !/\.|^localhost$|^\[/.test(url.hostname)) return null;
    return url.href;
  } catch {
    return null;
  }
}

export function createItem(items, {type = 'site', url, name, parent = null, pinned = false}, now = Date.now()) {
  const siblings = children(items, parent).filter(item => item.pinned === pinned);
  const custom = {};
  if (name) custom.name = name;
  const item = {
    id: crypto.randomUUID(), type, parent, pinned, locked: false, custom,
    order: between(siblings.at(-1)?.order ?? null, null),
    createdAt: now, modifiedAt: now,
  };
  return type === 'folder' ? item : {...item, url, auto: null, autoAt: 0};
}

/**
 * Places an item at `index` among its new siblings (the item itself excluded).
 * Pinned and ordinary tiles are separate groups; the index is clamped to the
 * item's own group. Returns the changed items.
 */
export function place(items, id, parent, index, now = Date.now()) {
  const item = items[id];
  if (!item || item.deleted) return {};
  if (item.type === 'folder') parent = null;
  const siblings = children(items, parent).filter(other => other.id !== id);
  const pinnedCount = siblings.filter(other => other.pinned).length;
  const group = siblings.filter(other => other.pinned === item.pinned);
  const at = Math.max(0, Math.min(group.length, item.pinned ? index : index - pinnedCount));
  const low = group[at - 1]?.order ?? null;
  const high = group[at]?.order ?? null;
  if (low === null || high === null || low < high) {
    return {[id]: touch(item, {parent, order: between(low, high)}, now)};
  }
  // Two devices inserted at the same spot and produced equal keys: renumber.
  const changed = {};
  let order = null;
  for (const other of [...group.slice(0, at), item, ...group.slice(at)]) {
    order = between(order, null);
    changed[other.id] = touch(other, other === item ? {parent, order} : {order}, now);
  }
  return changed;
}

export function tombstone(item, now = Date.now()) {
  return {id: item.id, type: item.type, deleted: true, modifiedAt: Math.max(now, item.modifiedAt + 1)};
}

/** Deletes an item; a folder takes its children along. */
export function removal(items, id, now = Date.now()) {
  const item = items[id];
  if (!item || item.deleted) return {};
  const doomed = item.type === 'folder' ? [item, ...children(items, id)] : [item];
  return Object.fromEntries(doomed.map(each => [each.id, tombstone(each, now)]));
}

export function dropOldTombstones(items, now = Date.now()) {
  return Object.fromEntries(Object.entries(items).filter(
      ([, item]) => !item.deleted || now - item.modifiedAt < TOMBSTONE_TTL));
}

export function mergeItem(a, b) {
  if (!a || !b) return a ?? b;
  let winner = a;
  if (b.modifiedAt !== a.modifiedAt) winner = b.modifiedAt > a.modifiedAt ? b : a;
  else if (Boolean(a.deleted) !== Boolean(b.deleted)) winner = a.deleted ? a : b;
  else if (stable({...b, auto: 0, autoAt: 0}) > stable({...a, auto: 0, autoAt: 0})) winner = b;
  if (winner.deleted || winner.type !== 'site') return winner;
  const [x, y] = [a, b].filter(each => !each.deleted && each.url === winner.url);
  let fresher = x;
  if (y) {
    fresher = (y.autoAt ?? 0) !== (x.autoAt ?? 0)
        ? ((y.autoAt ?? 0) > (x.autoAt ?? 0) ? y : x)
        : (stable(y.auto) > stable(x.auto) ? y : x);
  }
  return {...winner, auto: fresher.auto ?? null, autoAt: fresher.autoAt ?? 0};
}

export function mergeAll(local, remote) {
  const result = {...local};
  for (const [id, item] of Object.entries(remote)) result[id] = mergeItem(result[id], item);
  return result;
}

function stable(value) {
  return JSON.stringify(value, (key, v) => v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([x], [y]) => compare(x, y))) : v) ?? '';
}

export function referencedAssets(items) {
  const ids = new Set();
  for (const item of Object.values(items)) {
    for (const look of [item.auto, item.custom]) {
      if (look?.logo) ids.add(look.logo);
      if (look?.bgImage) ids.add(look.bgImage);
    }
  }
  return ids;
}

/** What to draw: user overrides on top of the automatic design. */
export function lookOf(item) {
  const look = {kind: 'text', logo: null, ratio: 1, mono: false, bg: null, fg: null, scale: 1,
                name: hostName(item.url), showName: true, ...item.auto};
  const custom = item.custom ?? {};
  // A new background invalidates the automatic foreground; tile.js picks one.
  if (custom.bg) look.fg = null;
  if ('logo' in custom) {
    look.kind = custom.logo ? 'custom' : 'text';
    look.mono = false;
    look.showName = !custom.logo;
    look.px = null;
  }
  return {...look, ...custom};
}

export function hostName(url) {
  try {
    const {hostname, protocol, pathname} = new URL(url);
    if (!hostname) return decodeURIComponent(pathname.split('/').filter(Boolean).pop() ?? protocol);
    return hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

// ---------- storage ----------

export async function readAll() {
  return (await chrome.storage.local.get(KEY))[KEY] ?? {};
}

let queue = Promise.resolve();
function exclusive(task) {
  // Several new tabs, the service worker and sync write the same key.
  if (globalThis.navigator?.locks) return navigator.locks.request(KEY, task);
  const result = queue.then(task);
  queue = result.catch(() => {});
  return result;
}

/** Runs change(items) -> {[id]: item} atomically and stores the result. */
export function transact(change) {
  return exclusive(async () => {
    const items = await readAll();
    const changed = change(items) ?? {};
    if (Object.keys(changed).length) {
      await chrome.storage.local.set({[KEY]: dropOldTombstones({...items, ...changed})});
    }
    return changed;
  });
}

export async function add(options) {
  let created;
  await transact(items => {
    created = createItem(items, options);
    return {[created.id]: created};
  });
  return created;
}

export const update = (id, patch) => transact(items =>
  items[id] && !items[id].deleted ? {[id]: touch(items[id], patch)} : {});

export const move = (id, parent, index) => transact(items => place(items, id, parent, index));

export const setPinned = (id, pinned) => transact(items => {
  const item = items[id];
  if (!item || item.deleted) return {};
  const group = children(items, parentOf(items, item)).filter(other => other.pinned === pinned && other.id !== id);
  // Pinning appends to the pinned tiles, unpinning goes right after them.
  const order = pinned || !group.length || group[0].order <= '0'
      ? between(group.at(-1)?.order ?? null, null) : between(null, group[0].order);
  return {[id]: touch(item, {pinned, order})};
});

/** Returns the removed items, for undo(). */
export async function remove(id) {
  let removed = [];
  await transact(items => {
    const changed = removal(items, id);
    removed = Object.keys(changed).map(each => items[each]);
    return changed;
  });
  return removed;
}

export const undo = removed => transact(items => Object.fromEntries(
    removed.map(item => [item.id, touch({...item, modifiedAt: items[item.id]?.modifiedAt ?? item.modifiedAt}, {})])));

/** Puts `dragged` on `target`: joins a folder, or makes one from two sites. */
export const combine = (dragged, target, name) => transact(items => {
  const into = items[target];
  const item = items[dragged];
  if (!into || into.deleted || !item || item.deleted || item.type === 'folder') return {};
  if (into.type === 'folder') {
    const loose = {...items, [dragged]: {...item, pinned: false}};
    return place(loose, dragged, target, Infinity);
  }
  const folder = {...createItem(items, {type: 'folder', name}), order: into.order, pinned: into.pinned};
  return {
    [folder.id]: folder,
    [target]: touch(into, {parent: folder.id, pinned: false, order: 'V001'}),
    [dragged]: touch(item, {parent: folder.id, pinned: false, order: 'V002'}),
  };
});

/** Makes a new folder in place of a top-level site and puts the site inside. */
export const wrap = (id, name) => transact(items => {
  const item = items[id];
  if (!item || item.deleted || item.type === 'folder') return {};
  const folder = {...createItem(items, {type: 'folder', name}), order: item.order, pinned: item.pinned};
  return {[folder.id]: folder, [id]: touch(item, {parent: folder.id, pinned: false, order: 'V001'})};
});

/** Dissolves a folder: its tiles return to the top level in its place. */
export const ungroup = id => transact(items => {
  const folder = items[id];
  if (!folder || folder.deleted) return {};
  let state = {...items};
  const changed = {};
  const apply = patch => { Object.assign(changed, patch); state = {...state, ...patch}; };
  const inside = children(items, id);
  let index = children(items).findIndex(item => item.id === id);
  for (const item of inside) {
    if (folder.pinned) state[item.id] = {...state[item.id], pinned: true};
    apply(place(state, item.id, null, index++));
  }
  apply({[id]: tombstone(folder)});
  return changed;
});

/** Stores an engine result. Never touches a locked tile. */
export const setAuto = (id, auto, url) => transact(items => {
  const item = items[id];
  if (!item || item.deleted || item.locked || item.url !== url) return {};
  return {[id]: {...item, auto, autoAt: Math.max(Date.now(), (item.autoAt ?? 0) + 1)}};
});

export const applyRemote = remote => transact(items => {
  const merged = mergeAll(items, remote);
  return Object.fromEntries(Object.entries(merged).filter(
      ([id, item]) => stable(item) !== stable(items[id])));
});

export function onChange(callback) {
  const listener = (changes, area) => {
    if (area === 'local' && changes[KEY]) callback(changes[KEY].newValue ?? {});
  };
  chrome.storage.onChanged.addListener(listener);
  return () => chrome.storage.onChanged.removeListener(listener);
}
