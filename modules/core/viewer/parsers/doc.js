// Word 97-2003 binary (MS-DOC) -> flow model (see render/flow.js).
import '../../shared/t.js';
import {blipImage} from '../lib/cfb.js';
import {fixTable, same} from './rtf.js';

const ICO = [null, '#000000', '#0000ff', '#00ffff', '#00ff00', '#ff00ff', '#ff0000', '#ffff00', '#ffffff', '#000080',
  '#008080', '#008000', '#800080', '#800000', '#808000', '#808080', '#c0c0c0'];
const SIZE = [1, 1, 2, 4, 2, 2, 0, 3];
const utf16 = new TextDecoder('utf-16le'), cp1252 = new TextDecoder('windows-1252');
const view = b => new DataView(b.buffer, b.byteOffset, b.byteLength);

function* sprms(b) {
  const v = view(b);
  for (let i = 0; i + 2 <= b.length;) {
    const op = v.getUint16(i, true); i += 2;
    let n = SIZE[op >> 13];
    if (op >> 13 === 6) {
      if (op === 0xd608) { n = v.getUint16(i, true) - 1; i += 2; }
      else if (op === 0xc615 && b[i] === 255) return;
      else n = b[i++];
    }
    if (i + n > b.length) return;
    yield [op, b.subarray(i, i + n)];
    i += n;
  }
}

const colorref = b => b[3] ? null : `rgb(${b[0]},${b[1]},${b[2]})`;

function chp(base, grpprl) {
  const c = {...base};
  if (!grpprl) return c;
  const toggle = (k, b) => { c[k] = b[0] === 0x81 ? !base[k] : b[0] === 0x80 ? base[k] : b[0]; };
  for (const [op, b] of sprms(grpprl)) {
    switch (op) {
      case 0x0835: toggle('b', b); break;
      case 0x0836: toggle('i', b); break;
      case 0x0837: toggle('s', b); break;
      case 0x083c: toggle('hidden', b); break;
      case 0x0800: c.deleted = b[0]; break;
      case 0x2a3e: c.u = b[0] && b[0] !== 0; break;
      case 0x4a43: c.sz = (b[0] | b[1] << 8) / 2; break;
      case 0x2a42: c.c = ICO[b[0]]; break;
      case 0x6870: c.c = colorref(b); break;
      case 0x4a4f: c.f = b[0] | b[1] << 8; break;
      case 0x2a48: c.va = [undefined, 'super', 'sub'][b[0]]; break;
      case 0x2a0c: c.bg = ICO[b[0]]; break;
      case 0x0855: c.spec = b[0]; break;
      case 0x6a03: c.pic = view(b).getUint32(0, true); break;
      case 0x4a30: c.cs = b[0] | b[1] << 8; break;
      case 0x6a09: c.sym = b[2] | b[3] << 8; break;
    }
  }
  return c;
}

function pap(base, grpprl) {
  const p = {...base};
  if (!grpprl) return p;
  for (const [op, b] of sprms(grpprl)) {
    const s16 = () => view(b).getInt16(0, true) / 20;
    switch (op) {
      case 0x2403: case 0x2461: p.align = ['', 'center', 'right', 'justify'][b[0]] ?? ''; break;
      case 0x2416: p.table = b[0]; break;
      case 0x2417: p.ttp = b[0]; break;
      case 0x6649: p.itap = b[0]; break;
      case 0x840f: case 0x845e: p.ml = s16(); break;
      case 0x8411: case 0x8460: p.ti = s16(); break;
      case 0x840e: case 0x845d: p.mr = s16(); break;
      case 0xa413: p.mt = s16(); break;
      case 0xa414: p.mb = s16(); break;
      case 0x6412: { const v = view(b), d = v.getInt16(0, true); p.lh = v.getInt16(2, true) ? Math.min(5, Math.abs(d) / 240) : undefined; break; }
      case 0x2407: p.pb = b[0]; break;
      case 0x260a: p.ilvl = b[0]; break;
      case 0x460b: p.ilfo = b[0] | b[1] << 8; break;
      case 0x2640: p.h = b[0] < 6 ? b[0] + 1 : undefined; break;
      case 0xd608: p.tdef = b; break;
      case 0xd612: p.shd = b; break;
    }
  }
  return p;
}

const roman = n => [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'],
  [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']].reduce((s, [v, r]) => { while (n >= v) { s += r; n -= v; } return s; }, '');
export function number(n, fmt) {
  const letter = a => n > 0 ? String.fromCharCode(a + (n - 1) % 26).repeat(Math.ceil(n / 26)) : '';
  return {1: roman(Math.min(n, 5000)), 2: roman(Math.min(n, 5000)).toLowerCase(), 3: letter(65), 4: letter(97)}[fmt] ?? String(n);
}

export function parseDoc(cfb) {
  const w = cfb.get('WordDocument'), v = view(w);
  const nFib = v.getUint16(2, true), flags = v.getUint16(10, true);
  if (v.getUint16(0, true) !== 0xa5ec || nFib < 0xc1) throw new Error($t('Формат Word 6/95 и старше не поддерживается'));
  if (flags & 0x100) throw new Error($t('Документ защищён паролем. Просмотр зашифрованных файлов Word не поддерживается'));
  const t = cfb.get(flags & 0x200 ? '1Table' : '0Table');
  if (!t) throw new Error($t('Документ повреждён: нет таблицы свойств'));
  const tv = view(t), data = cfb.get('Data');
  const part = i => {
    const o = 0x9a + i * 8, fc = v.getUint32(o, true), lcb = v.getUint32(o + 4, true);
    return lcb && fc + lcb <= t.length ? {fc, lcb, b: t.subarray(fc, fc + lcb)} : null;
  };

  // Piece table: character position -> file offset.
  const clx = part(33)?.b;
  if (!clx) throw new Error($t('Документ повреждён: нет таблицы фрагментов'));
  const cv = view(clx);
  let o = 0;
  while (clx[o] === 1) o += 3 + cv.getUint16(o + 1, true);
  const lcb = cv.getUint32(o + 1, true), n = (lcb - 4) / 12;
  o += 5;
  const pieces = [];
  for (let i = 0; i < n; i++) {
    const from = cv.getUint32(o + i * 4, true), to = cv.getUint32(o + i * 4 + 4, true);
    const fc = cv.getUint32(o + (n + 1) * 4 + i * 8 + 2, true), ansi = fc >>> 30 & 1;
    pieces.push({from, to, ansi, fc: ansi ? (fc & 0x3fffffff) >>> 1 : fc});
  }

  // Formatting runs: sorted [fcStart, fcEnd, properties].
  const runs = (index, paragraph) => {
    const p = part(index), out = [];
    if (!p) return out;
    const pv = view(p.b), count = (p.lcb - 4) / 8;
    for (let i = 0; i < count; i++) {
      const base = (pv.getUint32((count + 1) * 4 + i * 4, true) & 0x3fffff) * 512;
      if (base + 512 > w.length) continue;
      const crun = w[base + 511];
      for (let r = 0; r < crun; r++) {
        const from = v.getUint32(base + r * 4, true), to = v.getUint32(base + r * 4 + 4, true);
        let q = w[base + (crun + 1) * 4 + r * (paragraph ? 13 : 1)] * 2, g = null, istd = 0;
        if (q) {
          q += base;
          let size = w[q++];
          if (paragraph) size = size ? size * 2 - 1 : w[q++] * 2;
          g = w.subarray(q, Math.min(q + size, base + 512));
          if (paragraph && g.length >= 2) { istd = g[0] | g[1] << 8; g = g.subarray(2); }
        }
        out.push({from, to, g, istd});
      }
    }
    return out.sort((a, b) => a.from - b.from);
  };
  const chpx = runs(12, false), papx = runs(13, true);
  const finder = list => {
    let i = 0;
    return fc => {
      if (!list[i] || fc < list[i].from || fc >= list[i].to) {
        let lo = 0, hi = list.length - 1;
        while (lo < hi) { const m = lo + hi + 1 >> 1; if (list[m].from <= fc) lo = m; else hi = m - 1; }
        i = lo;
      }
      return list[i] && fc >= list[i].from && fc < list[i].to ? list[i] : null;
    };
  };
  const chAt = finder(chpx), paAt = finder(papx);

  // Style sheet.
  const styles = [];
  const stsh = part(1);
  let defaultFont = 0;
  if (stsh) {
    const sv = view(stsh.b), cb = sv.getUint16(0, true), count = sv.getUint16(2, true), fixed = sv.getUint16(4, true);
    defaultFont = cb >= 14 ? sv.getUint16(14, true) : 0;
    let q = 2 + cb;
    for (let i = 0; i < count && q + 2 <= stsh.lcb; i++) {
      const size = sv.getUint16(q, true), at = q + 2;
      q = at + size;
      if (!size || q > stsh.lcb) { styles.push(null); continue; }
      const sti = sv.getUint16(at, true) & 0xfff, kind = sv.getUint16(at + 2, true), upx = sv.getUint16(at + 4, true) & 15;
      let u = at + fixed;
      u += 2 + sv.getUint16(u, true) * 2 + 2;
      const parts = [];
      for (let k = 0; k < upx && u + 2 <= q; k++) {
        const len = sv.getUint16(u, true);
        parts.push(stsh.b.subarray(u + 2, Math.min(u + 2 + len, q)));
        u += 2 + len + (len & 1);
      }
      styles.push({sti, stk: kind & 15, base: kind >> 4, parts});
    }
  }
  const resolved = new Map();
  const styleOf = (istd, depth = 0) => {
    if (resolved.has(istd)) return resolved.get(istd);
    const s = styles[istd];
    if (!s || depth > 12) return {p: {}, c: {sz: 10, f: defaultFont}};
    const base = s.base === 0xfff ? {p: {}, c: s.stk === 1 ? {sz: 10, f: defaultFont} : {}} : styleOf(s.base, depth + 1);
    const out = s.stk === 1 ? {p: pap(base.p, s.parts[0]?.subarray(2)), c: chp(base.c, s.parts[1])} : {p: base.p, c: chp(base.c, s.parts[0])};
    if (s.sti >= 1 && s.sti <= 6) out.p.h = s.sti;
    resolved.set(istd, out);
    return out;
  };

  const fonts = [];
  const ffn = part(15);
  if (ffn) {
    const count = ffn.b[0] | ffn.b[1] << 8;
    for (let i = 0, q = 4; i < count && q < ffn.lcb; i++) {
      const len = ffn.b[q] + 1;
      fonts.push(utf16.decode(ffn.b.subarray(q + 40, q + len)).split('\0')[0]);
      q += len;
    }
  }
  const lists = readLists(t, tv, part(73), part(74));
  const counters = new Map();
  const label = p => {
    if (!p.ilfo) return;
    const list = lists.lfo[p.ilfo - 1], levels = list && lists.lst.get(list);
    const lvl = levels?.[Math.min(p.ilvl ?? 0, levels.length - 1)];
    if (!lvl) return;
    if (!counters.has(list)) counters.set(list, []);
    const c = counters.get(list), k = p.ilvl ?? 0;
    c[k] = (c[k] ?? lvl.start - 1) + 1; c.length = k + 1;
    if (lvl.nfc === 23) return {label: /[\uf000-\uf0ff]/.test(lvl.text) ? '•' : lvl.text || '•', lvl};
    return {label: lvl.text.replace(/[\0-\x08]/g, d => { const j = d.charCodeAt(0); return number(c[j] ?? levels[j]?.start ?? 1, levels[j]?.nfc); }), lvl};
  };

  const page = {w: 612, h: 792, mt: 72, mr: 90, mb: 72, ml: 90};
  const sed = part(6);
  if (sed) {
    const sv = view(sed.b), count = (sed.lcb - 4) / 16, sepx = sv.getUint32((count + 1) * 4 + 2, true);
    if (sepx + 2 < w.length) {
      const names = {0xb01f: 'w', 0xb020: 'h', 0xb021: 'ml', 0xb022: 'mr', 0x9023: 'mt', 0x9024: 'mb'};
      for (const [op, b] of sprms(w.subarray(sepx + 2, sepx + 2 + v.getUint16(sepx, true)))) {
        if (names[op]) page[names[op]] = Math.abs(view(b).getInt16(0, true)) / 20;
      }
    }
  }

  const images = [];
  const picture = at => {
    if (!data || at + 68 > data.length) return;
    const pv = view(data), size = pv.getUint32(at, true), head = pv.getUint16(at + 4, true);
    const body = data.subarray(at + head, Math.min(at + size, data.length)), img = findBlip(body);
    if (!img) return;
    return {img: images.push(img) - 1, w: pv.getInt16(at + 28, true) / 20 * pv.getUint16(at + 32, true) / 1000,
      h: pv.getInt16(at + 30, true) / 20 * pv.getUint16(at + 34, true) / 1000};
  };

  // Walks characters [start, end) and builds blocks.
  const build = (start, end) => {
    const blocks = [];
    let para = {r: []}, cell = [], row = [], table = null, breakAfter = false;
    const fields = [];
    const put = (text, c) => {
      if (!text || c.hidden || c.deleted) return;
      const f = fields.at(-1);
      if (f && !f.result) { f.inst += text; return; }
      const run = {t: text, sz: c.sz};
      if (c.b) run.b = 1;
      if (c.i) run.i = 1;
      if (c.u) run.u = 1;
      if (c.s) run.s = 1;
      if (c.va) run.va = c.va;
      if (c.c) run.c = c.c;
      if (c.bg) run.bg = c.bg;
      if (fonts[c.f]) run.f = fonts[c.f];
      const href = fields.map(x => /HYPERLINK\s+(?:\\l\s+)?"([^"]+)"/i.exec(x.inst)?.[1]).find(Boolean);
      if (href) run.href = href;
      const last = para.r.at(-1);
      if (last?.t !== undefined && same(last, run)) last.t += text; else para.r.push(run);
    };
    const finish = (fc, mark) => {
      const px = paAt(fc), base = styleOf(px?.istd ?? 0), p = pap(base.p, px?.g);
      if (p.ttp && mark === '\x07') {
        if (!table) blocks.push(table = {rows: []});
        table.rows.push({cells: row, ...rowDef(p)});
        row = []; cell = []; para = {r: []};
        return;
      }
      const lab = label(p);
      if (lab) {
        para.label = lab.label;
        for (const k of ['ml', 'ti']) if (p[k] === undefined && lab.lvl.p[k] !== undefined) p[k] = lab.lvl.p[k];
      }
      para.style = {};
      for (const k of ['align', 'ml', 'mr', 'ti', 'mt', 'mb', 'lh', 'h']) if (p[k]) para.style[k] = p[k];
      if (p.table) {
        cell.push(para);
        if (mark === '\x07') { row.push(cell); cell = []; }
      } else {
        table = null;
        if (p.pb && blocks.length && !blocks.at(-1).pb) blocks.push({pb: 1});
        blocks.push(para);
        if (breakAfter) blocks.push({pb: 1});
      }
      breakAfter = false; para = {r: []};
    };
    for (const pc of pieces) {
      const a = Math.max(pc.from, start), z = Math.min(pc.to, end), unit = pc.ansi ? 1 : 2;
      for (let cp = a; cp < z;) {
        const fc = pc.fc + (cp - pc.from) * unit, cx = chAt(fc), px = paAt(fc);
        let stop = z;
        if (cx) stop = Math.min(stop, cp + Math.ceil((cx.to - fc) / unit));
        if (px) stop = Math.min(stop, cp + Math.ceil((px.to - fc) / unit));
        stop = Math.max(stop, cp + 1);
        const raw = w.subarray(fc, fc + (stop - cp) * unit), s = pc.ansi ? cp1252.decode(raw) : utf16.decode(raw);
        const own = chp({}, cx?.g), base = styleOf(px?.istd ?? 0).c;
        const c = chp(own.cs === undefined ? base : {...base, ...styleOf(own.cs).c}, cx?.g);
        let buf = '';
        for (let k = 0; k < s.length; k++) {
          const ch = s[k], code = s.charCodeAt(k);
          if (code >= 32 || ch === '\t') {
            buf += c.spec && c.sym !== undefined && ch === '(' ? (c.sym >= 0xf000 ? '•' : String.fromCharCode(c.sym)) : ch;
            continue;
          }
          put(buf, c); buf = '';
          if (ch === '\r' || ch === '\x07') finish(fc + k * unit, ch);
          else if (ch === '\x0b') para.r.push({br: 1});
          else if (ch === '\x0c') { if (para.r.length) breakAfter = true; else blocks.push({pb: 1}); if (breakAfter) finish(fc + k * unit, ch); }
          else if (ch === '\x13') fields.push({inst: '', result: false});
          else if (ch === '\x14') { const f = fields.at(-1); if (f) f.result = true; }
          else if (ch === '\x15') fields.pop();
          else if (ch === '\x1e') put('\u2011', c);
          else if (ch === '\x1f') put('\u00ad', c);
          else if (ch === '\x01' && c.spec && c.pic !== undefined && !c.hidden) {
            const f = fields.at(-1);
            if (!f || f.result) para.r.push(picture(c.pic) ?? {t: $t('[изображение не поддерживается]'), c: '#888', sz: 9});
          }
        }
        put(buf, c);
        cp = stop;
      }
    }
    if (para.r.length) { para.style = {}; blocks.push(para); }
    for (const b of blocks) if (b.rows) fixTable(b);
    return blocks;
  };

  const ccp = [0x4c, 0x50, 0x54, 0x58, 0x5c, 0x60, 0x64].map(x => v.getUint32(x, true));
  const from = i => ccp.slice(0, i).reduce((a, b) => a + b, 0);
  const blocks = build(0, ccp[0]);
  const extra = (i, title) => {
    if (ccp[i] < 2) return;
    const more = build(from(i), from(i) + ccp[i]).filter(b => b.rows || b.r?.some(r => r.t?.trim()));
    if (more.length) blocks.push({r: [{t: title, b: 1, sz: 10, c: '#666'}], style: {mt: 18}}, ...more);
  };
  extra(1, $t('Сноски')); extra(5, $t('Концевые сноски')); extra(6, $t('Текст из надписей'));
  return {page, blocks, images};
}

function rowDef(p) {
  const defs = [], b = p.tdef;
  if (!b?.length) return {defs, left: 0};
  const v = view(b), n = b[0], x = i => v.getInt16(1 + i * 2, true) / 20;
  for (let i = 0; i < n && 3 + i * 2 + 2 <= b.length; i++) {
    const tc = 1 + (n + 1) * 2 + i * 20, f = tc + 2 <= b.length ? v.getUint16(tc, true) : 0;
    const d = {x: x(i + 1) - x(0), bd: 1};
    if (f & 1) d.hs = 1;
    if (f & 2) d.hc = 1;
    if (f & 0x20) { if (f & 0x40) d.vs = 1; else d.vc = 1; }
    if (p.shd && i * 10 + 8 <= p.shd.length) { const c = colorref(p.shd.subarray(i * 10 + 4, i * 10 + 8)); if (c) d.bg = c; }
    defs.push(d);
  }
  return {defs, left: 0};
}

function readLists(t, tv, lst, lfo) {
  const out = {lst: new Map(), lfo: []};
  if (!lst || !lfo) return out;
  const count = tv.getUint16(lst.fc, true);
  let q = lst.fc + 2 + count * 28;
  for (let i = 0; i < count; i++) {
    const at = lst.fc + 2 + i * 28, id = tv.getInt32(at, true), levels = [];
    for (let k = 0; k < (t[at + 26] & 1 ? 1 : 9) && q + 28 <= t.length; k++) {
      const start = tv.getInt32(q, true), nfc = t[q + 4], cc = t[q + 24], cp = t[q + 25];
      const p = pap({}, t.subarray(q + 28, q + 28 + cp)), s = q + 28 + cp + cc;
      const len = s + 2 <= t.length ? tv.getUint16(s, true) : 0;
      levels.push({start, nfc, p, text: utf16.decode(t.subarray(s + 2, s + 2 + len * 2))});
      q = s + 2 + len * 2;
    }
    out.lst.set(id, levels);
  }
  const n = Math.min(tv.getUint32(lfo.fc, true), (lfo.lcb - 4) / 16);
  for (let i = 0; i < n; i++) out.lfo.push(tv.getInt32(lfo.fc + 4 + i * 16, true));
  return out;
}

// OfficeArt records nest; look for the first blip with a PNG or JPEG payload.
function findBlip(b, depth = 0) {
  const v = view(b);
  for (let i = 0; i + 8 <= b.length;) {
    const ver = b[i] & 15, type = v.getUint16(i + 2, true), len = v.getUint32(i + 4, true);
    const body = b.subarray(i + 8, i + 8 + len);
    if (type === 0xf007) { const r = findBlip(body.subarray(36 + (body[33] ?? 0)), depth + 1); if (r) return r; }
    else if (type >= 0xf01a && type <= 0xf02a) { const r = blipImage(body); if (r) return r; }
    else if (ver === 15 && depth < 8) { const r = findBlip(body, depth + 1); if (r) return r; }
    i += 8 + len;
  }
}
