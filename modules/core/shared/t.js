// Texts in the language of the browser. In the code they are Russian:
//   $t('Закрыть')      $t`Скачать ${name}`
// and modules/core/i18n has the other languages: "Скачать {1}": "Download {1}".
// tools/build.py turns those files into _locales, where the key is a hash of
// the Russian text. No translation, or no browser at all (tests): Russian.
//
// One file for modules (import '../shared/t.js') and for scripts that are put
// into pages. In a page of the extension it also translates the markup.
globalThis.$t ??= (() => {
  // cyrb53, the same as in tools/build.py.
  const hash = text => {
    let [a, b] = [0xdeadbeef, 0x41c6ce57];
    for (let i = 0; i < text.length; ++i) {
      a = Math.imul(a ^ text.charCodeAt(i), 2654435761);
      b = Math.imul(b ^ text.charCodeAt(i), 1597334677);
    }
    a = Math.imul(a ^ a >>> 16, 2246822507) ^ Math.imul(b ^ b >>> 13, 3266489909);
    b = Math.imul(b ^ b >>> 16, 2246822507) ^ Math.imul(a ^ a >>> 13, 3266489909);
    return 't' + (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
  };
  const i18n = globalThis.chrome?.i18n;
  // Workers and the offscreen page have no chrome.i18n. They get the language
  // as the name or after # in the address, and read the same files themselves.
  const given = !i18n && globalThis.location?.protocol === 'chrome-extension:' && (self.name || location.hash.slice(1));
  const language = i18n?.getUILanguage() ?? (given || 'ru');
  let words;
  const find = key => {
    if (i18n) return i18n.getMessage(key);
    if (!words) {
      const short = language.split('-')[0];
      for (const each of [short, 'en']) {
        try {
          const request = new XMLHttpRequest();
          request.open('GET', new URL(`/_locales/${each}/messages.json`, location.origin), false);
          request.send();
          words = JSON.parse(request.responseText);
          break;
        } catch { words = {}; }
      }
    }
    return words[key]?.message.replaceAll('$$', '$');
  };
  const russian = /^ru\b/.test(language);
  const translate = text => !russian && find(hash(text)) || text;

  const t = (text, ...values) => {
    if (typeof text === 'string') return translate(text);
    const source = text.reduce((all, part, i) => `${all}{${i}}${part}`);
    return translate(source).replace(/\{(\d)\}/g, (_, i) => values[i - 1]);
  };
  // For dates and numbers.
  t.language = language;

  if (!russian && globalThis.document && location.protocol === 'chrome-extension:') {
    document.documentElement.lang = language;
    const nodes = document.createTreeWalker(document, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    while (nodes.nextNode()) {
      const node = nodes.currentNode;
      if (node.nodeType === Node.TEXT_NODE) {
        if (/[А-Яа-яЁё]/.test(node.data) && !/^(SCRIPT|STYLE)$/.test(node.parentNode.nodeName)) {
          node.data = node.data.replace(/\S(.*\S)?/s, part => translate(part.replace(/\s+/g, ' ')));
        }
      } else {
        for (const name of ['title', 'placeholder', 'aria-label', 'alt']) {
          const value = node.getAttribute(name);
          if (value && /[А-Яа-яЁё]/.test(value)) node.setAttribute(name, translate(value));
        }
      }
    }
  }
  return t;
})();
