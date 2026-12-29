import '../../shared/t.js';
import {define, plain, post} from './common.js';

export default define({
  id: 'yandex-cloud', name: 'Yandex Cloud Translate', needsKey: true, official: true, html: true, maxChars: 9000,
  note: $t('Официальный API, нужен API-ключ сервисного аккаунта Yandex Cloud с включённой оплатой.'),
  async many({texts, from, to, html, signal, key}) {
    const body = {texts, targetLanguageCode: plain(to), format: html ? 'HTML' : 'PLAIN_TEXT'};
    if (from !== 'auto') body.sourceLanguageCode = plain(from);
    const {translations} = await post('https://translate.api.cloud.yandex.net/translate/v2/translate', body,
        {signal, headers: {authorization: `Api-Key ${key}`}});
    return translations.map(item => ({text: item.text, from: item.detectedLanguageCode ?? from}));
  },
});
