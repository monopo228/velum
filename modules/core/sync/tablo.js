// The start page. Its tiles were made for this: every tile knows when it was
// changed, store.mergeAll() puts two sets together.
import * as store from '../ntp/store.js';
import {getAsset, putAsset} from '../ntp/assets.js';

export const read = () => store.readAll();

/** First time on this device: the same site twice is of no use to anybody. */
export function join(local, remote, now = Date.now()) {
  const live = Object.values(remote).filter(item => !item.deleted);
  if (!live.length) return {};
  const known = new Set(live.map(item => item.url).filter(Boolean));
  const changed = {};
  let state = {...remote};
  for (const pinned of [true, false]) {
    for (const item of store.children(local).filter(each => each.pinned === pinned && !(each.id in remote))) {
      const inside = item.type === 'folder' ? store.children(local, item.id).filter(each => !(each.id in remote)) : [];
      const fresh = inside.filter(each => !known.has(each.url));
      for (const each of inside) if (!fresh.includes(each)) changed[each.id] = store.tombstone(each, now);
      if (item.type === 'folder' ? !fresh.length : known.has(item.url)) {
        changed[item.id] = store.tombstone(item, now);
        continue;
      }
      // Behind the tiles that are already there, in the old order.
      Object.assign(changed, store.place({...state, [item.id]: item}, item.id, null, Infinity, now));
      state = {...state, ...changed};
    }
  }
  return changed;
}

export const apply = items => store.applyRemote(items);
export const merge = store.mergeAll;

/** Pictures: ids of those that the tiles use. */
export const pictures = items => store.referencedAssets(Object.fromEntries(Object.entries(items).filter(([, item]) => !item.deleted)));

export async function readPicture(id) {
  const blob = await getAsset(id);
  if (!blob) return null;
  const type = new TextEncoder().encode(blob.type).slice(0, 255);
  const bytes = new Uint8Array(1 + type.length + blob.size);
  bytes[0] = type.length;
  bytes.set(type, 1);
  bytes.set(new Uint8Array(await blob.arrayBuffer()), 1 + type.length);
  return bytes;
}

export async function writePicture(id, bytes) {
  const start = 1 + bytes[0];
  const stored = await putAsset(new Blob([bytes.slice(start)], {type: new TextDecoder().decode(bytes.slice(1, start))}));
  if (stored !== id) throw new Error('another picture');
}
