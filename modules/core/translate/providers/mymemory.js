import '../../shared/t.js';
import {ProviderError, define, json} from './common.js';

const code = lang => ({'sr-Latn': 'sr-Latn-RS', 'sr-Cyrl': 'sr-Cyrl-RS', sr: 'sr-Cyrl-RS'})[lang] ?? lang;

export default define({
  id: 'mymemory', name: 'MyMemory', needsKey: false, optionalKey: $t('Адрес почты (необязательно, увеличивает квоту)'),
  official: true, html: false, maxChars: 450,
  note: $t('Официальный бесплатный доступ: около 5000 знаков в сутки, до 500 байт в запросе. Качество ниже, для целых страниц не подходит.'),
  async many({texts, from, to, signal, key}) {
    const out = [];
    for (const text of texts) {
      const query = new URLSearchParams({q: text, langpair: `${from === 'auto' ? 'Autodetect' : code(from)}|${code(to)}`});
      if (key) query.set('de', key);
      const {responseStatus, responseData, quotaFinished} =
          await json(`https://api.mymemory.translated.net/get?${query}`, {signal});
      if (quotaFinished || Number(responseStatus) === 429) {
        throw new ProviderError($t('Дневная квота MyMemory исчерпана'), {retryAfter: 3600});
      }
      if (Number(responseStatus) !== 200) throw new ProviderError($t('MyMemory не смог перевести текст'));
      out.push({text: responseData.translatedText, from: responseData.detectedLanguage ?? from});
    }
    return out;
  },
});
