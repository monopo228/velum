// Draws the flow model produced by the DOC, RTF and ODT parsers.
// Blocks: {r: runs, style, label} | {rows, cols} | {pb: 1}. Lengths are points.
// Every value reaches the page through DOM properties, never through markup.
import {el, linkTo, imageUrls, cssZoom, breathe} from './common.js';

const FALLBACK = {calibri: 'Carlito', cambria: 'Caladea', 'times new roman': '"Liberation Serif"', arial: '"Liberation Sans"'};
const fontName = f => `${JSON.stringify(f)}, ${FALLBACK[f.toLowerCase()] ?? ''}${FALLBACK[f.toLowerCase()] ? ', ' : ''}sans-serif`;
const pt = v => `${Math.round(v * 100) / 100}pt`;

export function drawBlocks(blocks, into, urls) {
  for (const b of blocks) if (b.rows) into.append(table(b, urls)); else if (b.r) into.append(paragraph(b, urls));
}

function paragraph(b, urls) {
  const s = b.style ?? {}, p = el(s.h ? `h${s.h}` : 'p'), st = p.style;
  if (s.align) st.textAlign = s.align;
  if (s.ml) st.marginLeft = pt(s.ml);
  if (s.mr > 0) st.marginRight = pt(s.mr);
  if (s.ti) st.textIndent = pt(s.ti);
  if (s.mt) st.marginTop = pt(s.mt);
  if (s.mb) st.marginBottom = pt(s.mb);
  if (s.lh) st.lineHeight = s.lh * 1.15;
  if (s.bg) st.backgroundColor = s.bg;
  const size = b.r.find(r => r.sz)?.sz;
  if (size) st.fontSize = pt(size);
  if (b.label) {
    const l = el('span', {class: 'label'}, `${b.label} `), w = s.ti < 0 ? -s.ti : 0;
    if (w) l.style.minWidth = pt(w);
    l.style.textIndent = 0;
    const f = b.r.find(r => r.t); if (f?.f) l.style.fontFamily = fontName(f.f); if (f?.c) l.style.color = f.c;
    p.append(l);
  }
  for (const r of b.r) p.append(run(r, urls, size));
  return p;
}

function run(r, urls, size) {
  if (r.br) return el('br');
  if (r.img !== undefined) {
    const i = el('img', {src: urls[r.img], alt: ''});
    if (r.w > 0 && r.h > 0) { i.style.width = pt(r.w); i.style.aspectRatio = `${r.w} / ${r.h}`; }
    return i;
  }
  const e = r.href ? linkTo(el('a'), r.href) : el('span'), s = e.style;
  e.textContent = r.t;
  if (r.b) s.fontWeight = 'bold';
  if (r.i) s.fontStyle = 'italic';
  if (r.u || r.s) s.textDecoration = `${r.u ? 'underline ' : ''}${r.s ? 'line-through' : ''}`;
  if (r.va) { s.verticalAlign = r.va; s.fontSize = '65%'; } else if (r.sz && r.sz !== size) s.fontSize = pt(r.sz);
  if (r.c) s.color = r.c;
  if (r.bg) s.backgroundColor = r.bg;
  if (r.f) s.fontFamily = fontName(r.f);
  return e;
}

function table(t, urls) {
  const e = el('table');
  if (t.cols?.length) {
    const g = el('colgroup');
    for (const w of t.cols) { const c = el('col'); c.style.width = pt(w); g.append(c); }
    e.append(g); e.style.width = pt(t.cols.reduce((a, b) => a + b, 0)); e.style.tableLayout = 'fixed';
  }
  const body = el('tbody');
  for (const r of t.rows) {
    const tr = el('tr');
    for (const c of r.cells) {
      const td = el('td', {colSpan: c.cs || 1, rowSpan: c.rs || 1, class: c.bd ? 'bd' : ''});
      if (c.bg) td.style.backgroundColor = c.bg;
      drawBlocks(c.b, td, urls); tr.append(td);
    }
    body.append(tr);
  }
  e.append(body);
  return e;
}

export async function render(model, host) {
  const urls = imageUrls(model.images), {page} = model, stack = el('div', {class: 'stack'});
  const parts = [[]];
  for (const b of model.blocks) if (b.pb) parts.push([]); else parts.at(-1).push(b);
  const pages = [], outline = [];
  host.append(stack);
  for (const blocks of parts) {
    const p = el('article', {class: 'sheet-of-paper flow'}), s = p.style;
    s.width = pt(page.w); s.minHeight = pt(page.h);
    s.padding = [page.mt, page.mr, page.mb, page.ml].map(v => pt(Math.max(0, v))).join(' ');
    for (let i = 0; i < blocks.length; i += 400) { drawBlocks(blocks.slice(i, i + 400), p, urls); if (blocks.length > 400) await breathe(); }
    for (const h of p.querySelectorAll('h1,h2,h3,h4')) if (h.textContent.trim()) outline.push({title: h.textContent, level: +h.tagName[1], go: () => h.scrollIntoView()});
    stack.append(p); pages.push(p);
  }
  return {pages, outline, setZoom: cssZoom(stack), width: page.w * 96 / 72, print: true,
    pageSize: `${page.w}pt ${page.h}pt`, pageMargin: [page.mt, page.mr, page.mb, page.ml].map(v => pt(Math.max(0, v))).join(' ')};
}
