// Text decoding with automatic detection of the encodings common for Russian
// and Serbian text files.
import '../../shared/t.js';
export const ENCODINGS = [['utf-8', 'UTF-8'], ['windows-1251', $t('Windows-1251 (кириллица)')], ['ibm866', 'DOS 866'],
  ['koi8-r', 'KOI8-R'], ['iso-8859-5', 'ISO 8859-5'], ['windows-1250', 'Windows-1250 (srpski latinica)'],
  ['windows-1252', 'Windows-1252'], ['utf-16le', 'UTF-16 LE'], ['utf-16be', 'UTF-16 BE']];

export function detect(b) {
  if (b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) return 'utf-8';
  if (b[0] === 0xff && b[1] === 0xfe) return 'utf-16le';
  if (b[0] === 0xfe && b[1] === 0xff) return 'utf-16be';
  const part = b.subarray(0, 262144);
  let odd = 0, even = 0;
  for (let i = 0; i < part.length; i++) if (!part[i]) i & 1 ? odd++ : even++;
  if (odd > part.length / 5 || even > part.length / 5) return odd > even ? 'utf-16le' : 'utf-16be';
  try { new TextDecoder('utf-8', {fatal: true}).decode(part, {stream: true}); return 'utf-8'; } catch {}
  let best = 'windows-1252', score = -Infinity;
  for (const e of ['windows-1251', 'ibm866', 'koi8-r', 'iso-8859-5', 'windows-1250', 'windows-1252']) {
    const v = rate(new TextDecoder(e).decode(part));
    if (v > score) { score = v; best = e; }
  }
  return best;
}

// Real words are lower case with at most a leading capital and stay within one
// script; wrong decodings break those patterns.
function rate(s) {
  let v = 0;
  for (const w of s.match(/[^\s\d!-/:-@[-`{-~]+/g) ?? []) {
    if (/^[\x00-\x7f]*$/.test(w)) continue;
    if (/^[А-ЯЁЂЈЉЊЋЏ]?[а-яёђјљњћџ]+$/.test(w)) v += 3 * w.length * (/[оеаинтсл]/.test(w) ? 1 : 0.3);
    else if (/^[А-ЯЁЂЈЉЊЋЏ]+$/.test(w)) v += w.length;
    else if (/^[A-ZČĆŽŠĐ]?[a-zčćžšđ]+$/.test(w)) v += 2.5 * w.length;
    else if (/^\p{L}+$/u.test(w)) v += 0.2 * w.length;
    else v -= 2 * w.length;
  }
  return v;
}

export function decodeText(bytes, encoding = detect(bytes)) {
  return {encoding, text: new TextDecoder(encoding).decode(bytes)};
}
