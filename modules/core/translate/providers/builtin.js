// On-device Translator API of Chromium. Google Chrome downloads the models by
// itself; a self-built Chromium may offer the API without any models.
import '../../shared/t.js';
import {detect} from '../../speech/langdetect.js';
import {ProviderError, define, plain} from './common.js';

const sessions = new Map();

export const availability = (from, to) => globalThis.Translator ?
  Translator.availability({sourceLanguage: from, targetLanguage: to}).catch(() => 'unavailable') : 'unavailable';

export default define({
  id: 'builtin', name: $t('Встроенный в Chromium'), needsKey: false, official: true, html: false, maxChars: 4000,
  note: $t('Работает на компьютере, текст никуда не отправляется. Сербского нет. Языковые пакеты есть не во всякой сборке Chromium.'),
  async many({texts, from, to, signal}) {
    const source = from === 'auto' ? detect(texts.join(' ').slice(0, 2000)) : from;
    if (!source) throw new ProviderError($t('Не удалось определить язык'));
    const pair = {sourceLanguage: plain(source), targetLanguage: plain(to)};
    const state = await availability(pair.sourceLanguage, pair.targetLanguage);
    if (state === 'unavailable') throw new ProviderError($t('Встроенный переводчик не знает эту пару языков'));
    if (state !== 'available') throw new ProviderError($t('Языковой пакет не загружен: откройте настройки перевода'));
    const key = `${pair.sourceLanguage}-${pair.targetLanguage}`;
    if (!sessions.has(key)) sessions.set(key, Translator.create(pair));
    try {
      const translator = await sessions.get(key);
      const out = [];
      for (const text of texts) out.push({text: await translator.translate(text, {signal}), from: source});
      return out;
    } catch (error) {
      sessions.delete(key);
      throw error;
    }
  },
});
