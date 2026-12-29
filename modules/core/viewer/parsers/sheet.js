// XLS, XLSX, ODS and CSV -> sheet model. SheetJS reads the cells; it does not
// expose cell styles, so those come from sheet-styles.js.
import '../../shared/t.js';
import * as XLSX from '../vendor/sheetjs/xlsx.mjs';
import {readCfb} from '../lib/cfb.js';
import * as cptable from '../vendor/sheetjs/cpexcel.full.mjs';
import {MAX_ROWS, MAX_COLS, xlsxStyles, xlsStyles, odsStyles} from './sheet-styles.js';

XLSX.set_cptable(cptable);
export const MAX_CELLS = 400000;

// Excel shows separators and the short date in the reader's locale, not the file's.
const lang = globalThis.navigator?.language ?? 'ru';
const parts = new Intl.NumberFormat(lang, {useGrouping: 'always'}).formatToParts(12345.6);
const locale = {
  dec: parts.find(p => p.type === 'decimal').value,
  group: parts.find(p => p.type === 'group')?.value ?? '',
  date: new Intl.DateTimeFormat(lang, {day: '2-digit', month: '2-digit', year: 'numeric'}).formatToParts(0)
      .map(p => ({day: 'dd', month: 'mm', year: 'yyyy'}[p.type] ?? p.value.replace(/[^./ -]/g, ''))).join('').trim().replace(/\.$/, ''),
};
function localise(cell, date1904) {
  // SheetJS rejects an unquoted dot in formats such as dd.mm.yyyy, which are
  // the norm in Russian files, so those cells arrive without a display text.
  if (cell.t === 'n' && cell.z && (cell.w === undefined || cell.z === 'm/d/yy') && XLSX.SSF.is_date(cell.z)) {
    const z = (cell.z === 'm/d/yy' ? locale.date : cell.z).replace(/"[^"]*"|\\.|\.(?!0)/g, x => x === '.' ? '"."' : x);
    try { return XLSX.SSF.format(z, cell.v, {date1904}); } catch {}
  }
  if (cell.w === undefined) return String(cell.v);
  const w = cell.w;
  if (cell.t !== 'n' || (locale.dec === '.' && locale.group === ',') || (cell.z && XLSX.SSF.is_date(cell.z))) return w;
  return /^[^\d.,]*(\d{1,3}(,\d{3})+|\d+)(\.\d+)?(E[+-]\d+)?[^\d.,]*$/.test(w)
    ? w.replace(/[.,]/g, x => x === '.' ? locale.dec : locale.group) : w;
}

export function parseSheet(bytes, files, type) {
  let wb;
  try {
    wb = XLSX.read(bytes, {type: 'array', cellDates: false, cellNF: true, cellStyles: true, cellHTML: false, cellFormula: false,
      bookVBA: false, sheetRows: MAX_ROWS + 1, dense: true});
  } catch (e) {
    if (/password|encrypt/i.test(e.message)) throw new Error($t('Таблица защищена паролем. Просмотр таких файлов не поддерживается'));
    throw new Error($t('Не удалось прочитать таблицу: файл повреждён или имеет неизвестный формат'));
  }
  let styles = null;
  try { styles = type === 'xlsx' ? xlsxStyles(files) : type === 'ods' ? odsStyles(files) : xlsStyles(readCfb(bytes)); } catch {}  // Plain cells are still useful.
  const hidden = i => wb.Workbook?.Sheets?.[i]?.Hidden;
  const show = type === 'ods' ? c => c.w : c => localise(c, wb.Workbook?.WBProps?.date1904);
  return {sheets: wb.SheetNames.flatMap((name, i) => hidden(i) ? [] : [toModel(name, wb.Sheets[name], styles?.sheets.get(name.replace(/ /g, '_')), styles, show)])};
}

function toModel(name, ws, map, styles, show) {
  if (!ws?.['!ref']) return {name, rows: [], cols: [], merges: []};
  const range = XLSX.utils.decode_range(ws['!ref']), full = XLSX.utils.decode_range(ws['!fullref'] ?? ws['!ref']);
  const data = ws['!data'] ?? [];
  // Files often declare huge ranges; keep only what has content.
  let nr = 0, nc = 0, count = 0;
  for (let r = 0; r <= Math.min(range.e.r, MAX_ROWS - 1) && count < MAX_CELLS; r++) {
    for (let c = 0; c < Math.min(data[r]?.length ?? 0, MAX_COLS); c++) {
      if (data[r][c] && (data[r][c].v !== undefined && data[r][c].v !== '' || map?.get(r * 16384 + c))) { nr = r + 1; nc = Math.max(nc, c + 1); count++; }
    }
  }
  const merges = (ws['!merges'] ?? []).filter(m => m.s.r < nr && m.s.c < nc).map(m => [m.s.r, m.s.c, Math.min(m.e.r, nr - 1), Math.min(m.e.c, MAX_COLS - 1)]);
  for (const m of merges) nc = Math.max(nc, m[3] + 1);
  const rows = [];
  for (let r = 0; r < nr; r++) {
    const row = [];
    for (let c = 0; c < nc; c++) {
      const cell = data[r]?.[c], s = map?.get(r * 16384 + c);
      if (!cell && !s) continue;
      const out = {c, t: cell?.t === 'e' ? cell.w ?? $t('#ОШИБКА') : cell?.v === undefined ? cell?.w ?? '' : show(cell) ?? String(cell.v)};
      if (cell?.t === 'n') out.n = 1;
      const href = cell?.l?.Target; if (href) out.href = href;
      if (s) out.s = s;
      row.push(out);
    }
    rows.push(row);
  }
  const cols = Array.from({length: nc}, (_, c) => { const x = ws['!cols']?.[c]; return x?.hidden ? 0 : Math.min(600, map?.widths?.[c] ?? x?.wpx ?? autoWidth(rows, c, ws['!cols'])); });
  return {name, rows, cols, merges, styles: styles?.css, hiddenRows: (ws['!rows'] ?? []).flatMap((x, i) => x?.hidden ? [i] : []),
    truncated: full.e.r + 1 > nr && (full.e.r >= MAX_ROWS || count >= MAX_CELLS)};
}

function autoWidth(rows, c, declared) {
  if (declared) return 64;
  let n = 0;
  for (const row of rows.slice(0, 500)) for (const x of row) if (x.c === c) n = Math.max(n, x.t.length);
  return Math.max(48, Math.min(360, n * 7.2 + 14));
}

// RFC 4180 with delimiter detection. Values stay exactly as written.
export function parseCsv(text) {
  text = text.replace(/^\ufeff/, '');
  let sep = /^sep=(.)\r?\n/i.exec(text)?.[1];
  if (sep) text = text.slice(text.indexOf('\n') + 1);
  else {
    const lines = text.slice(0, 20000).replace(/"[^"]*"/g, '').split(/\r?\n/).slice(0, 20).filter(Boolean);
    let best = 0; sep = ',';
    for (const d of [';', '\t', ',', '|']) {
      const n = lines.map(l => l.split(d).length - 1), min = Math.min(...n), score = min * 100 + (n[0] ?? 0);
      if (score > best) { best = score; sep = d; }
    }
  }
  const rows = [];
  let row = [], cell = '', q = false, truncated = false;
  const endCell = () => { if (row.length < MAX_COLS) row.push(cell); cell = ''; };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"' && cell === '') q = true;
    else if (c === sep) endCell();
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      endCell(); rows.push(row); row = [];
      if (rows.length >= MAX_ROWS) { truncated = i + 1 < text.length; break; }
    } else cell += c;
  }
  if (cell || row.length) { endCell(); rows.push(row); }
  const num = /^\s*[-+]?[\d\s\u00a0]*\d([.,]\d+)?\s*%?\s*$/;
  const model = rows.map(r => r.flatMap((t, c) => t === '' ? [] : [{c, t, ...(num.test(t) ? {n: 1} : {})}]));
  const nc = rows.reduce((m, r) => Math.max(m, r.length), 0);
  return {sheets: [{name: 'CSV', rows: model, merges: [], cols: Array.from({length: nc}, (_, c) => autoWidth(model, c)), truncated}]};
}
