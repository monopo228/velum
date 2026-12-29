// Text recognition on this computer (Tesseract). Runs in the offscreen document.
import Tesseract from './vendor/tesseract.esm.min.js';

const LATIN = ['srp_latn', 'eng'], CYRILLIC = ['rus', 'srp'];
const IDLE_MS = 90000, WORK_SIDE = 2400;
let engine, languages = '', timer;

async function ready(wanted) {
  clearTimeout(timer);
  const at = name => new URL(`./vendor/${name}`, import.meta.url).href;
  engine ??= Tesseract.createWorker(wanted, 1, {workerPath: at('worker.min.js'), corePath: at('tesseract-core-simd-lstm.wasm.js'),
    langPath: at('tessdata'), workerBlobURL: false, gzip: false, cacheMethod: 'none'});
  const worker = await engine;
  if (languages && languages !== wanted.join()) await worker.reinitialize(wanted, 1);
  languages = wanted.join();
  return worker;
}
export const busy = () => Boolean(engine);
function rest() {
  timer = setTimeout(async () => {
    const old = engine;
    engine = undefined;
    languages = '';
    (await old)?.terminate();
  }, IDLE_MS);
}

/** Small text needs enlarging, huge photos do not need their full size. */
async function prepare(blob) {
  const bitmap = await createImageBitmap(blob);
  const long = Math.max(bitmap.width, bitmap.height);
  const scale = Math.min(WORK_SIDE / long, long < 1200 ? 2.5 : 1.5, 3);
  const canvas = new OffscreenCanvas(Math.round(bitmap.width * scale), Math.round(bitmap.height * scale));
  const context = canvas.getContext('2d', {willReadFrequently: true});
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.imageSmoothingQuality = 'high';
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return {canvas, context, scale, width: bitmap.width, height: bitmap.height};
}

const letters = text => text.match(/\p{L}/gu)?.length ?? 0;
function collect(data) {
  const found = [];
  for (const block of data.blocks ?? []) for (const paragraph of block.paragraphs) {
    const lines = paragraph.lines.map(line => ({...line, words: line.words.filter(word => word.confidence > 45)}))
        .filter(line => line.words.length);
    const text = lines.map(line => line.words.map(word => word.text).join(' ')).join(' ').replace(/(\p{L})- (?=\p{Ll})/gu, '$1');
    if (letters(text) < 2) continue;
    const boxes = lines.flatMap(line => line.words.map(word => word.bbox));
    found.push({text, lines: lines.length, box: [Math.min(...boxes.map(b => b.x0)), Math.min(...boxes.map(b => b.y0)),
      Math.max(...boxes.map(b => b.x1)), Math.max(...boxes.map(b => b.y1))],
      sure: lines.flatMap(line => line.words).reduce((sum, word) => sum + word.confidence, 0) / boxes.length});
  }
  return found;
}
const score = found => found.reduce((sum, each) => sum + letters(each.text) * each.sure, 0);

/** Background and text colour of a box: the border average and what differs most. */
function colours(context, [x0, y0, x1, y1]) {
  const x = Math.max(0, x0 - 2), y = Math.max(0, y0 - 2);
  const {data, width, height} = context.getImageData(x, y, Math.max(1, x1 - x + 2), Math.max(1, y1 - y + 2));
  const edge = [], step = Math.max(1, Math.floor(width * height / 4000));
  for (let i = 0; i < width; i += 3) edge.push(i, (height - 1) * width + i);
  for (let i = 0; i < height; i += 3) edge.push(i * width, i * width + width - 1);
  const middle = channel => edge.map(i => data[i * 4 + channel]).sort((a, b) => a - b)[edge.length >> 1];
  const back = [0, 1, 2].map(middle);
  const far = i => Math.abs(data[i] - back[0]) + Math.abs(data[i + 1] - back[1]) + Math.abs(data[i + 2] - back[2]);
  const samples = [];
  for (let i = 0; i < width * height; i += step) samples.push([far(i * 4), i * 4]);
  samples.sort((a, b) => b[0] - a[0]);
  const top = samples.slice(0, Math.max(1, samples.length * 0.06 | 0));
  const front = [0, 1, 2].map(c => Math.round(top.reduce((sum, [, i]) => sum + data[i + c], 0) / top.length));
  return {back, front};
}

let queue = Promise.resolve();
export function recognize(blob, hint) {
  const task = queue.then(async () => {
    const {canvas, context, scale, width, height} = await prepare(blob);
    const png = await canvas.convertToBlob({type: 'image/png'});
    const read = async wanted => collect((await (await ready(wanted)).recognize(png, {}, {blocks: true, text: false})).data);
    // One alphabet at a time is faster and does not mix look-alike letters.
    const [first, second] = hint === 'cyrillic' ? [CYRILLIC, LATIN] : [LATIN, CYRILLIC];
    let found = await read(first);
    const mean = score(found) / Math.max(1, found.reduce((sum, each) => sum + letters(each.text), 0));
    if (mean < 82) {
      const other = await read(second);
      if (score(other) > score(found)) found = other;
    }
    return {width, height, parts: found.map(({text, lines, box}) =>
      ({text, lines, box: box.map(v => v / scale), ...colours(context, box)}))};
  });
  queue = task.catch(() => {});
  return task.finally(rest);
}
