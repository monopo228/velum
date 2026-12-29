export const LANGUAGES = {
  ru: 'Русский', en: 'Английский', 'sr-Latn': 'Сербский (латиница)', 'sr-Cyrl': 'Сербский (кириллица)',
  de: 'Немецкий', fr: 'Французский', es: 'Испанский', it: 'Итальянский', pt: 'Португальский',
  pl: 'Польский', cs: 'Чешский', uk: 'Украинский', bg: 'Болгарский', hr: 'Хорватский', sl: 'Словенский',
  tr: 'Турецкий', el: 'Греческий', hu: 'Венгерский', ro: 'Румынский', nl: 'Нидерландский', sv: 'Шведский',
  fi: 'Финский', zh: 'Китайский', ja: 'Японский', ko: 'Корейский', ar: 'Арабский', he: 'Иврит', hi: 'Хинди',
};
const OTHER = {sr: 'Сербский', iw: 'Иврит', 'zh-cn': 'Китайский', mk: 'Македонский', sk: 'Словацкий', bs: 'Боснийский'};
// CLD cannot tell the standard forms of one language apart.
export const family = code => {
  const base = String(code ?? '').toLowerCase().split('-')[0];
  return ['bs', 'hr', 'sh', 'cnr', 'sr-me'].includes(base) ? 'sr' : base === 'iw' ? 'he' : base;
};
export const languageName = code => LANGUAGES[code] ?? OTHER[code?.toLowerCase()] ?? code ?? '';
