import '../../shared/t.js';
import {ProviderError, define, json, plain} from './common.js';

let session;

export default define({
  id: 'yandex-free', name: $t('Яндекс (без ключа)'), needsKey: false, official: false, html: true, maxChars: 4500,
  note: $t('Неофициальный адрес, которым пользуется мобильное приложение Яндекса. Условия сервиса такого использования не предусматривают: он может перестать работать в любой момент.'),
  async many({texts, from, to, html, signal}) {
    session ??= crypto.randomUUID().replaceAll('-', '');
    const lang = from === 'auto' ? plain(to) : `${plain(from)}-${plain(to)}`;
    const query = new URLSearchParams({id: `${session}-0-0`, srv: 'android', lang, format: html ? 'html' : 'plain'});
    const data = await json(`https://translate.yandex.net/api/v1/tr.json/translate?${query}`,
        {method: 'POST', body: new URLSearchParams(texts.map(text => ['text', text])), signal});
    if (data.code !== 200) throw new ProviderError($t`Яндекс ответил ошибкой ${data.code}`);
    const detected = data.lang.split('-')[0];
    return data.text.map(text => ({text, from: detected}));
  },
});
