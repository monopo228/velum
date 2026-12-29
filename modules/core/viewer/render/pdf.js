// PDF through pdf.js. The text layer of every page is built up front so that
// Ctrl+F, selection and extensions see the whole document; only the bitmaps
// are created and dropped as pages scroll by.
import '../../shared/t.js';
import * as pdfjs from '../vendor/pdfjs/pdf.min.mjs';
import {el, linkTo, breathe, blobUrl, loaded} from './common.js';
import {recognise, overlay} from '../ocr.js';

const at = p => new URL(`../vendor/pdfjs/${p}`, import.meta.url).href;
pdfjs.GlobalWorkerOptions.workerSrc = at('pdf.worker.min.mjs');
const CSS_UNITS = 96 / 72, KEEP = 12, MAX_PIXELS = 24e6;

export async function render(bytes, host, {askPassword}) {
  const task = pdfjs.getDocument({data: bytes, cMapUrl: at('cmaps/'), cMapPacked: true, standardFontDataUrl: at('standard_fonts/'),
    wasmUrl: at('wasm/'), iccUrl: at('iccs/'), isEvalSupported: false, enableXfa: false, verbosity: 0});
  task.onPassword = (set, reason) => askPassword(reason === pdfjs.PasswordResponses.INCORRECT_PASSWORD).then(p => p === null ? task.destroy() : set(p));
  let pdf;
  try { pdf = await task.promise; } catch (e) {
    throw new Error(/password|destroyed/i.test(`${e.name} ${e.message}`) ? $t('Документ защищён паролем') : $t('PDF повреждён или не является документом PDF'));
  }
  const root = el('div', {class: 'stack pdf'}), first = await pdf.getPage(1), base = first.getViewport({scale: 1});
  const pages = [], views = [];
  let scale = CSS_UNITS, alive = true;
  for (let i = 0; i < pdf.numPages; i++) {
    const p = el('article', {class: 'pdf-page', 'aria-label': $t`Страница ${i + 1}`});
    p.style.setProperty('--w', base.width); p.style.setProperty('--h', base.height);
    pages.push(p); views.push({n: i, el: p, visible: false});
    root.append(p);
  }
  host.append(root);

  const load = v => v.page ??= pdf.getPage(v.n + 1).then(p => {
    v.vp = p.getViewport({scale: 1});
    v.el.style.setProperty('--w', v.vp.width); v.el.style.setProperty('--h', v.vp.height);
    return p;
  });
  const text = v => v.text ??= (async () => {
    const page = await load(v), content = await page.getTextContent();
    v.chars = content.items.reduce((n, i) => n + (i.str?.trim().length ?? 0), 0);
    if (content.items.length) {
      const layer = el('div', {class: 'textLayer'});
      await new pdfjs.TextLayer({textContentSource: content, container: layer, viewport: v.vp}).render();
      // The library sizes the layer in pixels of its own; the page already has a size.
      layer.style.width = layer.style.height = '';
      const end = el('div', {class: 'endOfContent'});
      layer.append(end);
      layer.addEventListener('mousedown', () => layer.classList.add('selecting'));
      v.el.append(layer);
    }
    for (const a of await page.getAnnotations().catch(() => [])) {
      if (a.subtype !== 'Link' || !(a.url || a.dest)) continue;
      const [x1, y1, x2, y2] = pdfjs.Util.normalizeRect(v.vp.convertToViewportRectangle(a.rect));
      const link = el('a', {class: 'link', 'aria-label': $t('Ссылка')}), s = link.style;
      s.left = `${x1 / v.vp.width * 100}%`; s.top = `${y1 / v.vp.height * 100}%`;
      s.width = `${(x2 - x1) / v.vp.width * 100}%`; s.height = `${(y2 - y1) / v.vp.height * 100}%`;
      if (a.url) { linkTo(link, a.url); if (!link.href) continue; }
      else { link.href = '#'; link.addEventListener('click', e => { e.preventDefault(); goTo(a.dest); }); }
      v.el.append(link);
    }
  })();
  const release = () => pages.forEach(p => p.querySelector('.selecting')?.classList.remove('selecting'));
  document.addEventListener('mouseup', release);

  const goTo = async dest => {
    if (typeof dest === 'string') dest = await pdf.getDestination(dest);
    if (!dest) return;
    const n = typeof dest[0] === 'number' ? dest[0] : await pdf.getPageIndex(dest[0]).catch(() => -1);
    if (!views[n]) return;
    await load(views[n]);
    const y = dest[1]?.name === 'XYZ' && typeof dest[3] === 'number' ? views[n].vp.convertToViewportPoint(0, dest[3])[1] * scale : 0;
    host.scrollTop += pages[n].getBoundingClientRect().top - host.getBoundingClientRect().top + Math.max(0, y - 10);
  };

  const paint = async v => {
    const want = Math.min(scale * devicePixelRatio, Math.sqrt(MAX_PIXELS / (base.width * base.height)));
    if (v.painted === want || v.busy) return;
    v.busy = true;
    try {
      const page = await load(v), viewport = page.getViewport({scale: want});
      const c = el('canvas', {width: Math.ceil(viewport.width), height: Math.ceil(viewport.height), 'aria-hidden': 'true'});
      v.job = page.render({canvas: c, viewport});
      await v.job.promise;
      v.canvas?.remove(); v.canvas = c; v.painted = want; v.used = performance.now();
      v.el.prepend(c);
      const live = views.filter(x => x.canvas).sort((a, b) => a.used - b.used);
      for (const old of live.slice(0, Math.max(0, live.length - KEEP))) if (!old.visible) drop(old);
    } catch {} finally { v.busy = false; v.job = null; }
    if (v.visible && alive && v.painted && v.painted !== Math.min(scale * devicePixelRatio, Math.sqrt(MAX_PIXELS / (base.width * base.height)))) paint(v);
  };
  const drop = v => { v.canvas.width = 0; v.canvas.remove(); v.canvas = v.painted = null; };
  const seen = new IntersectionObserver(entries => {
    for (const e of entries) {
      const v = views[pages.indexOf(e.target)];
      v.visible = e.isIntersecting;
      if (v.visible) paint(v); else v.job?.cancel();
    }
  }, {root: host, rootMargin: '60% 0px'});
  pages.forEach(p => seen.observe(p));

  const outline = [];
  const collect = (items, level) => { for (const i of items ?? []) { outline.push({title: i.title, level, go: () => goTo(i.dest)}); if (level < 6) collect(i.items, level + 1); } };
  collect(await pdf.getOutline().catch(() => null), 1);

  // Text of all pages, nearest first is not needed: a page takes a few milliseconds.
  const allText = (async () => {
    for (const v of views) { if (!alive) return; await text(v).catch(() => {}); if (v.n % 4 === 3) await breathe(); }
    return views.filter(v => !v.chars).map(v => v.n);
  })();

  const picture = async (v, target) => {
    const page = await load(v), viewport = page.getViewport({scale: Math.min(target, Math.sqrt(MAX_PIXELS / (v.vp.width * v.vp.height)))});
    const c = el('canvas', {width: Math.ceil(viewport.width), height: Math.ceil(viewport.height)});
    await page.render({canvas: c, viewport, intent: 'print'}).promise;
    const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.92));
    c.width = 0;
    return {blob, k: viewport.scale};
  };
  return {
    pages, outline, width: base.width * CSS_UNITS, allText, print: true, pdf: true, pageSize: `${base.width}pt ${base.height}pt`, startFit: true,
    setZoom(z) {
      scale = z * CSS_UNITS;
      root.style.setProperty('--total-scale-factor', scale);
      root.style.setProperty('--k', scale / 1);
      views.forEach(v => { v.el.style.setProperty('--k', scale / (v.ocrScale ?? 1)); if (v.visible) paint(v); });
    },
    async ocr(langs, progress, current) {
      const empty = await allText, list = empty?.length ? empty : [current];
      let found = 0;
      for (const [i, n] of list.entries()) {
        const v = views[n], {blob, k} = await picture(v, 300 / 72);
        const lines = await recognise(blob, langs, p => progress((i + p) / list.length, i + 1, list.length));
        if (!alive) return 0;
        v.ocrScale = k; v.el.style.setProperty('--k', scale / k);
        v.el.querySelector('.recognised')?.remove();
        v.el.append(overlay(lines)); found += lines.length;
      }
      return found;
    },
    async preparePrint(target, progress) {
      for (const v of views) {
        const {blob} = await picture(v, 200 / 72), img = el('img', {alt: '', src: blobUrl(blob, 'image/jpeg')});
        await loaded(img); target.append(img); progress((v.n + 1) / views.length);
      }
    },
    destroy() { alive = false; seen.disconnect(); document.removeEventListener('mouseup', release); task.destroy(); },
  };
}
