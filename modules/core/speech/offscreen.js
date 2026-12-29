// Plays neural speech. Lives only while it is needed: after a few idle minutes
// it closes itself, which also frees the model memory.
import '../shared/t.js';
const IDLE_MS = 3 * 60 * 1000;
const IDLE_WITHOUT_MODEL_MS = 20 * 1000;  // Opened only to read the clipboard.
const CACHE_LIMIT = 8;

const audio = new Audio();
audio.preservesPitch = true;
const cache = new Map();  // request key -> promise of {url, seconds, synthMs, provider}
let installing, ocr, worker, nextId = 0, turn = 0, wantPaused = false, idleTimer, finish;
const waiting = new Map();

function touch() {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => window.close(), worker || ocr?.busy() ? IDLE_MS : IDLE_WITHOUT_MODEL_MS);
}

function synthesize(request) {
  if (!worker) {
    worker = new Worker('neural/worker.js', {type: 'module', name: $t.language});
    touch();
    worker.onmessage = ({data}) => {
      const {resolve, reject} = waiting.get(data.id);
      waiting.delete(data.id);
      if (data.error) reject(new Error(data.error));
      else resolve(data);
    };
    worker.onerror = event => {
      for (const {reject} of waiting.values()) reject(new Error(event.message || $t('Сбой нейросетевого голоса')));
      waiting.clear();
      worker = undefined;
    };
  }
  return new Promise((resolve, reject) => {
    const id = ++nextId;
    waiting.set(id, {resolve, reject});
    worker.postMessage({id, ...request});
  });
}

function clip(request) {
  const key = JSON.stringify([request.voice, request.lang, request.text]);
  let entry = cache.get(key);
  if (!entry) {
    entry = synthesize({text: request.text, lang: request.lang, voice: request.voice})
        .then(({samples, sampleRate, synthMs, provider}) => ({
          url: URL.createObjectURL(wav(samples, sampleRate)),
          seconds: samples.length / sampleRate, synthMs, provider}));
    entry.catch(() => cache.delete(key));
  }
  cache.delete(key);
  cache.set(key, entry);
  if (cache.size > CACHE_LIMIT) {
    const [oldest, old] = cache.entries().next().value;
    cache.delete(oldest);
    old.then(({url}) => URL.revokeObjectURL(url), () => {});
  }
  return entry;
}

function wav(samples, sampleRate) {
  const view = new DataView(new ArrayBuffer(44 + samples.length * 2));
  const ascii = (offset, text) => [...text].forEach((c, i) => view.setUint8(offset + i, c.charCodeAt(0)));
  ascii(0, 'RIFF'); view.setUint32(4, 36 + samples.length * 2, true); ascii(8, 'WAVEfmt ');
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true); view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  ascii(36, 'data'); view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, samples[i])) * 32767, true);
  }
  return new Blob([view], {type: 'audio/wav'});
}

const handlers = {
  async speak({rate, volume, ...request}) {
    const mine = ++turn;
    finish?.();
    audio.pause();
    wantPaused = false;
    const {url, seconds, synthMs, provider} = await clip(request);
    if (mine !== turn) return {stopped: true};
    const over = new Promise((resolve, reject) => {
      finish = resolve;
      audio.onended = resolve;
      audio.onerror = () => reject(new Error($t('Не удалось воспроизвести звук')));
    });
    if (seconds > 0) {
      audio.src = url;
      audio.volume = volume;
      audio.defaultPlaybackRate = audio.playbackRate = rate;
      if (!wantPaused) await audio.play();
      await over;
    }
    return {seconds, synthMs, provider, stopped: mine !== turn};
  },
  prepare({requests}) { requests.forEach(request => clip(request).catch(() => {})); },
  pause() { wantPaused = true; audio.pause(); },
  resume() {
    wantPaused = false;
    if (audio.src && !audio.ended) return audio.play();
  },
  rate({rate}) { audio.defaultPlaybackRate = audio.playbackRate = rate; },
  stop() { turn++; audio.pause(); audio.removeAttribute('src'); finish?.(); },
  async recognize({pixels}) {
    ocr ??= await import('../images/ocr.js');
    const alive = setInterval(touch, 5000);
    try {
      return await ocr.recognize(new Blob([Uint8Array.fromBase64(pixels)]));
    } finally { clearInterval(alive); }
  },
  // The rest of the model, however long it takes: this page closes when idle,
  // the service worker would be stopped much earlier.
  install() {
    installing ??= (async () => {
      const alive = setInterval(touch, 5000);
      try {
        const store = await import('./neural/store.js');
        await store.install();
      } finally {
        clearInterval(alive);
        installing = undefined;
      }
    })();
    return installing;
  },
  position() { return {time: audio.currentTime, paused: audio.paused, duration: audio.duration}; },
};

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  const handler = message?.target === 'speech-offscreen' && handlers[message.type];
  if (!handler) return false;
  touch();
  const {target, type, ...payload} = message;
  Promise.resolve().then(() => handler(payload)).then(
      result => reply({ok: true, result: result ?? null}),
      error => reply({ok: false, error: String(error?.message ?? error)}));
  return true;
});
// A paused article must not lose its place, so silence counts, pauses do not.
audio.ontimeupdate = touch;
touch();
