import '../../shared/t.js';
export class ProviderError extends Error {
  // retryAfter: seconds the provider should be left alone.
  constructor(message, {retryAfter = 0} = {}) {
    super(message);
    this.retryAfter = retryAfter;
  }
}

export async function request(url, {signal, ...init} = {}) {
  let response;
  try {
    response = await fetch(url, {credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store', ...init, signal});
  } catch (error) {
    if (signal?.aborted) throw signal.reason;
    throw new ProviderError($t('Нет связи с сервисом перевода'));
  }
  if (response.ok) return response;
  const {status} = response;
  if (status === 429 || status === 503) {
    throw new ProviderError($t('Сервис перевода временно ограничил запросы'),
        {retryAfter: Number(response.headers.get('retry-after')) || 60});
  }
  if (status === 456) throw new ProviderError($t('Квота ключа исчерпана'), {retryAfter: 3600});
  if (status === 401 || status === 403) throw new ProviderError($t('Сервис не принял ключ или запретил доступ'));
  throw new ProviderError($t`Сервис перевода ответил ошибкой ${status}`);
}

export async function json(url, init) {
  const response = await request(url, init);
  try {
    return await response.json();
  } catch {
    if (init?.signal?.aborted) throw init.signal.reason;
    // Usually an HTML page asking to prove that the user is human.
    throw new ProviderError($t('Сервис вернул непонятный ответ'), {retryAfter: 300});
  }
}

export const post = (url, body, init = {}) => json(url, {...init, method: 'POST',
  headers: {'content-type': 'application/json', ...init.headers}, body: JSON.stringify(body)});

// Serbian has one code in most services; the script is fixed locally.
export const plain = lang => lang.startsWith('sr') ? 'sr' : lang;

// A provider implements many({texts, from, to, html, signal, key, options});
// this adds the single-text form required from every provider.
export const define = provider => ({...provider,
  async translate({text, from = 'auto', to, signal, ...rest}) {
    return (await provider.many({texts: [text], from, to, signal, ...rest}))[0];
  }});
