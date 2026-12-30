import '../shared/t.js';
export const LANGUAGES = {
  ru: $t('Русский'), en: $t('Английский'), 'sr-Latn': $t('Сербский (латиница)'), 'sr-Cyrl': $t('Сербский (кириллица)'),
  de: $t('Немецкий'), fr: $t('Французский'), es: $t('Испанский'), it: $t('Итальянский'), pt: $t('Португальский'),
  pl: $t('Польский'), cs: $t('Чешский'), uk: $t('Украинский'), bg: $t('Болгарский'), hr: $t('Хорватский'), sl: $t('Словенский'),
  tr: $t('Турецкий'), el: $t('Греческий'), hu: $t('Венгерский'), ro: $t('Румынский'), nl: $t('Нидерландский'), sv: $t('Шведский'),
  fi: $t('Финский'), zh: $t('Китайский'), ja: $t('Японский'), ko: $t('Корейский'), ar: $t('Арабский'), he: $t('Иврит'), hi: $t('Хинди'),
};
const OTHER = {sr: $t('Сербский'), iw: $t('Иврит'), 'zh-cn': $t('Китайский'), mk: $t('Македонский'), sk: $t('Словацкий'), bs: $t('Боснийский')};
// CLD cannot tell the standard forms of one language apart.
export const family = code => {
  const base = String(code ?? '').toLowerCase().split('-')[0];
  return ['bs', 'hr', 'sh', 'cnr', 'sr-me'].includes(base) ? 'sr' : base === 'iw' ? 'he' : base;
};
// Inside a sentence. German and English write languages with a capital letter.
export const languageInText = code => /^(ru|es)\b/.test($t.language) ? languageName(code).toLowerCase() : languageName(code);
const listed = code => LANGUAGES[code] ?? OTHER[code?.toLowerCase()];
/** The browser knows the names of the languages that are not in the lists; the code only if it does not. */
export function languageName(code) {
  try {
    return listed(code) ?? new Intl.DisplayNames([$t.language], {type: 'language'}).of(code);
  } catch {
    return code ?? '';
  }
}
/** Services take an address or a number for a rare language: such a guess is not worth showing. */
export const isGuess = (code, text) => !listed(code) && /\d/.test(text);
