// Windows voices through chrome.tts. Works at once, downloads nothing.
import '../../shared/t.js';
import {toCyrillic} from '../../translate/translit.js';

const base = lang => lang.split('-')[0].toLowerCase();

export async function listVoices() {
  let voices = await chrome.tts.getVoices();
  if (voices.length) return voices;
  // The platform list is filled asynchronously after the first request.
  await new Promise(resolve => {
    const done = () => {
      chrome.tts.onVoicesChanged?.removeListener(done);
      resolve();
    };
    chrome.tts.onVoicesChanged?.addListener(done);
    setTimeout(done, 1500);
  });
  return chrome.tts.getVoices();
}

// Close relatives that can stand in for a missing voice.
const RELATIVES = {sr: ['hr', 'bs', 'sh'], hr: ['sr', 'bs'], uk: ['ru'], be: ['ru']};

// -> {voice, respell}: respell means Serbian is written for a Russian voice.
export function chooseVoice(voices, lang, preferred = {}) {
  const code = base(lang);
  const local = voices.filter(voice => !voice.remote);
  const byLang = wanted => {
    const matches = local.filter(voice => voice.lang && base(voice.lang) === wanted);
    return matches.find(voice => voice.voiceName === preferred[wanted]) ?? matches[0];
  };
  for (const wanted of [code, ...RELATIVES[code] ?? []]) {
    const voice = byLang(wanted);
    if (voice) return {voice, respell: false};
  }
  if (code === 'sr') {
    const voice = byLang('ru');
    if (voice) return {voice, respell: true};
  }
  return {voice: undefined, respell: false};
}

const SOFT = {а: 'я', е: 'е', и: 'и', о: 'ё', у: 'ю'};

// Approximate spelling of Serbian for a Russian voice.
export function respellForRussian(text) {
  return toCyrillic(text).toLowerCase()
      .replace(/([љњ])([аеиоу])/g, (_, c, v) => (c === 'љ' ? 'л' : 'н') + SOFT[v])
      .replace(/љ/g, 'ль').replace(/њ/g, 'нь')
      .replace(/ј([аеоу])/g, (_, v) => SOFT[v]).replace(/ј/g, 'й')
      .replace(/ђ/g, 'дж').replace(/џ/g, 'дж').replace(/ћ/g, 'ч')
      .replace(/([бвгдзклмнпрстфх])е(?!\p{L}*[ёюя])/gu, '$1э');
}

export class SystemBackend {
  #fresh = true;
  #held = false;

  constructor(settings) { this.settings = settings; }

  async speak(segment, {rate, signal}) {
    this.#held = false;
    const {voices: preferred, volume} = this.settings();
    const {voice, respell} = chooseVoice(await listVoices(), segment.lang, preferred);
    signal.throwIfAborted();
    // A pause outlives the service worker that asked for it and would hold back
    // everything said later, so what is left of it is cleared first.
    if (this.#fresh) chrome.tts.stop();
    this.#fresh = false;
    chrome.tts.resume();
    const text = respell ? respellForRussian(segment.text) : segment.text;
    const spokenLang = voice?.lang ?? (segment.lang.startsWith('sr') ? 'sr-RS' : segment.lang);
    return new Promise((resolve, reject) => {
      let over = false;
      const finish = (settle, value) => {
        if (over) return;
        over = true;
        signal.removeEventListener('abort', abort);
        settle(value);
      };
      const abort = () => {
        chrome.tts.stop();
        finish(reject, signal.reason);
      };
      signal.addEventListener('abort', abort);
      chrome.tts.speak(text, {
        voiceName: voice?.voiceName, lang: spokenLang, rate, volume,
        onEvent: event => {
          if (event.type === 'end') finish(resolve);
          // Another program or extension took over the synthesizer.
          if (['interrupted', 'cancelled'].includes(event.type)) finish(reject, new Error('interrupted'));
          if (event.type === 'error') finish(reject, new Error(event.errorMessage || $t('Ошибка голоса Windows')));
        },
      }, () => {
        const error = chrome.runtime.lastError;
        if (error) finish(reject, new Error(error.message));
      });
      if (this.#held) chrome.tts.pause();  // Paused while the voice was being chosen.
    });
  }

  prepare() {}
  pause() {
    this.#held = true;
    chrome.tts.pause();
  }
  resume() {
    this.#held = false;
    chrome.tts.resume();
  }
  setRate() { return false; }
}
