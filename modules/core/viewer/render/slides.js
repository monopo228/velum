// Draws the slide model produced by the PPT and ODP parsers. Lengths are points.
import '../../shared/t.js';
import {el, imageUrls, cssZoom} from './common.js';
import {drawBlocks} from './flow.js';

const pt = v => `${Math.round(v * 100) / 100}pt`;

export function render(model, host) {
  const urls = imageUrls(model.images), stack = el('div', {class: 'stack'});
  const pages = model.slides.map((slide, n) => {
    const s = el('article', {class: 'slide', 'aria-label': $t`Слайд ${n + 1}`});
    s.style.width = pt(model.w); s.style.height = pt(model.h);
    if (slide.bg?.img !== undefined) { s.style.background = `center / 100% 100% url("${urls[slide.bg.img]}")`; }
    else if (typeof slide.bg === 'string') s.style.background = slide.bg;
    for (const x of slide.shapes) s.append(shape(x, urls));
    stack.append(s);
    return s;
  });
  host.append(stack);
  const outline = model.slides.map((s, i) => ({level: 1, title: `${i + 1}. ${title(s)}`, go: () => pages[i].scrollIntoView()}));
  return {pages, outline, setZoom: cssZoom(stack), width: model.w * 96 / 72, landscape: model.w > model.h, print: true, pageSize: `${model.w}pt ${model.h}pt`};
}

const title = s => s.shapes.find(x => x.blocks?.[0]?.r)?.blocks[0].r.map(r => r.t ?? ' ').join('').slice(0, 80) ?? '';

function shape(x, urls) {
  const e = el('div'), s = e.style;
  s.left = pt(x.x); s.top = pt(x.y); s.width = pt(x.w); s.height = pt(x.h);
  if (x.rot) s.transform = `rotate(${x.rot}deg)`;
  if (x.geom === 'line') {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), l = document.createElementNS(svg.namespaceURI, 'line');
    const p = {x1: '0', y1: x.flip ? '100%' : '0', x2: '100%', y2: x.flip ? '0' : '100%', stroke: x.stroke ?? '#000', 'stroke-width': pt(x.sw ?? 1)};
    for (const [k, v] of Object.entries(p)) l.setAttribute(k, v);
    svg.style.cssText = 'width:100%;height:100%;min-width:1px;min-height:1px;overflow:visible';
    svg.append(l); e.append(svg);
    return e;
  }
  if (x.geom === 'ellipse') s.borderRadius = '50%';
  if (x.geom === 'round') s.borderRadius = pt(Math.min(x.w, x.h) / 6);
  if (x.fill) s.background = x.fill;
  if (x.stroke) s.boxShadow = `inset 0 0 0 ${pt(Math.max(0.5, x.sw ?? 1))} ${x.stroke}`;
  if (x.img !== undefined) e.append(el('img', {src: urls[x.img], alt: ''}));
  if (x.missing) { s.outline = '1px dashed #999'; e.append(el('small', {}, $t('Изображение в формате WMF/EMF не поддерживается'))); }
  if (x.blocks) {
    s.justifyContent = {middle: 'center', bottom: 'flex-end'}[x.valign] ?? 'flex-start';
    if (x.pad) s.padding = x.pad.map(pt).join(' ');
    const f = el('div', {class: 'flow'});
    drawBlocks(x.blocks, f, urls); e.append(f);
  }
  return e;
}
