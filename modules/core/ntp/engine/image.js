// Pixel analysis of a logo candidate. Pure functions over RGBA arrays, so they
// run in unit tests without a browser.
import {distance, chroma, toOklab} from './color.js';

const SAME = 0.055;

const at = (data, i) => [data[i], data[i + 1], data[i + 2]];

export function alphaBox(data, w, h, threshold = 20) {
  return boxOf(w, h, i => data[i * 4 + 3] > threshold);
}

function boxOf(w, h, isInk) {
  let [x0, y0, x1, y1] = [w, h, -1, -1];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!isInk(y * w + x)) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  return x1 < 0 ? null : {x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1};
}

/**
 * The colour of the plate a logo sits on: a filled square, rounded square or
 * circle. Looks at the middle third of every side, slightly inside, where all
 * these shapes are opaque.
 */
export function findPlate(data, w, box) {
  if (box.w < 8 || box.h < 8) return null;
  const pixels = [];
  const insetX = Math.max(1, Math.round(box.w * 0.045));
  const insetY = Math.max(1, Math.round(box.h * 0.045));
  const push = (x, y) => pixels.push((y * w + x) * 4);
  const steps = 24;
  for (let k = 0; k < steps; k++) {
    const t = 0.35 + 0.3 * k / (steps - 1);
    const x = box.x + Math.min(box.w - 1, Math.round(box.w * t));
    const y = box.y + Math.min(box.h - 1, Math.round(box.h * t));
    push(x, box.y + insetY);
    push(x, box.y + box.h - 1 - insetY);
    push(box.x + insetX, y);
    push(box.x + box.w - 1 - insetX, y);
  }
  const opaque = pixels.filter(i => data[i + 3] > 235);
  if (opaque.length < pixels.length * 0.95) return null;
  const middle = c => opaque.map(i => data[i + c]).sort((a, b) => a - b)[opaque.length >> 1];
  const color = [middle(0), middle(1), middle(2)];
  const same = opaque.filter(i => distance(at(data, i), color) < SAME).length;
  return same >= opaque.length * 0.88 ? color : null;
}

/** Share-weighted colour clusters of the ink pixels, largest first. */
export function clusters(data, isInk) {
  const bins = new Map();
  let total = 0;
  for (let i = 0; i < data.length / 4; i++) {
    if (!isInk(i)) continue;
    const p = i * 4;
    const key = (data[p] >> 4) << 8 | (data[p + 1] >> 4) << 4 | data[p + 2] >> 4;
    let bin = bins.get(key);
    if (!bin) bins.set(key, bin = {n: 0, r: 0, g: 0, b: 0});
    bin.n++;
    bin.r += data[p];
    bin.g += data[p + 1];
    bin.b += data[p + 2];
    total++;
  }
  const sorted = [...bins.values()].sort((a, b) => b.n - a.n);
  const merged = [];
  for (const bin of sorted.slice(0, 400)) {
    const color = [bin.r / bin.n, bin.g / bin.n, bin.b / bin.n];
    const near = merged.find(group => distance(group.color, color) < 0.08);
    if (near) near.n += bin.n;
    else merged.push({color, n: bin.n});
  }
  merged.sort((a, b) => b.n - a.n);
  return {
    total,
    complexity: sorted.filter(bin => bin.n > total * 0.0006).length,
    colors: merged.slice(0, 8).map(group => ({color: group.color.map(Math.round), share: group.n / total})),
  };
}

/** Number of ink runs separated by empty columns: letters of a wordmark. */
export function countRuns(w, box, isInk) {
  let runs = 0;
  let inside = false;
  for (let x = box.x; x < box.x + box.w; x++) {
    let ink = false;
    for (let y = box.y; y < box.y + box.h && !ink; y++) ink = isInk(y * w + x);
    if (ink && !inside) runs++;
    inside = ink;
  }
  return runs;
}

/**
 * A sheet of small pictures (a CSS sprite): rows and columns of scattered ink
 * with mostly empty space between. No logo looks like this.
 */
export function isSheet(w, box, isInk, coverage) {
  if (coverage > 0.16 || countRuns(w, box, isInk) < 5) return false;
  let rows = 0;
  let inside = false;
  for (let y = box.y; y < box.y + box.h; y++) {
    let ink = false;
    for (let x = box.x; x < box.x + box.w && !ink; x++) ink = isInk(y * w + x);
    if (ink && !inside) rows++;
    inside = ink;
  }
  return rows > 1;
}

/** Makes the plate around a logo transparent, starting from the corners. */
export function knockOut(data, w, h, color) {
  const seen = new Uint8Array(w * h);
  const stack = [];
  const visit = (x, y) => {
    if (x < 0 || y < 0 || x >= w || y >= h || seen[y * w + x]) return;
    seen[y * w + x] = 1;
    const p = (y * w + x) * 4;
    const far = data[p + 3] < 20 ? 0 : distance(at(data, p), color);
    if (far < SAME) {
      data[p + 3] = 0;
      stack.push(x, y);
    } else if (far < 0.3) {
      // Anti-aliased rim: keep the pixel but fade it towards transparent.
      data[p + 3] = Math.round(data[p + 3] * far / 0.3);
    }
  };
  for (let x = 0; x < w; x++) { visit(x, 0); visit(x, h - 1); }
  for (let y = 0; y < h; y++) { visit(0, y); visit(w - 1, y); }
  while (stack.length) {
    const y = stack.pop();
    const x = stack.pop();
    visit(x + 1, y); visit(x - 1, y); visit(x, y + 1); visit(x, y - 1);
  }
  return data;
}

/** Position of a pixel on the line from the plate to the ink: its coverage. */
function along(pixel, from, to) {
  const [p, a, b] = [toOklab(pixel), toOklab(from), toOklab(to)];
  const d = b.map((v, i) => v - a[i]);
  const length = d.reduce((sum, v) => sum + v * v, 0);
  const t = Math.max(0, Math.min(1, d.reduce((sum, v, i) => sum + v * (p[i] - a[i]), 0) / length));
  return {t, off: Math.hypot(...p.map((v, i) => v - a[i] - t * d[i]))};
}

/**
 * Describes an image: where the logo is, what it sits on, its colours, and
 * whether it is a single-colour drawing that may be repainted.
 * Returns null for an empty image.
 */
export function analyse(data, w, h) {
  const outer = alphaBox(data, w, h);
  if (!outer) return null;
  const plate = findPlate(data, w, outer);
  const solid = i => data[i * 4 + 3] > 20;
  const isInk = plate ? i => solid(i) && distance(at(data, i * 4), plate) >= SAME : solid;
  const box = plate ? boxOf(w, h, isInk) : outer;
  if (!box) {
    // A plain filled shape: the shape itself is the drawing.
    return {box: outer, plate: null, runs: 1, complexity: 1, coverage: 1,
            colors: [{color: plate, share: 1}], mono: plate, transparent: outer.w * outer.h < w * h};
  }
  const strong = plate ? isInk : i => data[i * 4 + 3] > 150;
  let info = clusters(data, strong);
  if (!info.total) info = clusters(data, isInk);

  let mono = null;
  if (plate) {
    // The purest ink is the populated cluster farthest from the plate.
    const ink = info.colors.filter(c => c.share > 0.04)
        .sort((a, b) => distance(b.color, plate) - distance(a.color, plate))[0]?.color;
    if (ink) {
      let [on, all] = [0, 0];
      for (let i = 0; i < w * h; i++) {
        if (!isInk(i) || data[i * 4 + 3] < 200) continue;
        all++;
        if (along(at(data, i * 4), plate, ink).off < 0.05) on++;
      }
      if (on >= all * 0.97) mono = ink;
    }
  } else {
    const main = info.colors[0].color;
    let [near, all] = [0, 0];
    for (let i = 0; i < w * h; i++) {
      if (!strong(i)) continue;
      all++;
      if (distance(at(data, i * 4), main) < 0.1) near++;
    }
    if (near >= all * 0.965) mono = main;
  }
  let covered = 0;
  for (let i = 0; i < w * h; i++) if (isInk(i)) covered++;
  // A picture that fills its square but has an uneven rim (a gradient).
  let edge = null;
  if (!plate) {
    const rim = [[], [], []];
    let clear = 0;
    for (let i = 0; i < w * h; i++) {
      const [x, y] = [i % w, (i / w) | 0];
      if (x && y && x < w - 1 && y < h - 1) continue;
      if (data[i * 4 + 3] < 235) clear++;
      for (let c = 0; c < 3; c++) rim[c].push(data[i * 4 + c]);
    }
    if (!clear) edge = rim.map(list => list.sort((a, b) => a - b)[list.length >> 1]);
  }
  return {box, plate, mono, edge, colors: info.colors, complexity: info.complexity,
          runs: countRuns(w, box, isInk), coverage: covered / (box.w * box.h),
          sheet: isSheet(w, box, isInk, covered / (box.w * box.h)), transparent: !plate};
}

/**
 * Share of its own size at which a picture has real detail, 0..1. A small icon
 * that somebody enlarged has soft edges: a step from one colour to another
 * takes several pixels there instead of one.
 */
export function realScale(data, w, h) {
  const steps = [];
  const top = [0, 0, 0, 0];
  const low = [255, 255, 255, 255];
  const value = (p, c) => c === 3 ? data[p + 3] : data[p + c] * data[p + 3] / 255;
  for (let y = 0; y < h - 1; y++) {
    for (let x = 0; x < w - 1; x++) {
      const p = (y * w + x) * 4;
      let step = 0;
      for (let c = 0; c < 4; c++) {
        const v = value(p, c);
        if (v > top[c]) top[c] = v;
        if (v < low[c]) low[c] = v;
        step = Math.max(step, Math.abs(v - value(p + 4, c)), Math.abs(v - value(p + w * 4, c)));
      }
      if (step > 6) steps.push(step);
    }
  }
  const range = Math.max(...top.map((v, c) => v - low[c]));
  if (steps.length < 12 || range < 40) return 1;
  steps.sort((a, b) => b - a);
  const sharp = steps[Math.floor(steps.length * 0.04)] / range;
  return sharp >= 0.6 ? 1 : Math.max(0.1, sharp);
}

/** Turns a single-colour logo on a plate into an alpha mask. */
export function toMask(data, plate, ink) {
  for (let p = 0; p < data.length; p += 4) {
    const {t} = along(at(data, p), plate, ink);
    data[p + 3] = Math.round(data[p + 3] * (t < 0.06 ? 0 : t));
    [data[p], data[p + 1], data[p + 2]] = ink;
  }
  return data;
}

/** Photographs and banners are not logos. */
export const isPhoto = info => info.complexity > 170 && !info.mono;

export const vividShare = info => info.colors.reduce(
    (sum, {color, share}) => sum + (chroma(color) > 0.06 ? share : 0), 0);
