import '../../shared/t.js';
import {define, plain, post} from './common.js';

export default define({
  id: 'google-cloud', name: 'Google Cloud Translation', needsKey: true, official: true, html: true, maxChars: 4500,
  note: $t('Официальный API, нужен ключ Google Cloud с включённой оплатой.'),
  async many({texts, from, to, html, signal, key}) {
    const body = {q: texts, target: plain(to), format: html ? 'html' : 'text'};
    if (from !== 'auto') body.source = plain(from);
    const {data} = await post('https://translation.googleapis.com/language/translate/v2', body,
        {signal, headers: {'x-goog-api-key': key}});
    return data.translations.map(item => ({text: item.translatedText, from: item.detectedSourceLanguage ?? from}));
  },
});
