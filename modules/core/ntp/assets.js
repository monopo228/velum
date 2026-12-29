// Immutable image store in IndexedDB: {id: sha256 hex, blob, at}.
let opening;
function open() {
  return opening ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('ntp', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('assets', {keyPath: 'id'});
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => { opening = undefined; reject(request.error); };
  });
}

async function run(mode, action) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('assets', mode);
    const request = action(transaction.objectStore('assets'));
    transaction.oncomplete = () => resolve(request?.result);
    transaction.onerror = transaction.onabort = () => reject(transaction.error);
  });
}

export async function putAsset(blob) {
  const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
  const id = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
  await run('readwrite', store => store.put({id, blob, at: Date.now()}));
  return id;
}

export async function getAsset(id) {
  return (await run('readonly', store => store.get(id)))?.blob ?? null;
}

const urls = new Map();
/** Object URL of an asset, cached for the life of the page. */
export function assetUrl(id) {
  if (!urls.has(id)) {
    urls.set(id, getAsset(id).then(blob => {
      if (!blob) urls.delete(id);
      return blob ? URL.createObjectURL(blob) : null;
    }));
  }
  return urls.get(id);
}

/** Removes images nobody refers to. Recent ones may belong to an open editor. */
export async function collectGarbage(used, minAge = 24 * 3600 * 1000) {
  const limit = Date.now() - minAge;
  await run('readwrite', store => {
    const request = store.openCursor();
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) return;
      if (!used.has(cursor.value.id) && cursor.value.at < limit) cursor.delete();
      cursor.continue();
    };
  });
}
