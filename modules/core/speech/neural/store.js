// Model files live in the Cache API: outside the extension package, removable
// from the settings page, never loaded until the neural voice is used.
import '../../shared/t.js';
import {BASE, FILES, MODEL, REVISION, TOTAL_BYTES} from './files.js';

const CACHE = `vela-tts-${MODEL}-${REVISION.slice(0, 8)}`;
const keyOf = path => `https://model.vela.invalid/${MODEL}/${path}`;

export async function status() {
  if (!await caches.has(CACHE)) return {installed: false, bytes: 0, total: TOTAL_BYTES};
  const cache = await caches.open(CACHE);
  let bytes = 0;
  for (const file of FILES) {
    if (await cache.match(keyOf(file.path))) bytes += file.size;
  }
  return {installed: bytes === TOTAL_BYTES, bytes, total: TOTAL_BYTES};
}

export async function read(path) {
  const response = await (await caches.open(CACHE)).match(keyOf(path));
  if (!response) throw new Error($t('Нейросетевой голос не загружен'));
  return response;
}

export const remove = () => caches.delete(CACHE);

// Finished files survive an interrupted download; the next call continues with
// the missing ones.
export async function install({base = BASE, signal, onProgress = () => {}} = {}) {
  const cache = await caches.open(CACHE);
  let done = 0;
  for (const file of FILES) {
    if (await cache.match(keyOf(file.path))) {
      onProgress(done += file.size, TOTAL_BYTES);
      continue;
    }
    const response = await fetch(base + file.path, {signal, credentials: 'omit', cache: 'no-store'});
    if (!response.ok) throw new Error($t`Сервер моделей ответил ${response.status}`);
    const data = new Uint8Array(file.size);
    let offset = 0;
    for await (const chunk of response.body) {
      if (offset + chunk.length > file.size) throw new Error($t('Размер файла модели не совпал'));
      data.set(chunk, offset);
      offset += chunk.length;
      onProgress(done + offset, TOTAL_BYTES);
    }
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
    const hex = Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
    if (offset !== file.size || hex !== file.sha256) {
      throw new Error($t('Контрольная сумма файла модели не совпала'));
    }
    await cache.put(keyOf(file.path), new Response(data, {
      headers: {'content-type': 'application/octet-stream', 'content-length': String(file.size)}}));
    done += file.size;
  }
}
