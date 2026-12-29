// Draws every product icon from branding/velum.svg into overlay/ and modules/core/icons.
//   node tools/make_icons.mjs
import {copyFileSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {launch} from '../tests/cdp.mjs';

const repo = fileURLToPath(new URL('..', import.meta.url));
const logo = readFileSync(path.join(repo, 'branding/velum.svg'), 'utf8').trim();
const inner = logo.replace(/^<svg[^>]*>|<\/svg>$/g, '');
const mono = color => logo.replace(/#[0-9a-f]{6}/g, color);
const place = (x, y, size) => `<svg x="${x}" y="${y}" width="${size}" height="${size}" viewBox="89 86 1064 1064">${inner}</svg>`;
const sheet = label => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256">
  <path d="M60 8h96l56 56v168a16 16 0 0 1-16 16H60a16 16 0 0 1-16-16V24A16 16 0 0 1 60 8Z" fill="#fff" stroke="#b9c3d6" stroke-width="6"/>
  <path d="M156 8l56 56h-40a16 16 0 0 1-16-16Z" fill="#d5dceb"/>
  ${label ? `${place(80, 76, 96)}<rect x="28" y="182" width="136" height="54" rx="10" fill="#d93025"/><text x="96" y="222" text-anchor="middle" font-family="Segoe UI" font-weight="700" font-size="40" fill="#fff">${label}</text>` : place(68, 92, 120)}</svg>`;
const name = color => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 97 22"><text x="0" y="17.5" font-family="Segoe UI Variable Display, Segoe UI" font-weight="600" font-size="20" letter-spacing="-.2" fill="${color}">Velum</text></svg>`;
const centered = part => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${place(50 - part / 2, 50 - part / 2, part)}</svg>`;

const browser = await launch('icons');
const page = await browser.open('about:blank');
// -> {png: Buffer, rgba: Buffer}
async function draw(svg, width, height = width) {
  const {png, rgba} = await page.eval(`(async () => {
    const image = new Image();
    image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(${JSON.stringify(svg)}.replace('<svg ', '<svg width="${width * 8}" height="${height * 8}" '));
    await image.decode();
    const canvas = new OffscreenCanvas(${width}, ${height}), c = canvas.getContext('2d');
    c.imageSmoothingQuality = 'high';
    c.drawImage(image, 0, 0, ${width}, ${height});
    const base64 = async blob => (await new Promise(r => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(blob); })).split(',')[1];
    return {png: await base64(await canvas.convertToBlob()), rgba: await base64(new Blob([c.getImageData(0, 0, ${width}, ${height}).data]))};
  })()`);
  return {png: Buffer.from(png, 'base64'), rgba: Buffer.from(rgba, 'base64')};
}
function bitmap({rgba}, size) {
  const head = Buffer.alloc(40), mask = Buffer.alloc(Math.ceil(size / 32) * 4 * size), pixels = Buffer.alloc(size * size * 4);
  head.writeUInt32LE(40, 0); head.writeInt32LE(size, 4); head.writeInt32LE(size * 2, 8);
  head.writeUInt16LE(1, 12); head.writeUInt16LE(32, 14); head.writeUInt32LE(pixels.length, 20);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const from = (y * size + x) * 4, to = ((size - 1 - y) * size + x) * 4;
    pixels[to] = rgba[from + 2]; pixels[to + 1] = rgba[from + 1]; pixels[to + 2] = rgba[from]; pixels[to + 3] = rgba[from + 3];
    if (!rgba[from + 3]) mask[(size - 1 - y) * Math.ceil(size / 32) * 4 + (x >> 3)] |= 128 >> (x & 7);
  }
  return Buffer.concat([head, pixels, mask]);
}
async function ico(svg) {
  const parts = [];
  for (const size of [16, 20, 24, 32, 40, 48, 64, 256]) {
    const image = await draw(svg, size);
    parts.push([size, size === 256 ? image.png : bitmap(image, size)]);
  }
  const head = Buffer.alloc(6 + 16 * parts.length);
  head.writeUInt16LE(1, 2); head.writeUInt16LE(parts.length, 4);
  let offset = head.length;
  parts.forEach(([size, data], i) => {
    const at = 6 + 16 * i;
    head[at] = head[at + 1] = size & 255;
    head.writeUInt16LE(1, at + 4); head.writeUInt16LE(32, at + 6);
    head.writeUInt32LE(data.length, at + 8); head.writeUInt32LE(offset, at + 12);
    offset += data.length;
  });
  return Buffer.concat([head, ...parts.map(([, data]) => data)]);
}
const theme = path.join(repo, 'overlay/chrome/app/theme');
const put = (file, data) => { mkdirSync(path.dirname(file), {recursive: true}); writeFileSync(file, data); };
try {
  for (const size of [16, 24, 48, 64, 128, 256]) put(`${theme}/chromium/product_logo_${size}.png`, (await draw(logo, size)).png);
  put(`${theme}/chromium/product_logo_22_mono.png`, (await draw(mono('#fff'), 22)).png);
  put(`${theme}/chromium/product_logo.svg`, logo + '\n');
  put(`${theme}/chromium/product_logo_animation.svg`, logo + '\n');
  for (const [scale, dir] of [[1, 'default_100_percent'], [2, 'default_200_percent']]) {
    for (const size of [16, 32]) put(`${theme}/${dir}/chromium/product_logo_${size}.png`, (await draw(logo, size * scale)).png);
    put(`${theme}/${dir}/chromium/product_logo_name_22.png`, (await draw(name('#1b2233'), 97 * scale, 22 * scale)).png);
    put(`${theme}/${dir}/chromium/product_logo_name_22_white.png`, (await draw(name('#fff'), 97 * scale, 22 * scale)).png);
  }
  const icon = await ico(logo);
  for (const file of ['chromium', 'app_list', 'omnibox_everywhere']) put(`${theme}/chromium/win/${file}.ico`, icon);
  put(`${theme}/chromium/win/chromium_doc.ico`, await ico(sheet('')));
  put(`${theme}/chromium/win/chromium_pdf.ico`, await ico(sheet('PDF')));
  put(`${theme}/chromium/win/tiles/Logo.png`, (await draw(centered(56), 600)).png);
  put(`${theme}/chromium/win/tiles/SmallLogo.png`, (await draw(centered(72), 176)).png);
  copyFileSync(path.join(repo, 'branding/velum.svg'), path.join(repo, 'modules/core/icons/velum.svg'));
  for (const size of [16, 32, 48, 128]) put(path.join(repo, `modules/core/icons/velum-${size}.png`), (await draw(logo, size)).png);
  // The same outline for the icons that the browser draws itself, 24 units wide.
  const n = value => +(value).toFixed(2), X = x => n((x - 89) * 24 / 1064), Y = y => n((y - 86) * 24 / 1064), R = n(512 * 24 / 1064);
  const curve = (...p) => `CUBIC_TO, ${p.map((v, i) => i % 2 ? Y(v) : X(v)).join(', ')},\n`;
  const sky = `MOVE_TO, ${X(196)}, ${Y(903)},\nARC_TO, ${R}, ${R}, 0, 1, 1, ${X(1052)}, ${Y(894)},\n${curve(970, 911, 905, 917, 837, 913)}LINE_TO, ${X(752)}, ${Y(184)},\n${curve(463, 337, 176, 607, 196, 903)}CLOSE,\n`;
  const water = `MOVE_TO, ${X(196)}, ${Y(903)},\n${curve(295, 832, 462, 842, 609, 879.5)}${curve(770, 920, 885, 929, 1052, 894)}ARC_TO, ${R}, ${R}, 0, 0, 1, ${X(196)}, ${Y(903)},\nCLOSE`;
  const note = '// Made by tools/make_icons.mjs of Vela.\n\nCANVAS_DIMENSIONS, 24,\n';
  const icons = path.join(repo, 'overlay/components/vector_icons/chromium');
  put(`${icons}/product.icon`, `${note}${sky}${water}\n`);
  put(`${icons}/product_refresh.icon`, `${note}PATH_COLOR_ARGB, 0xFF, 0x01, 0x91, 0xFD,\n${sky}NEW_PATH,\nPATH_COLOR_ARGB, 0xFF, 0x09, 0xFD, 0xE3,\n${water}\n`);
  // Everything on one picture, to look at.
  const row = background => `<g><rect width="700" height="300" fill="${background}"/>${[16, 24, 32, 48, 128, 256].map((s, i) => place([10, 36, 70, 112, 170, 310][i], 20, s)).join('')}</g>`;
  put(path.join(repo, 'branding/preview.png'), (await draw(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 700 600">${row('#fff')}<g transform="translate(0 300)">${row('#010518')}</g><svg x="580" y="20" width="100" height="100">${sheet('PDF')}</svg><svg x="580" y="140" width="100" height="100">${sheet('')}</svg></svg>`, 700, 600)).png);
} finally { await browser.close(); }
