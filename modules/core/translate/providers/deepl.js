import '../../shared/t.js';
import {define, plain, post} from './common.js';

export default define({
  id: 'deepl', name: 'DeepL', needsKey: true, official: true, html: true, maxChars: 30000,
  note: $t('Официальный API. У бесплатного тарифа есть месячная квота, ключ выдаётся после регистрации с картой.'),
  async many({texts, from, to, html, signal, key}) {
    // Keys of the free plan end with ":fx" and use their own host.
    const host = key.endsWith(':fx') ? 'api-free.deepl.com' : 'api.deepl.com';
    const target = {en: 'EN-US', pt: 'PT-PT'}[to] ?? plain(to).toUpperCase();
    const body = {text: texts, target_lang: target};
    if (from !== 'auto') body.source_lang = plain(from).toUpperCase();
    if (html) body.tag_handling = 'html';
    const {translations} = await post(`https://${host}/v2/translate`, body,
        {signal, headers: {authorization: `DeepL-Auth-Key ${key}`}});
    return translations.map(item => ({text: item.text, from: item.detected_source_language.toLowerCase()}));
  },
});
