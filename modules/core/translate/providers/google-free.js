import '../../shared/t.js';
import {define, json, plain} from './common.js';

export default define({
  id: 'google-free', name: $t('Google (без ключа)'), needsKey: false, official: false, html: true, maxChars: 4500,
  note: $t('Неофициальный адрес веб-переводчика. Условия Google не разрешают автоматические обращения к нему: доступ могут ограничить или закрыть без предупреждения.'),
  async many({texts, from, to, html, signal}) {
    const query = new URLSearchParams({client: 'gtx', sl: from === 'auto' ? 'auto' : plain(from),
      tl: plain(to), format: html ? 'html' : 'text'});
    const body = new URLSearchParams(texts.map(text => ['q', text]));
    const data = await json(`https://translate.googleapis.com/translate_a/t?${query}`,
        {method: 'POST', body, signal});
    return data.map(item => Array.isArray(item) ? {text: item[0], from: item[1]} : {text: item, from});
  },
});
