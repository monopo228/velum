// Icons for the quick access button: 64x64 PNG in base64.
import '../shared/t.js';
const SIDE = 64;

async function toPng(source) {
  const canvas = Object.assign(document.createElement('canvas'), {width: SIDE, height: SIDE});
  const {width, height} = source;
  const scale = SIDE / Math.max(width, height);
  const context = canvas.getContext('2d');
  context.imageSmoothingQuality = 'high';
  context.drawImage(source, (SIDE - width * scale) / 2, (SIDE - height * scale) / 2, width * scale, height * scale);
  return canvas.toDataURL('image/png').split(',')[1];
}

async function decode(blob) {
  const url = URL.createObjectURL(blob);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    // An SVG without a size of its own has none until it gets one.
    if (!image.width || !image.height) image.width = image.height = SIDE;
    return image;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export const fromFile = async blob => toPng(await decode(blob));

async function get(url) {
  const response = await fetch(url, {credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(8000)});
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response;
}

// The icon a site declares for itself: a small tab icon that is still sharp
// beats a large app icon, which usually has a plate and margins.
export async function fromSite(address) {
  const links = [];
  let base = address;
  try {
    const response = await get(address);
    base = response.url;
    const page = new DOMParser().parseFromString(await response.text(), 'text/html');
    for (const link of page.querySelectorAll('link[rel~="icon" i], link[rel="apple-touch-icon" i]')) {
      const href = link.getAttribute('href');
      if (!href) continue;
      const vector = /svg/i.test(link.type) || /\.svg([?#]|$)/i.test(href);
      const size = Math.max(0, ...(link.getAttribute('sizes') ?? '').split(/\s+/).map(s => parseInt(s) || 0));
      const touch = link.rel.toLowerCase() === 'apple-touch-icon';
      links.push({url: new URL(href, base).href, rank: vector ? 0 : touch ? 3 : size >= 32 ? 1 : 2});
    }
  } catch {}  // The site may refuse the page but still serve its icon.
  links.sort((a, b) => a.rank - b.rank);
  links.push({url: new URL('/favicon.ico', base).href});
  for (const {url} of links) {
    try {
      return await toPng(await decode(await (await get(url)).blob()));
    } catch {}
  }
  throw new Error($t('Сайт не отдал значок'));
}
