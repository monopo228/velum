// OpenDocument text and presentation -> flow / slide models.
import '../../shared/t.js';
import {parseXml, kid, kids, walk, textOf} from '../lib/xml.js';
import {number} from './doc.js';
import {same} from './rtf.js';

const UNIT = {pt: 1, in: 72, cm: 72 / 2.54, mm: 72 / 25.4, pc: 12, px: 0.75};
const len = s => { const m = /^(-?[\d.]+)(pt|in|cm|mm|pc|px)$/.exec(s ?? ''); return m ? m[1] * UNIT[m[2]] : undefined; };
const col = c => /^#[0-9a-f]{6}$/i.test(c ?? '') ? c : undefined;
const MIME = {png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp'};

export function parseOdf(files, slides) {
  const xml = n => files.has(n) ? kids(parseXml(files.get(n)))[0] : undefined;
  if (files.has('META-INF/manifest.xml') && [...walk(xml('META-INF/manifest.xml'), 'manifest:encryption-data')].length) {
    throw new Error($t('Документ защищён паролем. Просмотр зашифрованных файлов OpenDocument не поддерживается'));
  }
  const content = xml('content.xml'), styleDoc = xml('styles.xml');
  if (!content) throw new Error($t('Документ повреждён: нет content.xml'));
  const images = [], imageIds = new Map();
  const image = href => {
    const path = href?.replace(/^\.\//, ''), mime = MIME[/\.(\w+)$/.exec(path ?? '')?.[1]?.toLowerCase()];
    if (!mime || !files.has(path)) return;
    if (!imageIds.has(path)) imageIds.set(path, images.push({mime, bytes: files.get(path)}) - 1);
    return imageIds.get(path);
  };

  // Styles: content.xml automatic styles shadow those of styles.xml.
  const table = new Map(), defaults = {}, lists = new Map(), layouts = new Map(), masters = new Map(), fonts = new Map();
  const scan = (root, scope) => {
    for (const f of walk(root, 'style:font-face')) fonts.set(f.a['style:name'], f.a['svg:font-family']?.replace(/^'|'$/g, ''));
    for (const box of kids(root).filter(k => /office:(automatic-|master-)?styles/.test(k.n))) for (const s of kids(box)) {
      const name = s.a['style:name'], fam = s.a['style:family'];
      if (s.n === 'style:style') table.set(`${scope}${fam}/${name}`, s);
      else if (s.n === 'style:default-style') defaults[fam] = s;
      else if (s.n === 'text:list-style') lists.set(scope + name, s);
      else if (s.n === 'style:page-layout') layouts.set(name, kid(s, 'style:page-layout-properties'));
      else if (s.n === 'style:master-page') masters.set(name, s);
    }
  };
  if (styleDoc) scan(styleDoc, '');
  scan(content, 'c:');
  const cache = new Map();
  const styleOf = (fam, name, scope = 'c:', depth = 0) => {
    const key = `${scope}${fam}/${name}`;
    if (cache.has(key)) return cache.get(key);
    const s = table.get(key) ?? table.get(`${fam}/${name}`);
    const base = s && s.a['style:parent-style-name'] && depth < 20 ? styleOf(fam, s.a['style:parent-style-name'], scope, depth + 1) : own(defaults[fam]);
    const mine = own(s);
    const out = {};
    for (const k of ['t', 'p', 'g', 'c', 'm']) out[k] = {...base[k], ...mine[k]};
    out.list = mine.list ?? base.list; out.h = mine.h ?? base.h;
    cache.set(key, out);
    return out;
  };
  const own = s => {
    const props = n => kid(s, `style:${n}-properties`)?.a ?? {};
    return {t: props('text'), p: props('paragraph'), g: props('graphic'), c: props('table-cell'), m: {...props('drawing-page'), ...props('table-column')},
      list: s?.a['style:list-style-name'], h: s?.a['style:default-outline-level']};
  };
  const runStyle = (a, parentSize) => {
    const r = {};
    const sz = a['fo:font-size'];
    r.sz = /%$/.test(sz) ? parentSize * parseFloat(sz) / 100 : len(sz) ?? parentSize;
    if (/bold|[6-9]00/.test(a['fo:font-weight'])) r.b = 1;
    if (/italic|oblique/.test(a['fo:font-style'])) r.i = 1;
    if ((a['style:text-underline-style'] ?? 'none') !== 'none') r.u = 1;
    if ((a['style:text-line-through-style'] ?? 'none') !== 'none') r.s = 1;
    const c = col(a['fo:color']); if (c) r.c = c;
    const bg = col(a['fo:background-color']); if (bg) r.bg = bg;
    const f = fonts.get(a['style:font-name']) ?? a['fo:font-family']; if (f) r.f = f.replace(/^'|'$/g, '');
    const pos = a['style:text-position']; if (pos && !/^0%/.test(pos)) r.va = /^(sub|-)/.test(pos) ? 'sub' : 'super';
    return r;
  };

  const inline = (node, attrs, ctx, out, href) => {
    const put = t => {
      if (!t) return;
      const run = {t, ...runStyle(attrs, ctx.size)};
      if (href) run.href = href;
      const last = out.at(-1);
      if (last?.t !== undefined && same(last, run)) last.t += t; else out.push(run);
    };
    for (const c of node.c) {
      if (typeof c === 'string') { put(c.replace(/[ \t\r\n]+/g, ' ')); continue; }
      switch (c.n) {
        case 'text:span': inline(c, {...attrs, ...styleOf('text', c.a['text:style-name'], ctx.scope).t}, ctx, out, href); break;
        case 'text:a': inline(c, attrs, ctx, out, c.a['xlink:href']); break;
        case 'text:s': put('\u00a0'.repeat(Math.min(1000, +(c.a['text:c'] ?? 1)))); break;
        case 'text:tab': put('\t'); break;
        case 'text:line-break': out.push({br: 1}); break;
        case 'text:note': ctx.notes?.push(c); put(textOf(kid(c, 'text:note-citation') ?? {c: []})); break;
        case 'office:annotation': case 'text:tracked-changes': case 'office:annotation-end': break;
        case 'text:soft-page-break': break;
        case 'draw:frame': case 'draw:a': {
          const f = c.n === 'draw:a' ? kid(c, 'draw:frame') : c;
          if (f) frame(f, ctx, out);
          break;
        }
        default: if (/^(text|presentation):/.test(c.n) && !/bookmark|reference-mark-(start|end)|sequence-decl/.test(c.n)) inline(c, attrs, ctx, out, href);
          else if (/^draw:(custom-shape|rect|g)$/.test(c.n) && ctx.after) ctx.after.push(...blocksOf(c, ctx));
      }
    }
  };
  const frame = (f, ctx, out) => {
    const img = kid(f, 'draw:image'), box = kid(f, 'draw:text-box');
    if (img) {
      const i = kids(f, 'draw:image').map(x => image(x.a['xlink:href'])).find(x => x !== undefined);
      out.push(i === undefined ? {t: $t('[изображение не поддерживается]'), c: '#888', sz: 9} : {img: i, w: len(f.a['svg:width']), h: len(f.a['svg:height'])});
    } else if (box) ctx.after?.push(...blocksOf(box, ctx));
    else if (kid(f, 'draw:object')) out.push({t: $t('[встроенный объект не поддерживается]'), c: '#888', sz: 9});
  };

  const paragraph = (n, ctx) => {
    const st = styleOf(ctx.family ?? 'paragraph', n.a['text:style-name'], ctx.scope);
    const p = {...ctx.p, ...st.p}, t = {...ctx.t, ...st.t}, size = len(t['fo:font-size']) ?? ctx.size ?? 12;
    const r = [], after = [];
    inline(n, t, {...ctx, size, after}, r);
    const style = {}, set = (k, v) => { if (v) style[k] = v; };
    set('align', {center: 'center', end: 'right', right: 'right', justify: 'justify'}[p['fo:text-align']]);
    set('ml', len(p['fo:margin-left'])); set('mr', len(p['fo:margin-right'])); set('ti', len(p['fo:text-indent']));
    set('mt', len(p['fo:margin-top'])); set('mb', len(p['fo:margin-bottom']));
    set('lh', /%$/.test(p['fo:line-height']) ? parseFloat(p['fo:line-height']) / 100 : undefined);
    set('bg', col(p['fo:background-color']));
    if (n.n === 'text:h') style.h = Math.min(6, +(n.a['text:outline-level'] ?? st.h ?? 1) || 1);
    const out = [];
    if (p['fo:break-before'] === 'page' && !ctx.cell) out.push({pb: 1});
    if (!r.length && ctx.slide) r.push({t: '\u200b', sz: size});
    out.push({r: trim(r), style}, ...after);
    if (p['fo:break-after'] === 'page' && !ctx.cell) out.push({pb: 1});
    return out;
  };

  const counters = new Map();
  const list = (n, ctx, level = 1, style, state) => {
    style = n.a['text:style-name'] ?? style ?? ctx.list;
    const def = lists.get((ctx.scope ?? 'c:') + style) ?? lists.get(style);
    const lvl = kids(def).find(k => +k.a['text:level'] === level);
    const key = `${style}/${level}`;
    let count = state?.count ?? (n.a['text:continue-numbering'] === 'true' || n.a['text:continue-list'] ? counters.get(key) ?? 0 : +(lvl?.a['text:start-value'] ?? 1) - 1);
    const out = [];
    for (const item of kids(n)) {
      let first = item.n === 'text:list-item';
      if (first) count = item.a['text:start-value'] ? +item.a['text:start-value'] : count + 1;
      for (const c of kids(item)) {
        if (c.n === 'text:list') { out.push(...list(c, ctx, level + 1, style)); first = false; continue; }
        const made = block(c, ctx);
        const p = made.find(b => b.r);
        if (p && lvl && p.r.some(r => r.t !== '\u200b')) {
          const pos = kid(lvl, 'style:list-level-properties'), al = kid(pos, 'style:list-level-label-alignment')?.a;
          const ml = len(al?.['fo:margin-left']) ?? (len(pos?.a['text:space-before']) ?? 0) + (len(pos?.a['text:min-label-width']) ?? 18);
          const ti = len(al?.['fo:text-indent']) ?? -(len(pos?.a['text:min-label-width']) ?? 18);
          p.style.ml = al && p.style.ml ? p.style.ml : ml || 18 * level; p.style.ti = al && p.style.ti ? p.style.ti : ti;
          if (first) {
            if (lvl.n === 'text:list-level-style-number') {
              const f = lvl.a['style:num-format'];
              if (f) p.label = (lvl.a['style:num-prefix'] ?? '') + number(count, {I: 1, i: 2, A: 3, a: 4}[f]) + (lvl.a['style:num-suffix'] ?? '');
            } else { const ch = lvl.a['text:bullet-char'] ?? '•'; p.label = /[\ue000-\uf8ff]/.test(ch) ? '•' : ch; }
          }
          first = false;
        }
        out.push(...made);
      }
    }
    counters.set(key, count);
    return out;
  };

  const tableOf = (n, ctx) => {
    const cols = [], t = {rows: []};
    const colNodes = x => { for (const c of kids(x)) if (c.n === 'table:table-column') {
      const w = len(styleOf('table-column', c.a['table:style-name'], ctx.scope).m['style:column-width']) ?? 60;
      for (let i = 0; i < Math.min(200, +(c.a['table:number-columns-repeated'] ?? 1)); i++) cols.push(w);
    } else if (/table:table-(header-)?columns|table-column-group/.test(c.n)) colNodes(c); };
    colNodes(n);
    const rowNodes = x => { for (const r of kids(x)) if (r.n === 'table:table-row') {
      const cells = [];
      for (const c of kids(r, 'table:table-cell')) {
        const s = styleOf('table-cell', c.a['table:style-name'], ctx.scope);
        const bd = Object.entries(s.c).some(([k, v]) => /^fo:border/.test(k) && !/none/.test(v)) || Object.entries(s.p).some(([k, v]) => /^fo:border/.test(k) && !/none/.test(v));
        cells.push({b: blocksOf(c, {...ctx, cell: 1, p: {...ctx.p, ...s.p}, t: {...ctx.t, ...s.t}}), cs: +(c.a['table:number-columns-spanned'] ?? 1), rs: +(c.a['table:number-rows-spanned'] ?? 1),
          bg: col(s.c['fo:background-color']) ?? col(s.g['draw:fill-color']), bd: bd ? 1 : undefined});
      }
      t.rows.push({cells});
    } else if (/table:table-(header-)?rows|table-row-group/.test(r.n)) rowNodes(r); };
    rowNodes(n);
    if (cols.length) t.cols = cols;
    return t;
  };

  const block = (n, ctx) => {
    switch (n.n) {
      case 'text:p': case 'text:h': return paragraph(n, ctx);
      case 'text:list': return list(n, ctx);
      case 'table:table': return [tableOf(n, ctx)];
      case 'text:section': case 'text:index-body': case 'text:table-of-content': case 'text:alphabetical-index': case 'text:bibliography':
      case 'text:illustration-index': case 'text:index-title': return blocksOf(n, ctx);
      case 'draw:frame': { const out = [], after = []; frame(n, {...ctx, after}, out); return [...(out.length ? [{r: out, style: {}}] : []), ...after]; }
      default: return [];
    }
  };
  const blocksOf = (n, ctx) => kids(n).flatMap(c => block(c, ctx));

  const layout = m => layouts.get(m?.a['style:page-layout-name'])?.a ?? {};
  const body = kid(content, 'office:body');
  if (!slides) {
    const l = layout(masters.get('Standard') ?? [...masters.values()][0]);
    const notes = [], ctx = {size: 12, notes};
    const blocks = blocksOf(kid(body, 'office:text'), ctx);
    while (blocks[0]?.pb) blocks.shift();
    if (notes.length) {
      blocks.push({r: [{t: $t('Сноски'), b: 1, sz: 10, c: '#666'}], style: {mt: 18}});
      for (const n of notes.slice()) { const b = blocksOf(kid(n, 'text:note-body'), ctx); if (b[0]) b[0].label = textOf(kid(n, 'text:note-citation')); blocks.push(...b); }
    }
    return {page: {w: len(l['fo:page-width']) ?? 595, h: len(l['fo:page-height']) ?? 842, mt: len(l['fo:margin-top']) ?? 57, mr: len(l['fo:margin-right']) ?? 57,
      mb: len(l['fo:margin-bottom']) ?? 57, ml: len(l['fo:margin-left']) ?? 57}, blocks, images};
  }

  const pages = kids(kid(body, 'office:presentation'), 'draw:page');
  const l0 = layout(masters.get(pages[0]?.a['draw:master-page-name']));
  const w = len(l0['fo:page-width']) ?? 720, h = len(l0['fo:page-height']) ?? 540;
  const fills = new Map();
  if (styleDoc) for (const f of walk(styleDoc, 'draw:fill-image')) fills.set(f.a['draw:name'], f.a['xlink:href']);
  const fillOf = g => {
    if (g['draw:fill'] === 'solid') return col(g['draw:fill-color']);
    if (g['draw:fill'] === 'gradient') return col(g['draw:fill-color']);
    if (g['draw:fill'] === 'bitmap') { const i = image(fills.get(g['draw:fill-image-name'])); if (i !== undefined) return {img: i}; }
  };
  const shapesIn = (node, scope, skipPh, out = [], dx = 0, dy = 0) => {
    for (const n of kids(node)) {
      if (n.n === 'draw:g') { shapesIn(n, scope, skipPh, out, dx, dy); continue; }
      if (n.n === 'draw:a') { shapesIn(n, scope, skipPh, out, dx, dy); continue; }
      if (!/^draw:(frame|custom-shape|rect|ellipse|circle|line|connector|path|polygon|polyline)$/.test(n.n)) continue;
      if (skipPh && n.a['presentation:class']) continue;
      const a = n.a, fam = a['presentation:style-name'] ? 'presentation' : 'graphic';
      const st = styleOf(fam, a['presentation:style-name'] ?? a['draw:style-name'], scope), g = st.g;
      const s = {x: len(a['svg:x']) ?? 0, y: len(a['svg:y']) ?? 0, w: len(a['svg:width']) ?? 0, h: len(a['svg:height']) ?? 0, geom: 'rect'};
      const tr = a['draw:transform'];
      if (tr) {
        const rot = /rotate\s*\(\s*(-?[\d.]+)/.exec(tr), mv = /translate\s*\(\s*(\S+?)[\s,]+(\S+?)\s*\)/.exec(tr);
        if (mv) { s.x = len(mv[1]) ?? 0; s.y = len(mv[2]) ?? 0; }
        if (rot) {
          // ODF rotates about the origin before translating; CSS about the centre.
          const q = -rot[1], cx = s.w / 2, cy = s.h / 2;
          s.x += cx * Math.cos(q) - cy * Math.sin(q) - cx; s.y += cx * Math.sin(q) + cy * Math.cos(q) - cy;
          s.rot = q * 180 / Math.PI;
        }
      }
      if (/line|connector/.test(n.n) && a['svg:x1']) {
        const [x1, y1, x2, y2] = ['x1', 'y1', 'x2', 'y2'].map(k => len(a[`svg:${k}`]) ?? 0);
        Object.assign(s, {geom: 'line', x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.abs(x2 - x1), h: Math.abs(y2 - y1), flip: (x2 - x1) * (y2 - y1) < 0});
      } else if (/ellipse|circle/.test(n.n)) s.geom = 'ellipse';
      const geo = kid(n, 'draw:enhanced-geometry')?.a['draw:type'] ?? '';
      if (/ellipse/i.test(geo)) s.geom = 'ellipse'; else if (/round/i.test(geo)) s.geom = 'round';
      const f = fillOf(g); if (typeof f === 'string') s.fill = f;
      if (g['draw:stroke'] && g['draw:stroke'] !== 'none') { s.stroke = col(g['svg:stroke-color']) ?? '#000'; s.sw = len(g['svg:stroke-width']) || 0.75; }
      const imgs = kids(n, 'draw:image');
      if (imgs.length) { s.img = imgs.map(x => image(x.a['xlink:href'])).find(x => x !== undefined); if (s.img === undefined) s.missing = 1; }
      const ctx = {scope, slide: 1, cell: 1, size: len(st.t['fo:font-size']) ?? 18, t: st.t, p: st.p};
      const tb = kid(n, 'table:table');
      const box = kid(n, 'draw:text-box') ?? (n.n === 'draw:frame' ? null : n);
      if (tb) { s.blocks = [tableOf(tb, ctx)]; for (const k of ['img', 'missing', 'fill', 'stroke']) delete s[k];
        s.pad = [0, 0, 0, 0];
        // Office writes only a template name; without a grid the cells would run together.
        for (const row of s.blocks[0].rows) for (const c of row.cells) if (!c.bg) c.bd = 1;
      }
      else if (box && s.img === undefined) { const b = blocksOf(box, ctx); if (b[0]?.style) delete b[0].style.mt; if (b.length) s.blocks = b; }
      s.valign = {middle: 'middle', bottom: 'bottom'}[g['draw:textarea-vertical-align']] ?? 'top';
      s.pad ??= ['top', 'right', 'bottom', 'left'].map(k => len(g[`fo:padding-${k}`]) ?? len(g['fo:padding']) ?? 0);
      out.push(s);
    }
    return out;
  };
  const back = (name, scope) => { const m = styleOf('drawing-page', name, scope).m; return fillOf(m); };
  return {w, h, images, slides: pages.map(p => {
    const m = masters.get(p.a['draw:master-page-name']);
    return {bg: back(p.a['draw:style-name'], 'c:') ?? back(m?.a['draw:style-name'], '') ?? '#fff',
      shapes: [...(m ? shapesIn(m, '', true) : []), ...shapesIn(p, 'c:', false)]};
  })};
}

// Leading and trailing white space of a paragraph is not significant in ODF.
function trim(r) {
  if (r[0]?.t?.startsWith(' ')) r[0].t = r[0].t.trimStart();
  if (r.at(-1)?.t?.endsWith(' ')) r.at(-1).t = r.at(-1).t.trimEnd();
  return r.filter(x => x.t !== '');
}
