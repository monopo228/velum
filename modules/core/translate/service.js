// Everything between the user interface and a provider: language choice, cache,
// time limit, splitting of long texts, back-off and the optional fallback.
import '../shared/t.js';
import {detect} from '../speech/langdetect.js';
import {pack, unpack} from './markup.js';
import {toScript} from './translit.js';

const TIMEOUT_MS = 8000;
const CACHE_LIMIT = 500;
const SHORT = 40;
const BATCH_ITEMS = 40;

export class Service {
  #cache = new Map();      // In memory only: translated text is never stored.
  #inflight = new Map();
  #blockedUntil = new Map();

  // config() -> {provider, fallback, target, secondary, server, keys}
  constructor({byId, config, timeout = TIMEOUT_MS, now = Date.now}) {
    Object.assign(this, {byId, config, timeout, now});
  }

  // Target for a text when the user did not choose one explicitly.
  async targetFor(text) {
    const {target, secondary} = await this.config();
    const own = detect(text);
    const same = own && (own === target || own.split('-')[0] === target.split('-')[0]);
    return same ? secondary : target;
  }

  // -> {text, from, to, provider}
  async translate({text, from = 'auto', to, signal}) {
    const source = String(text ?? '').trim();
    if (!source) throw new Error($t('Нет текста для перевода'));
    const target = to ?? await this.targetFor(source);
    const key = JSON.stringify([(await this.config()).provider, from, target, source]);
    const cached = this.#cache.get(key);
    if (cached) {
      this.#cache.delete(key);
      this.#cache.set(key, cached);
      return cached;
    }
    let task = this.#inflight.get(key);
    if (!task) {
      task = this.#each(provider => this.#long(provider, source, from, target)).then(result => {
        this.#remember(key, result);
        return result;
      }).finally(() => this.#inflight.delete(key));
      task.catch(() => {});
      this.#inflight.set(key, task);
    }
    return abortable(task, signal);
  }

  // Page translation. blocks: arrays of strings (text nodes of one paragraph).
  // -> array of the same shape; null for blocks that should stay as they are.
  async translateBlocks({blocks, from = 'auto', to, signal}) {
    const result = blocks.map(() => null);
    const wanted = [];
    // A word or two says little about its language: the text around it decides.
    const around = detect(blocks.map(parts => parts.join('')).join('\n'));
    blocks.forEach((parts, index) => {
      const text = parts.join('').trim();
      if (!/\p{L}/u.test(text) || detect(text, around) === to) return;
      wanted.push({index, parts, from: from === 'auto' && text.length < SHORT && around && around !== to &&
        detect(text, around) === around ? around : from});
    });
    await this.#each(async provider => {
      const units = wanted.flatMap(({index, parts, from}) => provider.html ?
        [{index, from, text: pack(parts)}] :
        parts.map((part, at) => ({index, at, from, text: part.trim()})).filter(unit => unit.text));
      const done = new Map();
      const groups = Object.values(Object.groupBy(units, unit => unit.from));
      for (const batch of groups.flatMap(group => [...batches(group, provider.maxChars)])) {
        const answers = await this.#call(provider, {texts: batch.map(unit => unit.text), from: batch[0].from, to,
          html: provider.html, signal});
        batch.forEach((unit, i) => {
          const text = toScript(answers[i].text, to);
          if (provider.html) return done.set(unit.index, unpack(text, blocks[unit.index]));
          const parts = done.get(unit.index) ?? [...blocks[unit.index]];
          parts[unit.at] = blocks[unit.index][unit.at].replace(unit.text, () => text);
          done.set(unit.index, parts);
        });
      }
      for (const [index, parts] of done) result[index] = parts;
      return {provider: provider.id};
    });
    return result;
  }

  async #each(run) {
    const {provider, fallback} = await this.config();
    const ids = [...new Set([provider, fallback].filter(Boolean))];
    let failure = new Error($t('Не выбран сервис перевода'));
    for (const id of ids) {
      const candidate = this.byId(id);
      if (!candidate) continue;
      if (this.now() < (this.#blockedUntil.get(id) ?? 0)) {
        failure = new Error($t`${candidate.name}: сервис временно ограничил запросы`);
        continue;
      }
      try {
        return await run(candidate);
      } catch (error) {
        if (error.name === 'AbortError') throw error;
        if (error.retryAfter) this.#blockedUntil.set(id, this.now() + error.retryAfter * 1000);
        failure = new Error(`${candidate.name}: ${error.message}`);
      }
    }
    throw failure;
  }

  async #long(provider, text, from, to) {
    const pieces = splitText(text, provider.maxChars);
    const out = [];
    let detected = from;
    for (const batch of batches(pieces.map(piece => ({text: piece.text, piece})), provider.maxChars)) {
      const answers = await this.#call(provider, {texts: batch.map(unit => unit.text), from, to});
      answers.forEach((answer, i) => {
        if (detected === 'auto') detected = answer.from;
        out.push(batch[i].piece.before + toScript(answer.text, to));
      });
    }
    return {text: out.join(''), from: sourceLanguage(detected, text), to, provider: provider.id};
  }

  async #call(provider, request) {
    const {keys, server} = await this.config();
    const key = keys?.[provider.id];
    if (provider.needsKey && !key) throw new Error($t('не указан ключ API'));
    const limit = AbortSignal.timeout(this.timeout);
    const signal = request.signal ? AbortSignal.any([request.signal, limit]) : limit;
    try {
      const answers = await provider.many({...request, signal, key, server});
      if (answers?.length !== request.texts.length ||
          answers.some(answer => typeof answer.text !== 'string')) throw new Error($t('неполный ответ'));
      return answers;
    } catch (error) {
      if (limit.aborted && !request.signal?.aborted) throw new Error($t('сервис не ответил вовремя'));
      throw error;
    }
  }

  #remember(key, result) {
    this.#cache.set(key, result);
    if (this.#cache.size > CACHE_LIMIT) this.#cache.delete(this.#cache.keys().next().value);
  }

  clear() {
    this.#cache.clear();
    this.#blockedUntil.clear();
  }
}

// Services call Serbian Latin "hr" or "bs" as often as "sr".
function sourceLanguage(reported, text) {
  const own = detect(text);
  if (['sr', 'hr', 'bs', 'sh', 'auto', undefined].includes(reported)) return own ?? reported ?? 'auto';
  return reported;
}

function abortable(task, signal) {
  if (!signal) return task;
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason);
    signal.addEventListener('abort', () => reject(signal.reason), {once: true});
    task.then(resolve, reject);
  });
}

export function* batches(units, maxChars) {
  let batch = [], size = 0;
  for (const unit of units) {
    if (batch.length && (batch.length >= BATCH_ITEMS || size + unit.text.length > maxChars)) {
      yield batch;
      batch = [];
      size = 0;
    }
    batch.push(unit);
    size += unit.text.length;
  }
  if (batch.length) yield batch;
}

// Cuts at paragraphs, then sentences, then spaces. `before` is the white space
// that separated the piece from the previous one.
export function splitText(text, limit) {
  const out = [];
  let rest = text, before = '';
  while (rest.length > limit) {
    const window = rest.slice(0, limit);
    const cut = Math.max(window.lastIndexOf('\n'), 0) ||
        Math.max(...[...window.matchAll(/[.!?…]\s/g)].map(m => m.index + 1), 0) ||
        Math.max(window.lastIndexOf(' '), 0) || limit;
    const piece = rest.slice(0, cut);
    out.push({text: piece, before});
    rest = rest.slice(cut);
    before = rest.match(/^\s*/)[0];
    rest = rest.slice(before.length);
  }
  if (rest) out.push({text: rest, before});
  return out;
}
