// Text -> sentences -> single-language segments. Offsets always point into the
// original block, so the page can highlight exactly what is being read.
import {detect, isCyrillic} from './langdetect.js';

const MAX_SENTENCE = 280;
// A period after these does not end a sentence.
const ABBREVIATION = /(?:^|[\s(«"„])(?:[\p{Lu}]|т|е|д|п|г|гг|в|вв|н|э|др|пр|ул|им|см|ср|рис|стр|гл|тыс|млн|млрд|руб|коп|кв|просп|проф|акад|тзв|нпр|бр|год|mr|mrs|ms|dr|prof|st|vs|etc|e\.g|i\.e|no|fig|inc|ltd|jr|sr|npr|tzv|br|itd|god|tj)\.\s*$/iu;
const NEVER_BEFORE_CAPITAL = /(?:^|[\s(«"„])(?:[\p{Lu}]|г|ул|им|просп|проф|акад|mr|mrs|ms|dr|prof|st|др|гр|бр|br)\.\s*$/iu;

// «Как дела?» спросил он: still the same sentence.
const QUOTED = /[»"”“)…?!]\s*$/;

const segmenter = new Intl.Segmenter('ru', {granularity: 'sentence'});

export function sentences(text) {
  const parts = [];
  // A line break inside a paragraph is plain white space.
  for (const {segment, index} of segmenter.segment(text.replace(/\s/g, ' '))) {
    const previous = parts.at(-1);
    const next = segment.trimStart();
    if (previous) {
      const before = text.slice(previous.start, previous.end);
      const startsLow = /^[^\p{Lu}]*[\p{Ll}]/u.test(next.slice(0, 3)) || /^[\p{N},;)]/u.test(next);
      if (NEVER_BEFORE_CAPITAL.test(before) || (startsLow && (ABBREVIATION.test(before) || QUOTED.test(before)))) {
        previous.end = index + segment.length;
        continue;
      }
    }
    parts.push({start: index, end: index + segment.length});
  }
  return parts.flatMap(part => split(text, part)).map(part => trim(text, part))
      .filter(({start, end}) => /[\p{L}\p{N}]/u.test(text.slice(start, end)));
}

function trim(text, {start, end}) {
  while (start < end && /\s/.test(text[start])) start++;
  while (end > start && /\s/.test(text[end - 1])) end--;
  return {start, end};
}

// Overlong sentences are cut at a clause border, otherwise at a space.
function split(text, {start, end}) {
  const out = [];
  while (end - start > MAX_SENTENCE) {
    const window = text.slice(start, start + MAX_SENTENCE);
    let cut = Math.max(...[...window.matchAll(/[;:,—–)]\s/g)].map(m => m.index + 2), 0);
    if (cut < MAX_SENTENCE / 3) cut = window.lastIndexOf(' ') + 1;
    if (cut <= 0) cut = MAX_SENTENCE;
    out.push({start, end: start + cut});
    start += cut;
  }
  if (end > start) out.push({start, end});
  return out;
}

const ROMAN = /^[IVXLCDM]+$/;
// Letters that English uses and Serbian does not.
const NOT_SERBIAN = /[qwxy]/i;

// Splits one sentence into [{start, end, lang}] covering it completely.
export function segments(text, hint) {
  const words = [...text.matchAll(/[\p{L}\p{M}\p{N}]+(?:['’&.\-/][\p{L}\p{M}\p{N}]+)*[+#]*/gu)]
      .map(match => ({start: match.index, end: match.index + match[0].length, text: match[0]}));
  const cyrillicSentence = isCyrillic(text);
  const runs = [];
  for (const word of words) {
    const latin = /\p{Script=Latin}/u.test(word.text);
    const cyrillic = isCyrillic(word.text);
    let script = latin && !cyrillic ? 'latin' : cyrillic ? 'cyrillic' : 'neutral';
    // XXI век, пункт A: read by the surrounding voice.
    if (script === 'latin' && cyrillicSentence &&
        (ROMAN.test(word.text) || word.text.length === 1)) script = 'neutral';
    const last = runs.at(-1);
    if (last && (script === 'neutral' || last.script === script || last.script === 'neutral')) {
      last.end = word.end;
      if (last.script === 'neutral') last.script = script;
    } else {
      runs.push({start: word.start, end: word.end, script});
    }
  }
  if (!runs.length) return [];

  const own = detect(text, hint);
  const cyrillic = runs.filter(run => run.script === 'cyrillic')
      .map(run => text.slice(run.start, run.end)).join(' ');
  const cyrillicLang = cyrillic ? detect(cyrillic, hint) : undefined;
  let pieces = [];
  for (const run of runs) {
    const piece = text.slice(run.start, run.end);
    const lang = run.script === 'neutral' ? own :
        detect(piece, run.script === 'cyrillic' ? cyrillicLang : runs.length > 1 ? undefined : hint);
    pieces.push({start: run.start, end: run.end, lang: lang ?? own ?? hint ?? 'en'});
  }
  pieces = pieces.flatMap(piece => piece.lang === 'sr-Latn' ? foreignNames(text, piece) : [piece]);

  const merged = [];
  for (const piece of pieces) {
    if (merged.at(-1)?.lang === piece.lang) merged.at(-1).end = piece.end;
    else merged.push(piece);
  }
  // Punctuation and spaces belong to the segment before them.
  merged.forEach((piece, i) => {
    piece.start = i ? piece.start : 0;
    piece.end = merged[i + 1]?.start ?? text.length;
  });
  return merged;
}

// "Volim Windows jer je brz": the name is read by the English voice.
function foreignNames(text, piece) {
  const out = [];
  let position = piece.start;
  for (const match of text.slice(piece.start, piece.end).matchAll(/\p{L}[\p{L}\p{N}'’.-]*/gu)) {
    if (!NOT_SERBIAN.test(match[0])) continue;
    const start = piece.start + match.index, end = start + match[0].length;
    if (start > position) out.push({start: position, end: start, lang: 'sr-Latn'});
    out.push({start, end, lang: 'en'});
    position = end;
  }
  if (position < piece.end) out.push({start: position, end: piece.end, lang: 'sr-Latn'});
  return out;
}

// blocks: strings, one per paragraph.
// -> [{block, start, end, text, segments: [{text, lang}]}]
export function plan(blocks, hint) {
  const whole = blocks.join(' ').slice(0, 4000);
  const dominant = detect(whole, hint) ?? hint;
  return blocks.flatMap((block, index) => {
    const local = detect(block, dominant) ?? dominant;
    return sentences(block).map(({start, end}) => {
      const text = block.slice(start, end);
      return {block: index, start, end,
        text: text.replace(/\s+/g, ' '),
        segments: segments(text, local).map(piece => ({
          text: text.slice(piece.start, piece.end).replace(/\s+/g, ' ').trim(),
          lang: piece.lang, start: piece.start, end: piece.end}))
            .filter(piece => /[\p{L}\p{N}]/u.test(piece.text))};
    }).filter(sentence => sentence.segments.length);
  });
}
