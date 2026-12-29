// Ranking of logo candidates and the choice of background. Pure functions.
import {WHITE, brandColor, chroma, contrast, distance, luminance, oklabToRgb, readableOn, toHex, toOklab} from './color.js';
import {isPhoto} from './image.js';

const BASE = {tableau: 92, live: 72, header: 52, page: 34, jsonld: 40, manifest: 36, maskable: 34, apple: 37,
              mask: 33, svgicon: 38, icon: 26, tile: 26, browser: 18, scan: 26, og: 14};

const ICON_SLOTS = new Set(['manifest', 'maskable', 'apple', 'icon', 'mask', 'svgicon', 'tile', 'browser']);

/** 'wordmark' holds the company name; 'icon' needs it typeset next to it. */
export function classify(info, candidate = {}) {
  const ratio = info.box.w / info.box.h;
  if (isPhoto(info)) return 'photo';
  if (ratio > 11 || ratio < 0.25) return 'junk';
  // One long shape without gaps is a line or a banner unless markup says logo.
  if (ratio >= 2.5 && (info.runs >= 2 || candidate.hinted)) return 'wordmark';
  if (ratio >= 1.75 && info.runs >= 3) return 'wordmark';
  // Stacked logos: a symbol above the name. Only trusted inside the header.
  if (ratio >= 1.4 && info.runs >= 4 && candidate.hinted) return 'wordmark';
  // Letters that touch each other leave no gaps to count.
  if (ratio >= 1.9 && candidate.hinted && info.complexity > 1) return 'wordmark';
  return 'icon';
}

/** candidate: {source, hint, vector, width, height}; info: analyse() result. */
export function score(candidate, info) {
  const kind = classify(info, candidate);
  if (kind === 'photo' || kind === 'junk') return 0;
  let value = (BASE[candidate.source] ?? 10) + (candidate.hint ?? 0);
  // Icon slots hold squares; a long picture there is usually a leftover.
  if (kind === 'wordmark' && !ICON_SLOTS.has(candidate.source)) value += 24;
  if (candidate.source === 'og' && kind === 'icon') return 0;
  if (info.coverage < 0.03) value -= 25;
  // A plain rectangle is a placeholder or a shape whose styles were lost.
  if (!info.plate && info.colors.length === 1 && info.coverage > 0.97) return 0;
  if (candidate.vector) {
    value += 10;
  } else {
    // Real pixels of the drawing after trimming.
    const size = kind === 'wordmark' ? candidate.height * 2.2 : Math.min(candidate.width, candidate.height);
    // Such a speck says less than the name typeset large.
    if (size < 22 && !candidate.hinted) return 0;
    if (size < 24) value -= 30;
    else if (size < 44) value -= 18;
    else if (size < 80) value -= 7;
    else if (size >= 120) value += 5;
  }
  // Hundreds of colours in a raster: an advertisement rather than a logo.
  if (!info.mono) value -= info.complexity > 120 && !candidate.vector ? 30 : info.complexity > 90 ? 8 : 0;
  return Math.max(0, value);
}

/** Share of the drawing that stands out against bg. */
export function legible(colors, bg, minimum = 1.7) {
  return colors.reduce((sum, {color, share}) =>
    sum + (contrast(color, bg) >= minimum || (distance(color, bg) > 0.17 && contrast(color, bg) > 1.3) ? share : 0), 0);
}

const DARK = [24, 26, 31];
/** A dark shade of the brand hue, for logos that need a dark background. */
function deep(brand) {
  if (!brand) return DARK;
  const [, a, b] = toOklab(brand);
  const k = Math.min(1, 0.075 / Math.hypot(a, b));
  return oklabToRgb([0.3, a * k, b * k]).map(Math.round);
}
/** How well a multi-colour drawing reads on bg, 0..1. */
const clarity = (colors, bg) => 0.65 * legible(colors, bg) + 0.35 * colors.reduce(
    (sum, {color, share}) => sum + share * Math.min(4, contrast(color, bg)) / 4, 0);
const isLight = color => luminance(color) > 0.8;
const isNeutral = color => chroma(color) < 0.045;

/**
 * Chooses the tile background and, for single-colour drawings, the ink.
 * Returns {bg, fg, mono}; mono means "draw the logo as a mask filled with fg".
 */
export function paint(info, {brand = null, firm = true, header = null, tileColor = null} = {}) {
  const {plate, mono, colors, edge} = info;
  if (tileColor && legible(colors, tileColor) > 0.85 && (!plate || distance(plate, tileColor) < 0.08)) {
    return {bg: tileColor, fg: readableOn(tileColor), mono: false};
  }
  // The site drew its logo on a brand colour already: extend that colour.
  if (plate && !isLight(plate)) {
    // The name next to a single-colour drawing takes the colour of the drawing.
    if (mono && contrast(mono, plate) >= 1.9) return {bg: plate, fg: luminance(mono) > 0.8 ? WHITE : mono, mono: true};
    return {bg: plate, fg: readableOn(plate), mono: false};
  }
  if (edge) return {bg: edge, fg: readableOn(edge), mono: false};

  if (mono) {
    let bg;
    if (!isNeutral(mono)) bg = mono;
    else if (brand && firm) bg = brand;
    else if (header && !isLight(header)) bg = header;
    else bg = luminance(mono) < 0.12 ? mix(mono, DARK, 0.6) : DARK;
    // A logo that is white on its own site stays white if it can be read.
    const white = luminance(mono) > 0.7 && contrast(bg, WHITE) >= 1.9;
    return {bg, fg: white ? WHITE : readableOn(bg), mono: true};
  }
  if (plate) return {bg: plate, fg: readableOn(plate), mono: false};

  // A badge: white drawing cut out of one brand colour. The tile becomes it.
  const [main, ...rest] = colors;
  if (main.share > 0.55 && !isNeutral(main.color) && !isLight(main.color) && rest.length &&
      rest.reduce((sum, c) => sum + (isLight(c.color) ? c.share : 0), 0) > 0.15 &&
      rest.filter(c => c.share > 0.03).every(c => luminance(c.color) > 0.5)) {
    return {bg: main.color, fg: readableOn(main.color), mono: false};
  }

  const options = [];
  if (header) options.push([header, isNeutral(header) ? 0 : 0.05]);
  if (brand) options.push([brand, legible(colors, brand, 2.4) > 0.97 ? 0.14 : -0.1]);
  options.push([WHITE, 0.05]);
  if (legible(colors, WHITE) < 0.85) options.push([deep(brand), 0]);
  const [bg] = options.map(([color, bonus]) => [color, clarity(colors, color) + bonus])
      .sort((a, b) => b[1] - a[1])[0];
  return {bg, fg: readableOn(bg), mono: false};
}

const mix = (a, b, t) => a.map((v, i) => Math.round(v * (1 - t) + b[i] * t));

/** Colour votes from a logo's own pixels. */
export function logoVotes(info, weight) {
  const votes = info.colors.map(({color, share}) => ({color, weight: weight * Math.min(1, share * 1.6)}));
  if (info.plate) votes.push({color: info.plate, weight});
  return votes;
}

/** Background of a tile that has nothing but a name: stable per host. */
export function nameColor(name) {
  let hash = 2166136261;
  for (const char of name) hash = Math.imul(hash ^ char.codePointAt(0), 16777619) >>> 0;
  const hues = ['#2f5fd0', '#0f7f74', '#8a3ffc', '#b4376b', '#c2501c', '#2e7d43', '#3c4a63', '#a3352f', '#00699e', '#6b4a2f'];
  return hues[hash % hues.length];
}

/** ranked: [{candidate, info, kind, score}] in any order. Returns the design. */
export function design(ranked, {votes = [], header = null, tileColor = null, name}) {
  const best = kind => ranked.filter(r => r.kind === kind && r.score > 0).sort((a, b) => b.score - a.score)[0];
  const wordmark = best('wordmark');
  const icon = best('icon');
  // A site's own Tablo logo is a complete tile logo whatever its shape.
  const pick = icon?.candidate.source === 'tableau' ? icon
      : wordmark && wordmark.score >= Math.max(46, (icon?.score ?? 0) - 6) ? wordmark : icon?.score >= 8 ? icon : wordmark;
  const all = [...votes];
  if (pick) all.push(...logoVotes(pick.info, 40));
  // The plates of app icons are the most reliable statement of brand colour.
  for (const {candidate, info, score: value} of ranked) {
    if (value > 0 && ICON_SLOTS.has(candidate.source) && candidate !== pick?.candidate) all.push(...logoVotes(info, 11));
  }
  const {best: brand, firm, all: palette} = brandColor(all);
  if (!pick) {
    const bg = brand ? toHex(brand) : nameColor(name);
    return {kind: 'text', bg, fg: toHex(brand ? readableOn(brand) : WHITE), mono: false, pick: null,
            showName: true, palette: palette.map(toHex), quality: brand ? 20 : 10};
  }
  const colors = paint(pick.info, {brand, firm, header, tileColor: pick.candidate.source === 'tableau' ? tileColor : null});
  return {kind: pick.kind, bg: toHex(colors.bg), fg: toHex(colors.fg), mono: colors.mono, pick,
          showName: pick.kind !== 'wordmark' && !pick.candidate.titled, palette: palette.slice(0, 6).map(toHex),
          quality: Math.round(Math.min(100, pick.score))};
}

/** The shortest honest name of a site. names: [{text, weight}] */
export function siteName(names, host) {
  const label = host.replace(/^(www|m|mobile)\./, '').split('.').slice(0, -1).pop() ?? host;
  const plain = text => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  const latin = text => plain(text).replace(/./gu, c => TRANSLIT[c] ?? c);
  const key = plain(label);
  let best = {text: label.length <= 3 ? label.toUpperCase() : label[0].toUpperCase() + label.slice(1), value: 8};
  for (const {text, weight} of names) {
    const parts = [text, ...text.split(/\s+[|–—\-·:•]\s+|:\s+|\s*\|\s*/)];
    for (const raw of parts) {
      const part = raw.replace(/\s+/g, ' ').trim().replace(/\s+(online|app|web|онлайн|приложение)$/i, '').replace(/\.(com|ru|org|net|rs|io)$/i, '');
      if (!part || part.length > 32) continue;
      // A whole title is worth less than the part of it that names the site.
      let value = weight - Math.max(0, part.length - 12) * 0.8 - (raw === text && parts.length > 2 ? 4 : 0);
      if (plain(part) === key || latin(part) === key) value += 14;
      else if (key.length > 2 && (plain(part).includes(key) || latin(part).includes(key))) value += 5;
      else if (plain(part).length > 2 && key.includes(latin(part))) value += 5;
      if (/^(home|главная|početna|index|homepage|untitled|app|web)$/i.test(part)) value = 0;
      if (value > best.value) best = {text: part, value};
    }
  }
  return best.text;
}

const TRANSLIT = {а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y', к: 'k',
  л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'c', ч: 'ch', ш: 'sh',
  щ: 'sch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya'};
