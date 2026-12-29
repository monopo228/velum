// Draws QR codes from stored module grids, so the tests need no encoder.
import {readFileSync} from 'node:fs';
import {crc32, deflateSync} from 'node:zlib';

export const CODES = JSON.parse(readFileSync(new URL('fixtures/codes.json', import.meta.url), 'utf8'));

// codes: [{name, cx, cy, size, angle, inverted}] -> ImageData-like object.
export function scene(width, height, codes, {contrast = 1, noise = 0, seed = 1} = {}) {
  let state = seed;
  const random = () => (state = (state * 1664525 + 1013904223) >>> 0) / 4294967296;
  const data = new Uint8ClampedArray(width * height * 4);
  const cos = codes.map(({angle = 0}) => Math.cos(angle)), sin = codes.map(({angle = 0}) => Math.sin(angle));
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let value = 130 + 50 * Math.sin(x / 37) + 40 * Math.cos(y / 23);
      codes.forEach(({name, cx, cy, size, inverted}, i) => {
        const {rows} = CODES[name];
        const side = rows.length, unit = size / (side + 8);
        const dx = x - cx, dy = y - cy;
        const u = (dx * cos[i] + dy * sin[i]) / unit + side / 2, v = (dy * cos[i] - dx * sin[i]) / unit + side / 2;
        if (u < -4 || v < -4 || u >= side + 4 || v >= side + 4) return;
        const dark = (rows[Math.floor(v)]?.[Math.floor(u)] === '#') !== Boolean(inverted);
        value = 128 + (dark ? -110 : 110) * contrast;
      });
      value += (random() - 0.5) * noise;
      const at = (y * width + x) * 4;
      data[at] = data[at + 1] = data[at + 2] = value;
      data[at + 3] = 255;
    }
  }
  return {data, width, height, colorSpace: 'srgb'};
}

export function png({data, width, height}) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) raw.set(data.subarray(y * width * 4, (y + 1) * width * 4), y * (width * 4 + 1) + 1);
  const chunk = (type, body) => {
    const out = Buffer.alloc(12 + body.length);
    out.writeUInt32BE(body.length);
    out.write(type, 4, 'latin1');
    body.copy(out, 8);
    out.writeUInt32BE(crc32(out.subarray(4, 8 + body.length)), 8 + body.length);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width);
  header.writeUInt32BE(height, 4);
  header.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw, {level: 1})), chunk('IEND', Buffer.alloc(0))]);
}
