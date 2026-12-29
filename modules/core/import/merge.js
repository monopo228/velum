// What comes from another browser, without touching this one: pure functions.

import '../shared/t.js';
const FOLDERS = {bookmark_bar: 'bookmarks-bar', other: 'other', synced: 'other', mobile: 'other'};
const web = url => typeof url === 'string' && /^(https?|ftp|file):/i.test(url);

/**
 * texts: files with bookmarks of a Chromium browser. Result: {'bookmarks-bar':
 * [node], other: [node]}, a node is {title, url} or {title, children}.
 */
export function readBookmarks(texts, browser) {
  const result = {'bookmarks-bar': [], other: []};
  const clean = node => {
    if (node?.type === 'url') return web(node.url) ? {title: String(node.name ?? ''), url: node.url} : null;
    if (!Array.isArray(node?.children)) return null;
    return {title: String(node.name || $t('Папка')), children: node.children.map(clean).filter(Boolean)};
  };
  for (const text of texts) {
    let roots;
    try { ({roots} = JSON.parse(text)); } catch { continue; }
    for (const [name, root] of Object.entries(roots ?? {})) {
      const folder = clean(root);
      if (!folder?.children.length) continue;
      if (FOLDERS[name]) result[FOLDERS[name]].push(...folder.children);
      // Collections of Yandex Browser and whatever else others have invented.
      else result.other.push({title: name === 'collections' ? $t('Коллекции') : folder.title, children: folder.children});
    }
  }
  if (!Object.values(result).flat().length && texts.length) console.info(`[import] no bookmarks in ${browser}`);
  return result;
}

export const addresses = nodes => nodes.flatMap(node => node.url ? [node.url] : addresses(node.children));

/** The same without pages that are bookmarked here already, and without folders that this leaves empty. */
export function onlyNew(nodes, known) {
  const result = [];
  for (const node of nodes) {
    if (node.url) {
      if (known.has(node.url)) continue;
      known.add(node.url);
      result.push(node);
    } else {
      const children = onlyNew(node.children, known);
      if (children.length) result.push({...node, children});
    }
  }
  return result;
}

/** Fields of a protocol buffer: [[number, value]]. Throws on anything else. */
function fields(bytes) {
  const result = [];
  let i = 0;
  const number = () => {
    let value = 0, factor = 1;
    for (let n = 0; n < 10; n++) {
      if (i >= bytes.length) throw new RangeError('cut off');
      const byte = bytes[i++];
      value += (byte & 127) * factor;
      if (byte < 128) return value;
      factor *= 128;
    }
    throw new RangeError('too long');
  };
  while (i < bytes.length) {
    const tag = number(), kind = tag % 8;
    if (kind === 0) { result.push([(tag - kind) / 8, number()]); continue; }
    const size = {1: 8, 5: 4}[kind] ?? (kind === 2 ? number() : NaN);
    if (!(i + size <= bytes.length)) throw new RangeError('cut off');
    result.push([(tag - kind) / 8, bytes.subarray(i, i += size)]);
  }
  return result;
}
const field = (bytes, wanted) => {
  const value = fields(bytes).find(([number]) => number === wanted)?.[1];
  if (!(value instanceof Uint8Array)) throw new TypeError('no such field');
  return value;
};

/** Addresses of the tiles of Yandex Browser in their order. */
export function readTablo(bytes) {
  const urls = [];
  let items = [];
  try { items = fields(bytes).filter(([number]) => number === 2); } catch { return urls; }
  for (const [, item] of items) {
    try {
      const url = new TextDecoder('utf-8', {fatal: true}).decode(field(field(item, 1), 1));
      if (/^https?:\/\//.test(url)) urls.push(url);
    } catch { /* A tile of another kind. */ }
  }
  return urls;
}

/** One site is one tile, whether with www or without. */
export const siteKey = url => {
  const {hostname, pathname, search} = new URL(url);
  return hostname.replace(/^www\./, '') + pathname.replace(/\/$/, '') + search;
};
