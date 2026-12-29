// PowerPoint 97-2003 binary (MS-PPT) -> slide model (see render/slides.js).
// All coordinates are converted from master units (1/576") to points.
import '../../shared/t.js';
import {blipImage} from '../lib/cfb.js';

const utf16 = new TextDecoder('utf-16le'), cp1252 = new TextDecoder('windows-1252');
const view = b => new DataView(b.buffer, b.byteOffset, b.byteLength);

function records(b, depth = 0) {
  const out = [], v = view(b);
  for (let i = 0; i + 8 <= b.length;) {
    const h = v.getUint16(i, true), type = v.getUint16(i + 2, true), len = v.getUint32(i + 4, true);
    out.push(record(b, i, h, type, len, depth));
    i += 8 + len;
  }
  return out;
}
function record(b, i, h, type, len, depth) {
  const body = b.subarray(i + 8, Math.min(b.length, i + 8 + len));
  const r = {type, inst: h >> 4, body, v: view(body)};
  let kids;
  Object.defineProperty(r, 'kids', {get: () => kids ??= (h & 15) === 15 && depth < 40 ? records(body, depth + 1) : []});
  return r;
}
const child = (r, type, inst) => r?.kids.find(k => k.type === type && (inst === undefined || k.inst === inst));

export function parsePpt(cfb) {
  const doc = cfb.get('PowerPoint Document'), dv = view(doc), user = cfb.get('Current User');
  if (!user || !doc) throw new Error($t('Презентация повреждена'));
  if (view(user).getUint32(12, true) === 0xf3d1c4df) throw new Error($t('Презентация защищена паролем. Просмотр таких файлов не поддерживается'));
  const persist = new Map();
  let edit = view(user).getUint32(16, true), docId;
  for (let n = 0; edit && n < 1000 && edit + 28 <= doc.length; n++) {
    docId ??= dv.getUint32(edit + 24, true);
    const dir = dv.getUint32(edit + 20, true), end = dir + 8 + dv.getUint32(dir + 4, true);
    for (let q = dir + 8; q + 4 <= end && q + 4 <= doc.length;) {
      const e = dv.getUint32(q, true), id = e & 0xfffff, count = e >>> 20;
      q += 4;
      for (let k = 0; k < count && q + 4 <= doc.length; k++, q += 4) if (!persist.has(id + k)) persist.set(id + k, dv.getUint32(q, true));
    }
    edit = dv.getUint32(edit + 16, true);
  }
  const load = id => {
    const o = persist.get(id);
    return o === undefined || o + 8 > doc.length ? undefined
      : record(doc, o, dv.getUint16(o, true), dv.getUint16(o + 2, true), dv.getUint32(o + 4, true), 0);
  };
  const root = load(docId);
  if (root?.type !== 0x3e8) throw new Error($t('Презентация повреждена'));
  const atom = child(root, 0x3e9), w = atom.v.getInt32(0, true) / 8, h = atom.v.getInt32(4, true) / 8;
  const fonts = (child(child(root, 0x3f2), 0x7d5)?.kids ?? []).filter(k => k.type === 0xfb7).map(k => utf16.decode(k.body.subarray(0, 64)).split('\0')[0]);

  const images = [], blips = [], cache = new Map(), pictures = cfb.get('Pictures');
  for (const b of child(child(child(root, 0x40b), 0xf000), 0xf001)?.kids ?? []) blips.push(b.type === 0xf007 && b.body.length >= 32 ? b.v.getUint32(28, true) : -1);
  const image = pib => {
    if (cache.has(pib)) return cache.get(pib);
    const at = blips[pib - 1];
    let i;
    if (pictures && at >= 0 && at + 8 < pictures.length) {
      const img = blipImage(pictures.subarray(at + 8, at + 8 + view(pictures).getUint32(at + 4, true)));
      if (img) i = images.push(img) - 1;
    }
    cache.set(pib, i);
    return i;
  };

  const lists = inst => {
    const out = [];
    for (const k of child(root, 0xff0, inst)?.kids ?? []) {
      if (k.type === 0x3f3) out.push({ref: k.v.getUint32(0, true), id: k.v.getUint32(12, true), texts: []});
      else if (k.type === 0xf9f) out.at(-1)?.texts.push({type: k.v.getUint32(0, true)});
      else textAtom(out.at(-1)?.texts.at(-1), k);
    }
    return out;
  };
  const masters = new Map(lists(1).map(m => [m.id, m]));
  const master = id => {
    const m = masters.get(id);
    if (!m) return;
    if (!m.rec) {
      m.rec = load(m.ref);
      m.styles = {};
      for (const k of m.rec?.kids ?? []) if (k.type === 0xfa3) m.styles[k.inst] = masterStyle(k);
    }
    return m;
  };

  const slides = lists(0).map(s => {
    const rec = load(s.ref), sa = child(rec, 0x3ef);
    if (!sa) return {shapes: []};
    const flags = sa.v.getUint16(20, true);
    let m = master(sa.v.getUint32(12, true));
    // Title masters point at the main master that owns the text styles.
    const own = m;
    if (m && !Object.keys(m.styles).length) m = master(child(m.rec, 0x3ef)?.v.getUint32(12, true)) ?? m;
    const scheme = readScheme(flags & 2 ? own?.rec : rec) ?? readScheme(rec) ?? readScheme(m?.rec) ?? [];
    const ctx = {scheme, styles: m?.styles ?? {}, fonts, image, texts: s.texts, h};
    const back = shapesOf(flags & 4 ? own?.rec : rec, ctx).bg ?? shapesOf(m?.rec, ctx).bg;
    const shapes = shapesOf(rec, ctx).shapes;
    const under = flags & 1 && own ? shapesOf(own.rec, {...ctx, texts: []}).shapes.filter(x => !x.ph) : [];
    return {bg: back ?? scheme[0] ?? '#fff', shapes: [...under, ...shapes]};
  });
  return {w, h, slides, images};
}

function readScheme(rec) {
  const a = rec?.kids.find(k => k.type === 0x7f0 && k.inst === 1);
  return a && Array.from({length: 8}, (_, i) => `rgb(${a.body[i * 4]},${a.body[i * 4 + 1]},${a.body[i * 4 + 2]})`);
}

function textAtom(t, k) {
  if (!t) return;
  if (k.type === 0xfa0) t.text = utf16.decode(k.body);
  else if (k.type === 0xfa8) t.text = cp1252.decode(k.body.map(c => c >= 128 && c < 160 ? 63 : c));
  else if (k.type === 0xfa1) t.style = k;
  else if (k.type === 0xff2) t.link = k;
}

function readPf(v, q, level) {
  const m = v.getUint32(q, true), p = {}; q += 4;
  const u16 = () => { q += 2; return v.getUint16(q - 2, true); };
  if (m & 15) { const f = u16(); if (m & 1) p.bullet = f & 1; }
  if (m & 0x80) p.char = String.fromCharCode(u16());
  if (m & 0x10) q += 2;
  if (m & 0x40) q += 2;
  if (m & 0x20) q += 4;
  if (m & 0x800) p.align = ['', 'center', 'right', 'justify'][u16()] ?? '';
  if (m & 0x1000) { const s = v.getInt16(q, true); q += 2; if (s > 0) p.lh = s / 100; }
  if (m & 0x2000) { const s = v.getInt16(q, true); q += 2; if (s < 0) p.mt = -s / 8; else p.mtp = s / 100; }
  if (m & 0x4000) q += 2;
  if (m & 0x100) p.ml = u16() / 8;
  if (m & 0x400) p.first = u16() / 8;
  if (m & 0x8000) q += 2;
  if (m & 0x100000) q += 2 + v.getUint16(q, true) * 4;
  if (m & 0x10000) q += 2;
  if (m & 0xe0000) q += 2;
  if (m & 0x200000) q += 2;
  return [p, q, level];
}
function readCf(v, q) {
  const m = v.getUint32(q, true), c = {}; q += 4;
  if (m & 0xffff) {
    const f = v.getUint16(q, true); q += 2;
    if (m & 1) c.b = f & 1;
    if (m & 2) c.i = f & 2 ? 1 : 0;
    if (m & 4) c.u = f & 4 ? 1 : 0;
  }
  if (m & 0x10000) { c.f = v.getUint16(q, true); q += 2; }
  if (m & 0x200000) q += 2;
  if (m & 0x400000) q += 2;
  if (m & 0x800000) q += 2;
  if (m & 0x20000) { c.sz = v.getUint16(q, true); q += 2; }
  if (m & 0x40000) { c.color = [v.getUint8(q), v.getUint8(q + 1), v.getUint8(q + 2), v.getUint8(q + 3)]; q += 4; }
  if (m & 0x80000) { const s = v.getInt16(q, true); q += 2; if (s) c.va = s > 0 ? 'super' : 'sub'; }
  return [c, q];
}
function masterStyle(k) {
  const out = [], n = k.v.getUint16(0, true);
  let q = 2;
  try {
    for (let i = 0; i < Math.min(n, 5); i++) {
      if (k.inst >= 5) q += 2;
      let p, c;
      [p, q] = readPf(k.v, q); [c, q] = readCf(k.v, q);
      out.push({p: {...out.at(-1)?.p, ...p}, c: {...out.at(-1)?.c, ...c}});
    }
  } catch {}
  return out;
}

const color = (c, scheme) => c && (c[3] < 8 ? scheme[c[3]] : `rgb(${c[0]},${c[1]},${c[2]})`);

function paragraphs(t, ctx) {
  const text = t.text ?? '';
  // Centred and half-size variants only store what differs from body or title.
  const parent = ctx.styles[{5: 1, 6: 0, 7: 1, 8: 1}[t.type]] ?? [], mine = ctx.styles[t.type] ?? [];
  const base = Array.from({length: Math.max(parent.length, mine.length)}, (_, i) => ({
    p: {...parent[i]?.p, ...mine[i]?.p}, c: {...parent[i]?.c, ...mine[i]?.c}}));
  const pfs = [], cfs = [];
  if (t.style) {
    const v = t.style.v;
    let q = 0;
    try {
      for (let left = text.length + 1; left > 0;) {
        const n = v.getUint32(q, true), level = v.getUint16(q + 4, true);
        let p; [p, q] = readPf(v, q + 6);
        pfs.push({n, p, level}); left -= n;
      }
      for (let left = text.length + 1; left > 0;) {
        const n = v.getUint32(q, true);
        let c; [c, q] = readCf(v, q + 4);
        cfs.push({n, c}); left -= n;
      }
    } catch {}
  }
  const at = (list, pos) => { for (const r of list) { if (pos < r.n) return r; pos -= r.n; } };
  const out = [];
  let pos = 0;
  for (const line of text.split('\r')) {
    const pf = at(pfs, pos), level = Math.min(pf?.level ?? 0, 4), m = base[level] ?? base[0] ?? {p: {}, c: {}};
    const p = {...m.p, ...pf?.p}, r = [];
    for (let i = 0; i < line.length;) {
      let j = i, cf = at(cfs, pos + i), left = Infinity, acc = 0;
      for (const x of cfs) { acc += x.n; if (acc > pos + i) { left = acc - pos - i; break; } }
      j = Math.min(line.length, i + left);
      const c = {...m.c, ...cf?.c};
      line.slice(i, j).split('\v').forEach((s, k) => {
        if (k) r.push({br: 1});
        if (!s) return;
        const run = {t: s, sz: c.sz ?? 18};
        if (c.b) run.b = 1;
        if (c.i) run.i = 1;
        if (c.u) run.u = 1;
        if (c.va) run.va = c.va;
        const col = color(c.color, ctx.scheme) ?? ctx.scheme[1]; if (col) run.c = col;
        if (ctx.fonts[c.f]) run.f = ctx.fonts[c.f];
        r.push(run);
      });
      i = j;
    }
    const style = {};
    if (p.align) style.align = p.align;
    if (p.lh) style.lh = p.lh;
    // PowerPoint ignores the space before the first paragraph of a box.
    if (out.length) style.mt = p.mt ?? (p.mtp ? p.mtp * (r[0]?.sz ?? 18) : 0);
    if (p.ml) { style.ml = p.ml; style.ti = (p.first ?? p.ml) - p.ml; }
    const para = {r: r.length ? r : [{t: '\u200b', sz: m.c.sz ?? 18}], style};
    if (p.bullet && line) para.label = /[\uf000-\uf0ff]/.test(p.char) ? '•' : p.char ?? '•';
    out.push(para);
    pos += line.length + 1;
  }
  return out;
}

function shapesOf(rec, ctx) {
  const dg = child(child(rec, 0x40c), 0xf002), out = {shapes: [], bg: undefined};
  if (!dg) return out;
  const props = sp => {
    const p = {};
    for (const k of sp.kids) if (k.type === 0xf00b) for (let i = 0; i < k.inst && i * 6 + 6 <= k.body.length; i++) p[k.v.getUint16(i * 6, true) & 0x3fff] = k.v.getUint32(i * 6 + 2, true);
    return p;
  };
  const oa = c => { if (c === undefined) return; const f = c >>> 24; return f === 8 ? ctx.scheme[c & 255] : f === 0 || f === 2 ? `rgb(${c & 255},${c >> 8 & 255},${c >> 16 & 255})` : undefined; };
  const fillOf = p => {
    const c = oa(p[0x181]), type = p[0x180] ?? 0;
    if (type >= 4 && type <= 7) return `linear-gradient(${oa(p[0x183]) ?? '#fff'},${c ?? '#fff'})`;
    if (type === 2 || type === 3) return {img: ctx.image((p[0x186] ?? 0))};
    return c;
  };
  const bg = dg.kids.find(k => k.type === 0xf004);
  if (bg) out.bg = fillOf(props(bg));
  const visit = (group, map, depth) => {
    const head = group.kids[0], g = child(head, 0xf009);
    let inner = map;
    if (depth && g) {
      const a = anchor(head);
      if (a) {
        const r = map(a), [x1, y1, x2, y2] = [0, 4, 8, 12].map(i => g.v.getInt32(i, true));
        const kx = r.w / (x2 - x1 || 1), ky = r.h / (y2 - y1 || 1);
        inner = q => ({x: r.x + (q.x - x1) * kx, y: r.y + (q.y - y1) * ky, w: q.w * kx, h: q.h * ky});
      }
    }
    for (const k of group.kids.slice(1)) {
      if (k.type === 0xf003 && depth < 20) visit(k, inner, depth + 1);
      else if (k.type === 0xf004) shape(k, inner);
    }
  };
  const anchor = sp => {
    const c = child(sp, 0xf010), a = child(sp, 0xf00f);
    if (c) {
      const [t, l, r, b] = c.body.length >= 16 ? [0, 4, 8, 12].map(i => c.v.getInt32(i, true)) : [0, 2, 4, 6].map(i => c.v.getInt16(i, true));
      return {x: l, y: t, w: r - l, h: b - t};
    }
    if (a) { const [x, y, r, b] = [0, 4, 8, 12].map(i => a.v.getInt32(i, true)); return {x, y, w: r - x, h: b - y}; }
  };
  const shape = (sp, map) => {
    const fsp = child(sp, 0xf00a), a = anchor(sp);
    if (!fsp || !a || fsp.v.getUint32(4, true) & 8) return;
    const p = props(sp), r = map(a), type = fsp.inst;
    const s = {x: r.x / 8, y: r.y / 8, w: r.w / 8, h: r.h / 8};
    if (p[4]) s.rot = (p[4] | 0) / 65536;
    s.geom = {2: 'round', 3: 'ellipse', 20: 'line', 32: 'line'}[type] ?? 'rect';
    s.ph = Boolean(child(child(sp, 0xf011), 0xbc3));
    const text = type === 202 || s.ph || type === 75;
    const fb = p[0x1bf], lb = p[0x1ff];
    if (fb !== undefined && fb & 0x100000 ? fb & 0x10 : !text) s.fill = fillOf(p) ?? ctx.scheme[4];
    if (typeof s.fill === 'object') s.fill = undefined;
    if (lb !== undefined && lb & 0x80000 ? lb & 8 : !text) { s.stroke = oa(p[0x1c0]) ?? ctx.scheme[1]; s.sw = (p[0x1cb] ?? 9525) / 12700; }
    if (p[0x104]) { s.img = ctx.image(p[0x104]); if (s.img === undefined) s.missing = 1; }
    const box = child(sp, 0xf00d);
    if (box) {
      // Client text boxes hold PPT records even though the parent is OfficeArt.
      let t = {};
      for (const k of records(box.body)) {
        if (k.type === 0xf9f) t.type = k.v.getUint32(0, true);
        else if (k.type === 0xf9e) t = ctx.texts[k.v.getUint32(0, true)] ?? t;
        else textAtom(t, k);
      }
      if (t.text) s.blocks = paragraphs(t, ctx);
      const vert = p[0x87] ?? (t.type === 0 || t.type === 6 || !text ? 1 : 0);
      s.valign = {1: 'middle', 4: 'middle', 2: 'bottom', 5: 'bottom'}[vert] ?? 'top';
      s.pad = [p[0x82] ?? 45720, p[0x83] ?? 91440, p[0x84] ?? 45720, p[0x81] ?? 91440].map(x => x / 12700);
    }
    if (s.ph && !s.blocks && s.img === undefined) return;
    out.shapes.push(s);
  };
  for (const g of dg.kids) if (g.type === 0xf003) visit(g, x => x, 0);
  return out;
}
