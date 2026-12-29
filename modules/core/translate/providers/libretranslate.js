import {ProviderError, define, plain, post} from './common.js';

export default define({
  id: 'libretranslate', name: 'LibreTranslate', needsKey: false, optionalKey: 'Ключ (если сервер его требует)',
  needsServer: true, official: true, html: true, maxChars: 4500,
  note: 'Открытая программа: можно запустить на своём компьютере и ничего не отправлять наружу. Публичный libretranslate.com требует платный ключ.',
  async many({texts, from, to, html, signal, key, server}) {
    if (!server) throw new ProviderError('Не указан адрес сервера LibreTranslate');
    const body = {q: texts, source: from === 'auto' ? 'auto' : plain(from), target: plain(to), format: html ? 'html' : 'text'};
    if (key) body.api_key = key;
    const data = await post(new URL('translate', server.replace(/\/*$/, '/')).href, body, {signal});
    return data.translatedText.map((text, i) => ({text, from: data.detectedLanguage?.[i]?.language ?? from}));
  },
});
