// Pictures as files. Used by the window and by the service worker.
import '../shared/t.js';
const EXTENSIONS = {'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/avif': 'avif', 'image/svg+xml': 'svg', 'image/bmp': 'bmp'};

/** A name Windows accepts, made from a page title. */
export function fileName(title, type) {
  const name = (title ?? '').replace(/[\\/:*?"<>|~\u0000-\u001f\u200b-\u200f\u202a-\u202e]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100).replace(/[. ]+$/, '').replace(/^\.+/, '');
  const safe = !name || /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(name) ? $t('Картинка') : name;
  return `${safe}.${EXTENSIONS[type] ?? 'jpg'}`;
}

/** Saves the first of the addresses that gives a picture. */
export async function savePicture(urls, title) {
  let last = new Error('no address');
  for (const url of new Set(urls.filter(Boolean))) {
    // The headers tell enough, the rest is left to the download.
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), 15000);
    try {
      const response = await fetch(url, {credentials: 'include', signal: abort.signal});
      const type = response.headers.get('content-type')?.split(';')[0].trim() ?? '';
      if (!response.ok || !/^image\//.test(type)) throw new Error(`HTTP ${response.status} ${type}`);
      return await chrome.downloads.download({url, filename: fileName(title, type), conflictAction: 'uniquify'});
    } catch (error) {
      last = error;
    } finally {
      clearTimeout(timer);
      abort.abort();
    }
  }
  throw last;
}

/** The first of the addresses that gives a picture. convert: as PNG. */
export async function loadPicture(urls, {credentials = 'include', convert = false} = {}) {
  let last = new Error('no address');
  for (const url of new Set(urls.filter(Boolean))) {
    try {
      const response = await fetch(url, {credentials, signal: AbortSignal.timeout(30000)});
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      let blob = await response.blob();
      if (!/^image\//.test(blob.type)) throw new Error(`not a picture: ${blob.type}`);
      if (convert) blob = await toPng(blob);
      return {url, blob};
    } catch (error) {
      last = error;
    }
  }
  throw last;
}

/** The clipboard of Windows takes PNG only. */
export async function toPng(blob) {
  const bitmap = await createImageBitmap(blob);
  // An original of 100 megapixels would only hang the program it is pasted into.
  const scale = Math.min(1, 3000 / Math.max(bitmap.width, bitmap.height));
  const canvas = new OffscreenCanvas(Math.round(bitmap.width * scale), Math.round(bitmap.height * scale));
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return canvas.convertToBlob({type: 'image/png'});
}
