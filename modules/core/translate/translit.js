// Serbian Cyrillic <-> Latin. Cyrillic to Latin is exact. The way back is
// ambiguous only for nj/lj/dž at a morpheme border; those stems are listed.
const PAIRS = 'а a б b в v г g д d ђ đ е e ж ž з z и i ј j к k л l љ lj м m н n њ nj о o п p р r с s т t ћ ć у u ф f х h ц c ч č џ dž ш š'.split(' ');
const LATIN = new Map(), CYRILLIC = new Map();
for (let i = 0; i < PAIRS.length; i += 2) {
  LATIN.set(PAIRS[i], PAIRS[i + 1]);
  CYRILLIC.set(PAIRS[i + 1], PAIRS[i]);
}
const isUpper = char => char !== undefined && char !== char.toLowerCase();

export function toLatin(text) {
  const chars = Array.from(text);
  return chars.map((char, i) => {
    const latin = LATIN.get(char.toLowerCase());
    if (!latin) return char;
    if (!isUpper(char)) return latin;
    if (latin.length === 1) return latin.toUpperCase();
    // ЊЕГОШ -> NJEGOŠ, but Његош -> Njegoš.
    const near = [chars[i + 1], chars[i - 1]].find(c => c && /\p{L}/u.test(c));
    return near && isUpper(near) ? latin.toUpperCase() : latin[0].toUpperCase() + latin.slice(1);
  }).join('');
}

const SPLIT_STEMS = /^(?:in|kon|van)(?:jekc|jug|jezi)|^(?:nad|od|pod|pred)ž(?:[eiou]|a[^ck])|^tanjug/i;
// Kept in Latin: letters Serbian does not have, addresses, tags.
const FOREIGN = /[qwxy]/i;

function wordToCyrillic(word) {
  if (FOREIGN.test(word)) return word;
  const separate = SPLIT_STEMS.test(word);
  let out = '';
  for (let i = 0; i < word.length; i++) {
    const pair = word.slice(i, i + 2), low = pair.toLowerCase();
    if (!separate && pair.length === 2 && CYRILLIC.has(low)) {
      const letter = CYRILLIC.get(low);
      out += isUpper(pair[0]) ? letter.toUpperCase() : letter;
      i++;
      continue;
    }
    const letter = CYRILLIC.get(word[i].toLowerCase());
    out += letter ? (isUpper(word[i]) ? letter.toUpperCase() : letter) : word[i];
  }
  return out;
}

export function toCyrillic(text) {
  return text.normalize('NFC')
      .replace(/<[^>]*>|&#?\w+;|\b(?:https?:\/\/|www\.)\S+|\S+@\S+|\p{Script=Latin}+/gu, part =>
        /^\p{Script=Latin}+$/u.test(part) && !/^www\./.test(part) ? wordToCyrillic(part) : part);
}

// lang: 'sr-Latn' | 'sr-Cyrl'; anything else is returned untouched.
export function toScript(text, lang) {
  if (lang === 'sr-Latn') return toLatin(text);
  if (lang === 'sr-Cyrl') return toCyrillic(text);
  return text;
}
