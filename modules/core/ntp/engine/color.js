// Colour maths. Colours are [r, g, b] with 0..255 channels.
const NAMED = {white: 'fff', black: '000', red: 'f00', blue: '00f', green: '008000', yellow: 'ff0',
  orange: 'ffa500', purple: '800080', gray: '808080', grey: '808080', navy: '000080', teal: '008080',
  crimson: 'dc143c', tomato: 'ff6347', gold: 'ffd700', maroon: '800000', silver: 'c0c0c0'};

/** Parses a CSS colour to [r,g,b,a] or null (var(), gradients, keywords). */
export function parseColor(text) {
  text = String(text ?? '').trim().toLowerCase();
  if (NAMED[text]) text = `#${NAMED[text]}`;
  const hex = text.match(/^#([0-9a-f]{3,8})$/)?.[1];
  if (hex) {
    if (hex.length === 5 || hex.length === 7) return null;
    const full = hex.length < 6 ? [...hex].map(c => c + c).join('') : hex;
    const channel = i => parseInt(full.slice(i, i + 2), 16);
    return [channel(0), channel(2), channel(4), full.length === 8 ? channel(6) / 255 : 1];
  }
  const call = text.match(/^(rgba?|hsla?|oklch|oklab)\(([^()]*)\)$/);
  if (!call) {
    // Tailwind and shadcn variables hold bare channels: "221 83% 53%".
    const bare = text.match(/^([\d.]+)[\s,]+([\d.]+)%[\s,]+([\d.]+)%$/);
    if (bare) return [...hslToRgb(+bare[1], bare[2] / 100, bare[3] / 100), 1];
    const rgb = text.match(/^(\d{1,3})[\s,]+(\d{1,3})[\s,]+(\d{1,3})$/);
    return rgb && rgb.slice(1).every(v => v <= 255) ? [+rgb[1], +rgb[2], +rgb[3], 1] : null;
  }
  const parts = call[2].split(/[\s,/]+/).filter(Boolean);
  if (parts.length < 3) return null;
  const number = (part, percent = 1) => part.endsWith('%') ? parseFloat(part) / 100 * percent : parseFloat(part);
  const alpha = parts[3] === undefined ? 1 : number(parts[3]);
  let rgb;
  if (call[1].startsWith('rgb')) rgb = parts.slice(0, 3).map(part => number(part, 255));
  else if (call[1].startsWith('hsl')) rgb = hslToRgb(parseFloat(parts[0]), parseFloat(parts[1]) / 100, parseFloat(parts[2]) / 100);
  else {
    const L = number(parts[0]);
    let a = number(parts[1], 0.4);
    let b = number(parts[2], 0.4);
    if (call[1] === 'oklch') {
      const hue = parseFloat(parts[2]) * Math.PI / 180;
      [a, b] = [a * Math.cos(hue), a * Math.sin(hue)];
    }
    rgb = oklabToRgb([L, a, b]);
  }
  if (![...rgb, alpha].every(Number.isFinite)) return null;
  return [...rgb.map(v => Math.round(Math.max(0, Math.min(255, v)))), Math.max(0, Math.min(1, alpha))];
}

function hslToRgb(h, s, l) {
  const f = n => {
    const k = (n + h / 30) % 12;
    return Math.round(255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
  };
  return [f(0), f(8), f(4)];
}

export const toHex = rgb => '#' + rgb.slice(0, 3).map(v => Math.round(v).toString(16).padStart(2, '0')).join('');

const LINEAR = Float64Array.from({length: 256}, (_, i) => {
  const v = i / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
});
const linear = v => LINEAR[Math.max(0, Math.min(255, Math.round(v)))];

export const luminance = ([r, g, b]) => 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);

/** WCAG contrast ratio, 1..21. */
export function contrast(a, b) {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

export function toOklab([r, g, b]) {
  const [R, G, B] = [linear(r), linear(g), linear(b)];
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
          1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
          0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}

export function oklabToRgb([L, a, b]) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
          -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
          -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s].map(v => {
    const c = v <= 0.0031308 ? 12.92 * v : 1.055 * Math.max(0, v) ** (1 / 2.4) - 0.055;
    return Math.max(0, Math.min(255, c * 255));
  });
}

/** Perceptual distance; about 0.02 is barely visible, 1 is black to white. */
export function distance(a, b) {
  const [x, y] = [toOklab(a), toOklab(b)];
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
}

export function chroma(rgb) {
  const [, a, b] = toOklab(rgb);
  return Math.hypot(a, b);
}

export const WHITE = [255, 255, 255];
export const INK = [23, 24, 28];

/** Text or single-colour logo on `bg`. White is preferred on brand colours. */
export function readableOn(bg) {
  const white = contrast(bg, WHITE);
  return white >= 2.6 || white >= contrast(bg, INK) ? WHITE : INK;
}

/**
 * Picks the brand colour from weighted votes [{color, weight, soft}]. Similar
 * votes add up; neutral colours almost never identify a brand. Soft votes come
 * from interface styles: alone they do not make the result `firm`.
 */
export function brandColor(votes) {
  const groups = [];
  for (const vote of votes) {
    if (!vote.color) continue;
    const color = vote.color.slice(0, 3);
    const vivid = Math.min(1, chroma(color) / 0.12);
    const light = luminance(color);
    let weight = vote.weight * vivid;
    if (vivid < 0.3 || light > 0.86 || light < 0.004) weight *= 0.05;
    const near = groups.find(group => distance(group.color, color) < 0.09);
    if (near) {
      if (weight > near.top) Object.assign(near, {color, top: weight});
      near.weight += weight;
      near.hard += vote.soft ? 0 : weight;
    } else {
      groups.push({color, weight, top: weight, hard: vote.soft ? 0 : weight});
    }
  }
  groups.sort((a, b) => b.weight - a.weight);
  return {best: groups[0]?.weight >= 5 ? groups[0].color : null,
          firm: groups[0]?.hard >= 8,
          all: groups.filter(group => group.weight >= 2).map(group => group.color)};
}
