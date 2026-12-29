// Pictures, mainly as a source for text recognition.
import '../../shared/t.js';
import {el, blobUrl, loaded} from './common.js';
import {recognise, overlay} from '../ocr.js';

export async function render(bytes, mime, host) {
  const img = el('img', {alt: ''}), box = el('div', {class: 'image'}, img), stack = el('div', {class: 'stack'}, box);
  img.src = blobUrl(bytes, mime);
  try { await loaded(img); } catch { throw new Error($t('Изображение повреждено или имеет неподдерживаемый формат')); }
  const w = img.naturalWidth, h = img.naturalHeight;
  host.append(stack);
  return {
    pages: [box], width: w, print: true, fitDown: true,
    setZoom(z) { box.style.width = `${w * z}px`; box.style.height = `${h * z}px`; box.style.setProperty('--k', z); },
    async ocr(langs, progress) {
      // Small text is recognised far better when enlarged.
      const k = Math.min(3, Math.max(1, 1600 / Math.max(w, h)), Math.sqrt(16e6 / (w * h)));
      const c = new OffscreenCanvas(Math.round(w * k), Math.round(h * k)), g = c.getContext('2d');
      g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
      const lines = await recognise(await c.convertToBlob(), langs, progress);
      for (const l of lines) for (const p of ['x', 'y', 'w', 'h']) l[p] /= k;
      box.querySelector('.recognised')?.remove();
      box.append(overlay(lines));
      return lines.length;
    },
  };
}
