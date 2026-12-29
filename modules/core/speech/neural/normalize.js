import {toLatin} from '../../translate/translit.js';

// The model has no Serbian. Croatian shares its phonology and Latin alphabet,
// so Serbian text is converted to Latin and read as Croatian.
export const LANGS = new Set(['en', 'ko', 'ja', 'ar', 'bg', 'cs', 'da', 'de', 'el', 'es', 'et',
  'fi', 'fr', 'hi', 'hr', 'hu', 'id', 'it', 'lt', 'lv', 'nl', 'pl', 'pt', 'ro', 'ru', 'sk', 'sl',
  'sv', 'tr', 'uk', 'vi']);
export const modelLang = lang => {
  const base = lang.split('-')[0];
  if (['sr', 'bs', 'sh'].includes(base)) return 'hr';
  return LANGS.has(base) ? base : null;
};

const SAFE = {'–': '-', '—': '-', '‑': '-', '“': '"', '”': '"', '„': '"', '«': '"', '»': '"',
  '‘': "'", '’': "'", '´': "'", '`': "'", '_': ' ', '[': ' ', ']': ' ', '|': ' ', '/': ' ',
  '#': ' ', '→': ' ', '←': ' ', '<': ' ', '>': ' ', '\\': ' ', '©': ' '};

export function normalize(text, lang) {
  const code = modelLang(lang) ?? 'en';
  let out = lang.startsWith('sr') ? toLatin(text) : text;
  // The model was trained on decomposed letters (й = и + breve).
  out = out.normalize('NFKD')
      .replace(/\p{Extended_Pictographic}|[\u{1F1E6}-\u{1F1FF}\uFE0F\u200D]/gu, ' ')
      .replace(/[–—‑“”„«»‘’´`_[\]|/#→←<>\\©]/g, char => SAFE[char])
      .replace(/\s+([,.!?;:])/g, '$1').replace(/"{2,}/g, '"').replace(/\s+/g, ' ').trim();
  if (!/[\p{L}\p{N}]/u.test(out)) return '';
  if (!/[.!?;:,'")}…]$/.test(out)) out += '.';
  return `<${code}>${out}</${code}>`;
}
