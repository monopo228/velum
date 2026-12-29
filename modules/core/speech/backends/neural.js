// Supertonic 3 in the offscreen document. This side only sends commands, so the
// service worker holds neither audio nor the model.
import '../../shared/t.js';
import {openOffscreen} from '../../shared/offscreen.js';
import {neuralVoice} from '../defaults.js';
import {modelLang} from '../neural/normalize.js';

async function send(type, payload = {}) {
  const response = await chrome.runtime.sendMessage({target: 'speech-offscreen', type, ...payload});
  if (!response?.ok) throw new Error(response?.error ?? $t('Нейросетевой голос недоступен'));
  return response.result;
}

export class NeuralBackend {
  constructor(settings, fallback) {
    this.settings = settings;
    this.fallback = fallback;  // For languages the model does not know.
    this.active = this;
  }

  #request(segment) {
    return {text: segment.text, lang: segment.lang, voice: neuralVoice(this.settings(), segment.lang)};
  }

  async speak(segment, {rate, signal}) {
    if (!modelLang(segment.lang)) {
      this.active = this.fallback;
      return this.fallback.speak(segment, {rate, signal});
    }
    this.active = this;
    await openOffscreen();
    signal.throwIfAborted();
    return new Promise((resolve, reject) => {
      const abort = () => {
        send('stop').catch(() => {});
        reject(signal.reason);
      };
      signal.addEventListener('abort', abort, {once: true});
      send('speak', {...this.#request(segment), rate, volume: this.settings().volume})
          .then(resolve, reject)
          .finally(() => signal.removeEventListener('abort', abort));
    });
  }

  prepare(segments) {
    const known = segments.filter(segment => modelLang(segment.lang));
    if (!known.length) return;
    openOffscreen().then(() => send('prepare', {requests: known.map(s => this.#request(s))})).catch(() => {});
  }

  pause() { this.active === this ? send('pause').catch(() => {}) : this.active.pause(); }
  resume() { this.active === this ? send('resume').catch(() => {}) : this.active.resume(); }
  setRate(rate) {
    if (this.active !== this) return false;
    send('rate', {rate}).catch(() => {});
    return true;
  }
}
