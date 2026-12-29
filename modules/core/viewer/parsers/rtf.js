// RTF -> flow model (see render/flow.js).
import '../../shared/t.js';
const CHARSET = {0: 1252, 77: 10000, 128: 932, 129: 949, 134: 936, 136: 950, 161: 1253, 162: 1254, 163: 1258,
  177: 1255, 178: 1256, 186: 1257, 204: 1251, 222: 874, 238: 1250, 255: 437};
const LABEL = {932: 'shift_jis', 936: 'gbk', 949: 'euc-kr', 950: 'big5', 866: 'ibm866', 874: 'windows-874', 10000: 'macintosh',
  10007: 'x-mac-cyrillic', 65001: 'utf-8', 437: 'windows-1252', 850: 'windows-1252', 852: 'windows-1250'};
const decoders = new Map();
function decoder(cp) {
  if (!decoders.has(cp)) {
    let d;
    try { d = new TextDecoder(LABEL[cp] ?? `windows-${cp}`); } catch { d = new TextDecoder('windows-1252'); }
    decoders.set(cp, d);
  }
  return decoders.get(cp);
}
const SKIP = new Set(['stylesheet', 'info', 'header', 'headerl', 'headerr', 'headerf', 'footer', 'footerl', 'footerr', 'footerf',
  'nonshppict', 'object', 'themedata', 'colorschememapping', 'datastore', 'latentstyles', 'listtable', 'listoverridetable',
  'rsidtbl', 'generator', 'xmlnstbl', 'pntxta', 'pntxtb', 'filetbl', 'revtbl', 'fldtype', 'footnote', 'annotation',
  'atnid', 'atnauthor', 'bkmkstart', 'bkmkend', 'shp', 'do', 'sp', 'picprop', 'private', 'nonesttables']);
const SYMBOL = {lquote: '‘', rquote: '’', ldblquote: '“', rdblquote: '”', bullet: '•', endash: '–', emdash: '—', tab: '\t',
  enspace: ' ', emspace: ' ', qmspace: ' ', nestcell: '\t', nestrow: '\n', zwj: '\u200d', zwnj: '\u200c'};
const ALIGN = {ql: '', qc: 'center', qr: 'right', qj: 'justify'};

export function parseRtf(b) {
  const page = {w: 612, h: 792, mt: 72, mr: 90, mb: 72, ml: 90};
  const doc = {page, blocks: [], images: []};
  const fonts = {}, colors = [];
  let ansi = 1252, color = {}, bytes = [], table = null, row = null;
  let para = {r: []}, cell = [];
  let st = {ch: {}, p: {}, dest: '', uc: 1};
  const stack = [];
  let skipChars = 0;
  const flush = () => {
    if (!bytes.length) return;
    const f = fonts[st.ch.f];
    const s = f?.symbol ? bytes.map(c => c === 0xb7 ? '•' : c === 0xa7 ? '▪' : String.fromCharCode(c)).join('')
      : decoder(f?.cp ?? ansi).decode(Uint8Array.from(bytes));
    bytes = [];
    text(s);
  };
  const text = s => {
    if (st.dest === 'fonttbl') { const f = fonts[st.ch.f]; if (f) f.name = (f.name ?? '') + s; return; }
    if (st.dest === 'colortbl') {
      for (const ch of s) if (ch === ';') { colors.push('r' in color || 'g' in color || 'b' in color
        ? `rgb(${color.r | 0},${color.g | 0},${color.b | 0})` : null); color = {}; }
      return;
    }
    if (st.dest === 'pict') { st.pict.hex.push(s); return; }
    if (st.dest === 'fldinst') { st.field.inst += s; return; }
    if (st.dest === 'listtext') { para.label = ((para.label ?? '') + s).replace(/\t/g, ''); return; }
    if (st.dest === 'skip' || st.ch.hidden) return;
    const c = st.ch, last = para.r.at(-1);
    const run = {t: s};
    if (c.b) run.b = 1;
    if (c.i) run.i = 1;
    if (c.u) run.u = 1;
    if (c.s) run.s = 1;
    if (c.va) run.va = c.va;
    run.sz = (c.fs ?? 24) / 2;
    if (colors[c.cf]) run.c = colors[c.cf];
    const bg = colors[c.hl ?? c.cb]; if (bg) run.bg = bg;
    const name = fonts[c.f]?.name?.replace(/( (CE|Cyr|Greek|Tur|Baltic))?;$/, ''); if (name) run.f = name;
    const href = st.field && /HYPERLINK\s+"([^"]+)"/i.exec(st.field.inst)?.[1]; if (href) run.href = href;
    if (last?.t !== undefined && same(last, run)) last.t += s; else para.r.push(run);
  };
  const endPara = target => { target.push({...para, style: style(st.p)}); para = {r: []}; };
  const par = () => {
    if (st.p.intbl) endPara(cell);
    else { table = null; endPara(doc.blocks); }
  };
  const flag = k => n => { st.ch[k] = n ?? 1; };
  const len = k => n => { st.p[k] = n / 20; };
  const pic = f => n => { if (st.pict) f(st.pict, n); };
  const def = k => n => { if (row) row.cur[k] = n ?? 1; };
  const words = {
    par, sect: par,
    line: () => para.r.push({br: 1}),
    page: () => { if (para.r.length) endPara(doc.blocks); table = null; doc.blocks.push({pb: 1}); },
    cell: () => { endPara(cell); (row ??= {defs: [], cells: [], cur: {}}).cells.push(cell); cell = []; },
    trowd: () => { row = {defs: [], cells: row?.cells ?? [], cur: {}}; },
    row: () => {
      if (!row) return;
      if (!table) doc.blocks.push(table = {rows: []});
      table.rows.push(row); row = {defs: row.defs, cells: [], cur: {}};
    },
    cellx: n => { if (row) { row.defs.push({...row.cur, x: n / 20}); row.cur = {}; } },
    clmgf: def('hs'), clmrg: def('hc'), clvmgf: def('vs'), clvmrg: def('vc'), brdrs: def('bd'), brdrdb: def('bd'),
    clcbpat: n => { if (row) row.cur.bg = colors[n]; },
    pard: () => { st.p = {}; }, plain: () => { st.ch = {}; }, intbl: () => { st.p.intbl = 1; },
    li: len('ml'), ri: len('mr'), fi: len('ti'), sb: len('mt'), sa: len('mb'),
    sl: n => { st.p.sl = n; }, slmult: n => { st.p.slm = n; }, outlinelevel: n => { if (n < 6) st.p.h = n + 1; },
    b: flag('b'), i: flag('i'), strike: flag('s'), ul: flag('u'), uld: flag('u'), uldb: flag('u'), v: flag('hidden'),
    ulnone: () => { st.ch.u = 0; }, fs: flag('fs'), cf: flag('cf'), cb: flag('cb'), chcbpat: flag('cb'), highlight: flag('hl'),
    super: () => { st.ch.va = 'super'; }, sub: () => { st.ch.va = 'sub'; }, nosupersub: () => { st.ch.va = ''; },
    f: n => { st.ch.f = n; if (st.dest === 'fonttbl') fonts[n] ??= {}; },
    fcharset: n => { const f = fonts[st.ch.f]; if (f) { if (n === 2) f.symbol = 1; else f.cp = CHARSET[n]; } },
    ansicpg: n => { ansi = n; }, uc: n => { st.uc = n; },
    red: n => { color.r = n; }, green: n => { color.g = n; }, blue: n => { color.b = n; },
    paperw: n => { page.w = n / 20; }, paperh: n => { page.h = n / 20; },
    margl: n => { page.ml = n / 20; }, margr: n => { page.mr = n / 20; },
    margt: n => { page.mt = n / 20; }, margb: n => { page.mb = n / 20; },
    pngblip: pic(p => { p.mime = 'image/png'; }), jpegblip: pic(p => { p.mime = 'image/jpeg'; }),
    picwgoal: pic((p, n) => { p.w = n / 20; }), pichgoal: pic((p, n) => { p.h = n / 20; }),
    picscalex: pic((p, n) => { p.sx = n / 100; }), picscaley: pic((p, n) => { p.sy = n / 100; }),
  };
  const endGroup = () => {
    const done = st;
    st = stack.pop() ?? st;
    if (done.dest === 'pict' && st.dest !== 'pict' && st.dest !== 'skip') {
      const p = done.pict, data = p.bin ?? hex(p.hex.join(''));
      if (p.mime && data.length) {
        para.r.push({img: doc.images.push({mime: p.mime, bytes: data}) - 1, w: p.w * (p.sx ?? 1), h: p.h * (p.sy ?? 1)});
      } else para.r.push({t: $t('[изображение WMF/EMF не поддерживается]'), c: '#888', sz: 9});
    }
  };
  let i = b[0] === 0xef ? 3 : 0, star = false;
  const letter = c => (c >= 97 && c <= 122) || (c >= 65 && c <= 90);
  while (i < b.length) {
    const c = b[i];
    if (c === 0x7b) {
      flush();
      if (stack.length > 1000) throw new Error($t('Слишком большая вложенность документа'));
      stack.push(st); st = {...st, ch: {...st.ch}, p: {...st.p}}; skipChars = 0; i++;
    } else if (c === 0x7d) { flush(); endGroup(); skipChars = 0; star = false; i++; }
    else if (c === 0x5c) {
      const n = b[i + 1];
      if (letter(n)) {
        let j = i + 1;
        while (letter(b[j])) j++;
        const word = String.fromCharCode(...b.subarray(i + 1, Math.min(j, i + 40)));
        let k = j, num;
        if (b[k] === 0x2d) k++;
        while (b[k] >= 48 && b[k] <= 57) k++;
        if (k > j && b[k - 1] !== 0x2d) num = +String.fromCharCode(...b.subarray(j, Math.min(k, j + 12)));
        else k = j;
        i = b[k] === 0x20 ? k + 1 : k;
        flush();
        if (word === 'u') { text(String.fromCharCode(num & 0xffff)); skipChars = st.uc; continue; }
        if (word === 'bin') { num = Math.max(0, num | 0); if (st.pict) st.pict.bin = b.slice(i, i + num); i += num; continue; }
        if (st.dest === 'skip') { star = false; continue; }
        if (word === 'fonttbl' || word === 'colortbl') st.dest = word;
        else if (word === 'listtext' || word === 'pntext') { st.dest = 'listtext'; para.label = ''; }
        else if (word === 'pict') { st.dest = 'pict'; st.pict = {hex: []}; }
        else if (word === 'field') st.field = {inst: ''};
        else if (word === 'fldinst') st.dest = st.field ? 'fldinst' : 'skip';
        else if (word === 'fldrslt' || word === 'shppict') st.dest = '';
        else if (SKIP.has(word) || (star && !Object.hasOwn(words, word))) st.dest = 'skip';
        else if (Object.hasOwn(ALIGN, word)) st.p.align = ALIGN[word];
        else if (Object.hasOwn(SYMBOL, word)) text(SYMBOL[word]);
        else if (Object.hasOwn(words, word)) words[word](num);
        star = false;
      } else if (n === 0x27) {
        const code = parseInt(String.fromCharCode(b[i + 2], b[i + 3]), 16);
        i += 4;
        if (skipChars > 0) skipChars--; else if (!Number.isNaN(code)) bytes.push(code);
      } else {
        flush(); i += 2;
        if (n === 0x2a) star = true;
        else if (n === 0x7e) text('\u00a0');
        else if (n === 0x5f) text('\u2011');
        else if (n === 0x2d) text('\u00ad');
        else if (n === 0x0a || n === 0x0d) par();
        else if (skipChars > 0) skipChars--;
        else bytes.push(n);
      }
    } else {
      i++;
      if (c === 0x0a || c === 0x0d || c === 0) continue;
      if (skipChars > 0) skipChars--; else if (st.dest !== 'skip') bytes.push(c);
    }
  }
  flush();
  if (para.r.length) endPara(doc.blocks);
  for (const t of doc.blocks) if (t.rows) fixTable(t);
  return doc;
}

const KEYS = ['b', 'i', 'u', 's', 'va', 'sz', 'c', 'bg', 'f', 'href'];
export const same = (a, b) => KEYS.every(k => a[k] === b[k]) && a.img === undefined && !a.br;

function style(p) {
  const s = {};
  for (const k of ['align', 'ml', 'mr', 'ti', 'mt', 'mb', 'h']) if (p[k]) s[k] = p[k];
  if (p.sl && p.slm) s.lh = Math.min(5, Math.abs(p.sl) / 240);
  return s;
}

function hex(s) {
  s = s.replace(/[^0-9a-f]/gi, '');
  const out = new Uint8Array(s.length >> 1);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(s.substr(i * 2, 2), 16);
  return out;
}

// Turns per-row right edges (pt) into a grid with colspan/rowspan. Shared with DOC.
export function fixTable(t) {
  const edges = [...new Set(t.rows.flatMap(r => r.defs.map(d => Math.round(d.x))))].sort((a, b) => a - b);
  const left = Math.min(0, ...t.rows.map(r => r.left ?? 0));
  t.cols = edges.map((x, i) => x - (i ? edges[i - 1] : left));
  let above = new Map();
  t.rows = t.rows.map(r => {
    const cells = [], now = new Map();
    let from = 0, prev = null;
    r.cells.forEach((b, i) => {
      const d = r.defs[i] ?? {x: edges.at(-1) ?? 0};
      const to = Math.max(from, edges.indexOf(Math.round(d.x))) + 1;
      if (d.hc && prev) prev.cs += to - from;
      else if (d.vc && above.has(from)) { const up = above.get(from); up.rs++; now.set(from, up); prev = null; }
      else {
        prev = {b, cs: Math.max(1, to - from), rs: 1, bg: d.bg, bd: d.bd};
        cells.push(prev); now.set(from, prev);
      }
      from = to;
    });
    above = now;
    return {cells};
  });
  return t;
}
