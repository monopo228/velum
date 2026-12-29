// Language of short pieces of text: script, letters unique to a language, then
// function words. Built for Russian, English and Serbian in both scripts; other
// languages come from a hint (the page or the browser's own detector).
const words = text => new Set(text.split(' '));

const RU = words('и в не на что он она они я ты мы вы с со как а то все это его её но да к у же за бы по только от о из ему ей ли если уже или быть был была было были до вас вам нас нам для при без чем есть нет кто где когда этот эта эти так также который которая которые можно нужно очень более между через после под над сегодня привет спасибо хорошо');
const SR_CYR = words('је се да су сам си смо сте није нису или али који која које што шта као са за од до из на у и о ће ћу бити био била било ово то тај та те овај ова ове како где кад када само још већ ако јер добар добро дан вече хвала молим данас сутра јуче више може мора треба њега њен њихов нас вас нам вам па ли не они она оно пре после између код при због');
const SR_LAT = words('je se da su sam si smo ste nije nisu ili ali koji koja koje što sto šta sta kao sa za od do iz na u i o će ce ću cu biti bio bila bilo ovo to taj ta te ovaj ova ove kako gde kad kada samo još jos već vec ako jer dobar dobro dan veče vece hvala molim danas sutra juče juce više vise može moze mora treba njega njen njihov nas vas nam vam pa li ne oni ona ono pre posle između izmedju kod pri zbog zdravo jutro lepo volim');
const EN = words('the a an of to in is are was were be been and or not that this these those it its he she they we you i for on with as at by from have has had do does did will would can could should but if than then so what which who how when where there their our your my more most about into over after before hello good morning new all any one no yes');

export const isCyrillic = text => /\p{Script=Cyrillic}/u.test(text);

function score(tokens, dictionary) {
  let hits = 0;
  for (const token of tokens) if (dictionary.has(token)) hits++;
  return hits;
}

const tokenize = text => text.toLowerCase().match(/[\p{L}\p{M}]+/gu) ?? [];

// Returns 'ru', 'uk', 'sr-Cyrl', 'sr-Latn', 'en', another code, or null when
// the text gives no evidence at all.
export function detect(text, hint) {
  const tokens = tokenize(text);
  if (!tokens.length) return null;
  const hinted = hint?.toLowerCase() ?? '';
  const letters = tokens.join('');

  const cyrillic = letters.match(/\p{Script=Cyrillic}/gu)?.length ?? 0;
  if (cyrillic * 2 >= letters.length) {
    if (/[јљњђћџ]/.test(letters)) return /[ыэъщёю]/.test(letters) && !/[ђћџљњ]/.test(letters) ? 'ru' : 'sr-Cyrl';
    if (/[іїєґ]/.test(letters) && !/[ыэъё]/.test(letters)) return 'uk';
    if (/[ыэъщёйюяь]/.test(letters)) return hinted.startsWith('bg') || hinted.startsWith('uk') ? hinted.slice(0, 2) : 'ru';
    // Serbian writes ј between such vowels: предложение, but предложеније.
    const ru = score(tokens, RU) + tokens.filter(token => /[иоеа]е/.test(token)).length;
    const sr = score(tokens, SR_CYR);
    if (sr !== ru) return sr > ru ? 'sr-Cyrl' : 'ru';
    if (hinted.startsWith('sr')) return 'sr-Cyrl';
    return /^(ru|uk|bg|mk|be)/.test(hinted) ? hinted.slice(0, 2) : 'ru';
  }

  if (!/\p{Script=Latin}/u.test(letters)) {
    if (/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(letters)) return 'ja';
    if (/\p{Script=Han}/u.test(letters)) return 'zh';
    if (/\p{Script=Hangul}/u.test(letters)) return 'ko';
    if (/\p{Script=Greek}/u.test(letters)) return 'el';
    if (/\p{Script=Arabic}/u.test(letters)) return 'ar';
    if (/\p{Script=Hebrew}/u.test(letters)) return 'he';
    return hinted.slice(0, 2) || null;
  }

  const en = score(tokens, EN);
  const sr = score(tokens, SR_LAT);
  // č ž š also belong to Czech, Slovak and Slovene; đ and ć practically do not.
  const strong = /[đć]/.test(letters), weak = /[čžš]/.test(letters);
  const alien = /[ěřůľĺŕäöüßñãõâêîôûàèìòùåæøőűąęłńśźżțșğışáéíóúýç]/.test(letters);
  if (alien) return ['en', 'sr', 'ru'].some(code => hinted.startsWith(code)) ? null : hinted.slice(0, 2) || null;
  if (strong || (weak && !/^(cs|sk|sl|lt|lv)/.test(hinted)) || (sr >= 2 && sr > en)) return 'sr-Latn';
  if (en > sr) return 'en';
  if (sr > en) return tokens.length <= 3 || hinted.startsWith('sr') ? 'sr-Latn' : null;
  if (hinted && !isCyrillicLanguage(hinted)) return hinted.startsWith('sr') ? 'sr-Latn' : hinted.slice(0, 2);
  // A bare Latin name inside Russian or Serbian Cyrillic text.
  return tokens.length <= 6 ? 'en' : null;
}

const isCyrillicLanguage = code => /^(ru|uk|be|bg|mk|sr-cyrl)/.test(code) || code === 'sr';
