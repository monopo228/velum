// QR decoding with zxing-wasm. Runs wherever there is a canvas: the service
// worker, the document viewer, tests. Everything stays on this computer.
import {safeLink} from './link.js';
import {prepareZXingModule, readBarcodes} from './vendor/zxing-wasm/index.js';

let prepared = false;
// Without this the library would load its wasm from a CDN.
export function prepare(overrides = {
  locateFile: () => new URL('./vendor/zxing-wasm/zxing_reader.wasm', import.meta.url).href}) {
  if (prepared) return;
  prepared = true;
  prepareZXingModule({overrides});
}

const FORMATS = ['QRCode', 'MicroQRCode', 'RMQRCode'];

// -> [{text, points}], points: four corners as fractions of the picture size.
export async function decode(imageData, {thorough = true} = {}) {
  prepare();
  const found = await readBarcodes(imageData, {formats: FORMATS, tryHarder: thorough,
    tryRotate: thorough, tryDownscale: thorough, tryInvert: true, maxNumberOfSymbols: 10});
  const {width, height} = imageData;
  return found.filter(code => code.isValid && code.text).map(({text, position: p}) => ({
    text, points: [p.topLeft, p.topRight, p.bottomRight, p.bottomLeft].map(({x, y}) => [x / width, y / height])}));
}

// Tries a reduced copy first and the larger one only when nothing was found.
// crop: fractions {x, y, width, height} of the source to look at.
export async function decodePicture(source, {sides = [900, 1800], crop} = {}) {
  const box = crop ?? {x: 0, y: 0, width: 1, height: 1};
  const from = {x: box.x * source.width, y: box.y * source.height,
    width: Math.max(1, box.width * source.width), height: Math.max(1, box.height * source.height)};
  const largest = Math.max(from.width, from.height);
  let previous = 0;
  for (const side of sides) {
    const scale = Math.min(1, side / largest);
    if (scale === previous) break;  // The picture was already at full size.
    previous = scale;
    // A quiet zone around the picture: many codes are cropped to the edge.
    const width = Math.max(1, Math.round(from.width * scale));
    const height = Math.max(1, Math.round(from.height * scale));
    const pad = Math.max(8, Math.round(Math.max(width, height) * 0.04));
    const canvas = new OffscreenCanvas(width + pad * 2, height + pad * 2);
    const context = canvas.getContext('2d', {willReadFrequently: true});
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(source, from.x, from.y, from.width, from.height, pad, pad, width, height);
    const codes = await decode(context.getImageData(0, 0, canvas.width, canvas.height));
    if (codes.length) {
      return codes.map(({text, points}) => ({text, points: points.map(([x, y]) =>
        [(x * canvas.width - pad) / width, (y * canvas.height - pad) / height])}));
    }
  }
  return [];
}

export async function decodeBlob(blob, options) {
  const bitmap = await createImageBitmap(blob);
  try {
    return await decodePicture(bitmap, options);
  } finally {
    bitmap.close();
  }
}

// For the document viewer: pass the canvas of a rendered page.
// -> [{text, link, points}] with corners in canvas pixels.
export async function scanCanvas(canvas) {
  const codes = await decodePicture(canvas);
  return codes.map(({text, points}) => ({text, link: safeLink(text),
    points: points.map(([x, y]) => [x * canvas.width, y * canvas.height])}));
}
