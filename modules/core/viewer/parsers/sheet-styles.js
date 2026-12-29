// Cell styles of XLSX, XLS and ODS files, reduced to what the viewer draws.
// Each reader returns {css: [style], sheets: Map(name -> Map(row * 16384 + column -> style index))}.
import {parseXml, kid, kids} from '../lib/xml.js';

export const MAX_ROWS = 20000, MAX_COLS = 256;
const compact = s => {
  for (const k of Object.keys(s)) if (s[k] === undefined || s[k] === null) delete s[k];
  if (/^#0{6}$/.test(s.c)) delete s.c;
  return Object.keys(s).length ? s : null;
};

export function xlsxStyles(files) {
  const xml = n => files.has(n) ? kids(parseXml(files.get(n)))[0] : undefined;
  const local = (n, name) => n?.c.find(c => c.n && c.n.replace(/^.*:/, '') === name);
  const sty = xml('xl/styles.xml');
  if (!sty) return null;
  const theme = [], scheme = xml('xl/theme/theme1.xml');
  const cs = local(local(scheme, 'themeElements'), 'clrScheme');
  for (const k of ['lt1', 'dk1', 'lt2', 'dk2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6', 'hlink', 'folHlink']) {
    const c = local(cs, k)?.c.find(x => x.n); theme.push(c?.a.lastClr ?? c?.a.val);
  }
  const color = c => {
    if (!c) return;
    let h = c.a.rgb?.slice(-6) ?? (c.a.theme !== undefined ? theme[+c.a.theme] : c.a.indexed !== undefined ? INDEXED[+c.a.indexed] : undefined);
    if (!/^[0-9a-f]{6}$/i.test(h ?? '')) return;
    const tint = +(c.a.tint ?? 0);
    if (tint) h = [0, 2, 4].map(i => { const v = parseInt(h.slice(i, i + 2), 16); return Math.round(tint < 0 ? v * (1 + tint) : v + (255 - v) * tint).toString(16).padStart(2, '0'); }).join('');
    return `#${h}`;
  };
  const on = n => n && n.a.val !== '0' && n.a.val !== 'none' ? 1 : undefined;
  const fonts = kids(local(sty, 'fonts')).map(f => ({b: on(local(f, 'b')), i: on(local(f, 'i')), u: on(local(f, 'u')), st: on(local(f, 'strike')), sz: +(local(f, 'sz')?.a.val ?? 11), c: color(local(f, 'color'))}));
  const fills = kids(local(sty, 'fills')).map(f => { const p = local(f, 'patternFill'); return p?.a.patternType === 'solid' ? color(local(p, 'fgColor')) : undefined; });
  const borders = kids(local(sty, 'borders')).map(b => ['top', 'right', 'bottom', 'left'].map(k => { const e = local(b, k); return e?.a.style ? {w: /thick|double/.test(e.a.style) ? 3 : /medium/.test(e.a.style) ? 2 : 1, c: color(local(e, 'color')) ?? '#000'} : null; }));
  const css = kids(local(sty, 'cellXfs')).map(x => {
    const f = fonts[+x.a.fontId], b = borders[+x.a.borderId], al = local(x, 'alignment')?.a ?? {}, s = {};
    if (f) { for (const k of ['b', 'i', 'u', 'st', 'c']) if (f[k]) s[k] = f[k]; if (f.sz !== 11) s.sz = f.sz; }
    if (s.c?.toLowerCase() === '#000000') delete s.c;
    const bg = fills[+x.a.fillId]; if (bg) s.bg = bg;
    if (b?.some(Boolean)) s.bd = b;
    if (['left', 'center', 'right', 'justify'].includes(al.horizontal)) s.al = al.horizontal;
    if (al.vertical) s.va = {center: 'middle', top: 'top'}[al.vertical];
    if (al.wrapText === '1') s.wrap = 1;
    return Object.keys(s).length ? s : null;
  });
  // Style index of every cell, scanned directly: SheetJS drops it.
  const rels = new Map(kids(xml('xl/_rels/workbook.xml.rels')).map(r => [r.a.Id, r.a.Target.replace(/^\//, '').replace(/^(?!xl\/)/, 'xl/')]));
  const sheets = new Map(kids(local(xml('xl/workbook.xml'), 'sheets')).map(sheet => {
    const path = rels.get(sheet.a['r:id']);
    const map = new Map();
    const named = [sheet.a.name.replace(/ /g, '_'), map];
    if (!files.has(path)) return named;
    const text = new TextDecoder().decode(files.get(path));
    for (const m of text.matchAll(/<(?:\w+:)?c\b([^>]*)>/g)) {
      const r = /\br="([A-Z]{1,3})(\d+)"/.exec(m[1]), s = +(/\bs="(\d+)"/.exec(m[1])?.[1] ?? 0);
      if (!r || !css[s]) continue;
      let c = 0; for (const ch of r[1]) c = c * 26 + ch.charCodeAt(0) - 64;
      if (+r[2] <= MAX_ROWS && c <= MAX_COLS) map.set((r[2] - 1) * 16384 + c - 1, s);
    }
    return named;
  }));
  return {css, sheets};
}

const INDEXED = ['000000', 'FFFFFF', 'FF0000', '00FF00', '0000FF', 'FFFF00', 'FF00FF', '00FFFF', '000000', 'FFFFFF', 'FF0000', '00FF00', '0000FF', 'FFFF00', 'FF00FF', '00FFFF',
  '800000', '008000', '000080', '808000', '800080', '008080', 'C0C0C0', '808080', '9999FF', '993366', 'FFFFCC', 'CCFFFF', '660066', 'FF8080', '0066CC', 'CCCCFF',
  '000080', 'FF00FF', 'FFFF00', '00FFFF', '800080', '800000', '008080', '0000FF', '00CCFF', 'CCFFFF', 'CCFFCC', 'FFFF99', '99CCFF', 'FF99CC', 'CC99FF', 'FFCC99',
  '3366FF', '33CCCC', '99CC00', 'FFCC00', 'FF9900', 'FF6600', '666699', '969696', '003366', '339966', '003300', '333300', '993300', '993366', '333399', '333333'];

export function xlsStyles(cfb) {
  const b = cfb.get('Workbook'), css = [], sheets = new Map();
  if (!b) return {css, sheets};
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), u16 = o => v.getUint16(o, true);
  const fonts = [], xfs = [], tabs = [], palette = INDEXED.slice();
  const scan = (from, visit) => {
    for (let o = from; o + 4 <= b.length;) {
      const type = u16(o), len = u16(o + 2);
      if (type === 0x0a || o + 4 + len > b.length || visit(type, o + 4, len) === false) return;
      o += 4 + len;
    }
  };
  scan(0, (type, o) => {
    if (type === 0x31) fonts.push({sz: u16(o) / 20, i: u16(o + 2) & 2 ? 1 : undefined, st: u16(o + 2) & 8 ? 1 : undefined, icv: u16(o + 4), b: u16(o + 6) >= 600 ? 1 : undefined, u: b[o + 10] ? 1 : undefined});
    else if (type === 0xe0) xfs.push(o);
    else if (type === 0x92) for (let i = 0; i < Math.min(56, u16(o)); i++) palette[8 + i] = [0, 1, 2].map(k => b[o + 2 + i * 4 + k].toString(16).padStart(2, '0')).join('');
    else if (type === 0x85) {
      const n = b[o + 6], wide = b[o + 7] & 1;
      tabs.push([new TextDecoder(wide ? 'utf-16le' : 'windows-1252').decode(b.subarray(o + 8, o + 8 + n * (wide ? 2 : 1))), v.getUint32(o, true)]);
    }
  });
  const color = i => i < 64 && palette[i] ? `#${palette[i]}` : undefined;
  for (const o of xfs) {
    const n = u16(o), f = fonts[n > 4 ? n - 1 : n] ?? {}, al = b[o + 6], l1 = v.getUint32(o + 10, true), l2 = v.getUint32(o + 14, true), fill = u16(o + 18);
    const line = (dg, icv) => dg ? {w: dg === 5 || dg === 6 ? 3 : dg === 2 || dg === 8 ? 2 : 1, c: color(icv) ?? '#000'} : null;
    const bd = [line(l1 >> 8 & 15, l2 & 127), line(l1 >> 4 & 15, l1 >> 23 & 127), line(l1 >> 12 & 15, l2 >> 7 & 127), line(l1 & 15, l1 >> 16 & 127)];
    css.push(compact({b: f.b, i: f.i, u: f.u, st: f.st, c: color(f.icv), sz: f.sz && f.sz !== 11 ? f.sz : undefined,
      bg: l2 >>> 26 === 1 ? color(fill & 127) : undefined, bd: bd.some(Boolean) ? bd : undefined,
      al: {1: 'left', 2: 'center', 3: 'right', 5: 'justify'}[al & 7], va: {0: 'top', 1: 'middle'}[al >> 4 & 7], wrap: al & 8 ? 1 : undefined}));
  }
  for (const [name, at] of tabs) {
    const map = new Map();
    const set = (r, c, s) => { if (css[s] && r < MAX_ROWS && c < MAX_COLS) map.set(r * 16384 + c, s); };
    scan(at, (type, o, len) => {
      if ([0x06, 0xfd, 0x203, 0x27e, 0x201, 0x205, 0x204].includes(type)) set(u16(o), u16(o + 2), u16(o + 4));
      else if (type === 0xbd) for (let i = 0; i < (len - 6) / 6; i++) set(u16(o), u16(o + 2) + i, u16(o + 4 + i * 6));
      else if (type === 0xbe) for (let i = 0; i < (len - 6) / 2; i++) set(u16(o), u16(o + 2) + i, u16(o + 4 + i * 2));
    });
    sheets.set(name.replace(/ /g, '_'), map);
  }
  return {css, sheets};
}

const PT = {pt: 1, in: 72, cm: 72 / 2.54, mm: 72 / 25.4, pc: 12, px: 0.75};
const points = s => { const m = /^([\d.]+)(pt|in|cm|mm|pc|px)$/.exec(s ?? ''); return m ? m[1] * PT[m[2]] : undefined; };

export function odsStyles(files) {
  const css = [], ids = new Map(), sheets = new Map(), table = new Map(), widths = new Map();
  const content = kids(parseXml(files.get('content.xml')))[0], common = files.has('styles.xml') ? kids(parseXml(files.get('styles.xml')))[0] : undefined;
  for (const root of [common, content]) for (const box of kids(root)) if (/:(automatic-)?styles$/.test(box.n)) for (const s of kids(box, 'style:style')) {
    if (s.a['style:family'] === 'table-cell') table.set(s.a['style:name'], s);
    if (s.a['style:family'] === 'table-column') widths.set(s.a['style:name'], points(kid(s, 'style:table-column-properties')?.a['style:column-width']) * 96 / 72);
  }
  const props = (name, depth = 0) => {
    const s = table.get(name);
    if (!s) return {};
    const up = s.a['style:parent-style-name'], own = {};
    for (const p of ['text', 'paragraph', 'table-cell']) Object.assign(own, kid(s, `style:${p}-properties`)?.a);
    return {...(up && depth < 10 ? props(up, depth + 1) : {}), ...own};
  };
  const hex = c => /^#[0-9a-f]{6}$/i.test(c ?? '') ? c : undefined;
  const styleId = name => {
    if (!name) return 0;
    if (!ids.has(name)) {
      const p = props(name);
      const line = side => { const m = /^([\d.]+\w+|thin|medium|thick)\s+(\w+)\s+(#[0-9a-f]{6})/i.exec(p[`fo:border-${side}`] ?? p['fo:border'] ?? ''); return m && m[2] !== 'none' ? {w: Math.max(1, Math.min(3, {thin: 1, medium: 2, thick: 3}[m[1]] ?? Math.round(points(m[1]) ?? 1))), c: m[3]} : null; };
      const bd = ['top', 'right', 'bottom', 'left'].map(line), sz = points(p['fo:font-size']);
      ids.set(name, css.push(compact({b: /bold|[6-9]00/.test(p['fo:font-weight']) ? 1 : undefined, i: /italic/.test(p['fo:font-style']) ? 1 : undefined,
        u: (p['style:text-underline-style'] ?? 'none') !== 'none' ? 1 : undefined, st: (p['style:text-line-through-style'] ?? 'none') !== 'none' ? 1 : undefined,
        c: hex(p['fo:color']), sz: sz && Math.round(sz) !== 11 ? sz : undefined, bg: hex(p['fo:background-color']), bd: bd.some(Boolean) ? bd : undefined,
        al: {start: 'left', left: 'left', center: 'center', end: 'right', right: 'right', justify: 'justify'}[p['fo:text-align']],
        va: {top: 'top', middle: 'middle'}[p['style:vertical-align']], wrap: p['fo:wrap-option'] === 'wrap' ? 1 : undefined})) - 1);
    }
    return ids.get(name);
  };
  css.push(null);
  const deep = (n, name, group) => kids(n).flatMap(k => k.n === name ? [k] : group.test(k.n) ? deep(k, name, group) : []);
  for (const t of kids(kid(kid(content, 'office:body'), 'office:spreadsheet'), 'table:table')) {
    const map = new Map(), cols = [];
    map.widths = [];
    for (const c of deep(t, 'table:table-column', /table:table-(header-)?columns|column-group/)) {
      for (let i = Math.min(MAX_COLS, +(c.a['table:number-columns-repeated'] ?? 1)); i > 0 && cols.length < MAX_COLS; i--) {
        cols.push(c.a['table:default-cell-style-name']);
        map.widths.push(c.a['table:visibility'] === 'collapse' ? 0 : widths.get(c.a['table:style-name']) || undefined);
      }
    }
    let r = 0;
    for (const row of deep(t, 'table:table-row', /table:table-(header-)?rows|row-group/)) {
      const repeat = +(row.a['table:number-rows-repeated'] ?? 1);
      let c = 0;
      for (const cell of kids(row)) {
        const n = +(cell.a['table:number-columns-repeated'] ?? 1), own = cell.a['table:style-name'] ?? row.a['table:default-cell-style-name'];
        // Long repeats are padding up to the edge of the sheet, not content.
        for (let i = 0; i < Math.min(n, n > 100 ? 0 : 100) && c + i < MAX_COLS; i++) {
          const s = styleId(own ?? cols[c + i]);
          if (s && css[s] && repeat <= 1000) for (let k = 0; k < repeat && r + k < MAX_ROWS; k++) map.set((r + k) * 16384 + c + i, s);
        }
        c += n;
      }
      r += repeat;
      if (r >= MAX_ROWS) break;
    }
    sheets.set((t.a['table:name'] ?? '').replace(/ /g, '_'), map);
  }
  return {css, sheets};
}
