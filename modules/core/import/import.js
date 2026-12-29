// Moves data from another browser on this computer. Nothing is changed there.
import * as store from '../ntp/store.js';
import {addresses, onlyNew, readBookmarks, readTablo, siteKey} from './merge.js';

const HISTORY = 'import.history';  // {[browser/profile]: when its history was copied}

/** Other browsers with something to take, see velaPrivate.findBrowsers. */
export const browsers = async () => await chrome.velaPrivate?.findBrowsers?.() ?? [];

const flat = nodes => nodes.flatMap(node => [node, ...flat(node.children ?? [])]);

async function addBookmarks(found, progress) {
  const [top] = await chrome.bookmarks.getTree();
  const known = new Set(flat([top]).map(node => node.url).filter(Boolean));
  let done = 0;
  const fresh = Object.entries(found).map(([root, nodes]) => [root, onlyNew(nodes, known)]);
  const total = fresh.flatMap(([, nodes]) => addresses(nodes)).length;
  const put = async (parentId, nodes) => {
    const here = await chrome.bookmarks.getChildren(parentId);
    for (const {title, url, children} of nodes) {
      if (url) {
        // An address that Velum refuses must not stop the others.
        await chrome.bookmarks.create({parentId, title, url}).then(() => { done++; }, () => {});
        if (done % 25 === 0) progress(done, total);
        continue;
      }
      const folder = here.find(each => !each.url && each.title === title) ?? await chrome.bookmarks.create({parentId, title});
      await put(folder.id, children);
    }
  };
  for (const [root, nodes] of fresh) {
    const parent = top.children.find(each => each.folderType === root && !each.syncing) ?? top.children.find(each => each.folderType === root);
    if (parent) await put(parent.id, nodes);
  }
  return done;
}

async function addTiles(tiles) {
  const have = new Set(Object.values(await store.readAll()).filter(item => item.url && !item.deleted).map(item => siteKey(item.url)));
  let added = 0;
  for (const {url: address, title} of tiles) {
    const url = store.normalizeUrl(address);
    if (!url || have.has(siteKey(url))) continue;
    have.add(siteKey(url));
    await store.add({url, ...(title && {name: title})});
    added++;
  }
  return added;
}

/**
 * what: {bookmarks, history, tiles}. Result: how many of each were added; a part
 * that failed is in `failed`, the others are done all the same.
 */
export async function run(browser, profile, what, progress = () => {}) {
  const result = {failed: []};
  const data = await chrome.velaPrivate.readBrowser(browser, profile);
  const found = readBookmarks(data.bookmarks, browser);
  const part = async (name, work) => {
    if (!what[name]) return;
    progress(name);
    try { result[name] = await work(); } catch (error) {
      console.warn(`[import] ${name}:`, error.message);
      result.failed.push(name);
    }
  };
  await part('bookmarks', () => addBookmarks(found, (done, total) => progress('bookmarks', done, total)));
  await part('tiles', () => addTiles([...readTablo(Uint8Array.fromBase64(data.tablo)).map(url => ({url})), ...data.links]));
  await part('history', async () => {
    const {[HISTORY]: before = {}} = await chrome.storage.local.get(HISTORY);
    const key = `${browser}/${profile}`, now = Date.now();
    const pages = await chrome.velaPrivate.importHistory(browser, profile, before[key] ?? 0, Object.values(found).flatMap(addresses));
    await chrome.storage.local.set({[HISTORY]: {...before, [key]: now}});
    return pages;
  });
  return result;
}
