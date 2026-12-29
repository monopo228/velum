// Local text recognition with Tesseract. Engine and language data are bundled
// and loaded on first use; nothing is downloaded or sent anywhere.
import {el} from './render/common.js';

export const LANGS = {rus: 'Русский', eng: 'English', srp: 'Српски (ћирилица)', srp_latn: 'Srpski (latinica)'};
const at = p => new URL(`vendor/${p}`, import.meta.url).href;
// The order matters to Tesseract: with English before Serbian Latin the letters
// č, ć, ž, š come out as digits.
const ORDER = ['srp_latn', 'rus', 'srp', 'eng'];
let engine, key, timer;

export async function recognise(image, langs, onProgress = () => {}) {
  clearTimeout(timer);
  const want = ORDER.filter(l => langs.includes(l)).join('+') || 'rus';
  if (key !== want) {
    await stop();
    const {default: T} = await import('./vendor/tesseract/tesseract.esm.min.js');
    key = want;
    engine = T.createWorker(want, 1, {workerPath: at('tesseract/worker.min.js'), corePath: at('tesseract/tesseract-core-simd-lstm.wasm.js'),
      langPath: at('tessdata'), gzip: true, workerBlobURL: false, cacheMethod: 'none',
      logger: m => { if (m.status === 'recognizing text') notify(m.progress); }, errorHandler: () => {}});
  }
  notify = onProgress;
  try {
    const {data} = await (await engine).recognize(image, {}, {blocks: true, text: true});
    const lines = (data.blocks ?? []).flatMap(b => b.paragraphs.flatMap(p => p.lines));
    return lines.map(l => ({text: l.words.map(w => w.text).join(' '), x: l.bbox.x0, y: l.bbox.y0, w: l.bbox.x1 - l.bbox.x0, h: l.bbox.y1 - l.bbox.y0})).filter(l => l.text.trim());
  } catch (e) {
    await stop();
    throw e;
  } finally {
    timer = setTimeout(stop, 60000);  // Frees about 100 MB once idle.
  }
}
let notify = () => {};

export async function stop() {
  const old = engine;
  engine = key = undefined;
  if (old) await old.then(w => w.terminate(), () => {});
}

// Transparent selectable text over the picture. --k is CSS px per image px.
const pen = document.createElement('canvas').getContext('2d');
export function overlay(lines) {
  const layer = el('div', {class: 'recognised'});
  for (const l of lines) {
    const d = el('div', {textContent: l.text}), size = l.h * 0.95;
    pen.font = '100px sans-serif';
    const natural = pen.measureText(l.text).width * size / 100;
    for (const [k, v] of Object.entries({x: l.x, y: l.y, s: size})) d.style.setProperty(`--${k}`, v);
    if (natural) d.style.transform = `scaleX(${l.w / natural})`;
    layer.append(d, el('br'));
  }
  return layer;
}
