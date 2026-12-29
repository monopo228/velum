// Draws spreadsheets as real tables. Long sheets are cut into chunks with
// content-visibility, which skips layout yet stays searchable with Ctrl+F.
import '../../shared/t.js';
import {el, linkTo, cssZoom, breathe} from './common.js';

const CHUNK = 100, ROW = 22, HEAD = 52;
const letter = n => { let s = ''; for (n++; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + (n - 1) % 26) + s; return s; };

export function render(model, host, {onTab}) {
  const panels = model.sheets.map(s => el('section', {class: 'grid', role: 'tabpanel', 'aria-label': s.name}));
  const drawn = new Set();
  const draw = i => { if (!drawn.has(i)) { drawn.add(i); return drawSheet(model.sheets[i], panels[i]); } };
  let current = -1;
  const show = i => {
    if (i === current) return;
    current = i; draw(i);
    // "until-found" keeps other sheets reachable for the browser's search.
    panels.forEach((p, k) => { if (k === i) p.removeAttribute('hidden'); else p.setAttribute('hidden', 'until-found'); });
    onTab(i);
  };
  panels.forEach((p, i) => p.addEventListener('beforematch', () => show(i)));
  host.append(...panels);
  show(0);
  (async () => { for (let i = 1; i < panels.length; i++) { await breathe(); await draw(i); } })();
  const cut = model.sheets.filter(s => s.truncated).map(s => s.name);
  return {pages: [], tabs: model.sheets.map(s => s.name), show, setZoom: z => panels.forEach(p => cssZoom(p)(z)), print: true,
    notice: cut.length ? $t`Показана только начальная часть больших листов: ${cut.join(', ')}` : ''};
}

async function drawSheet(s, panel) {
  if (!s.rows.length) { panel.append(el('p', {class: 'busy'}, $t('Лист пуст'))); return; }
  const cols = el('div', {class: 'cols', 'aria-hidden': 'true'}), corner = el('span');
  corner.style.width = `${HEAD}px`; cols.append(corner);
  s.cols.forEach((w, c) => { if (w) { const x = el('span', {'data-n': letter(c)}); x.style.width = `${w}px`; cols.append(x); } });
  panel.append(cols);
  const width = HEAD + s.cols.reduce((a, b) => a + b, 0), hidden = new Set(s.hiddenRows);
  const start = new Map(), covered = new Set();
  for (const [r1, c1, r2, c2] of s.merges) {
    start.set(`${r1},${c1}`, [r2 - r1 + 1, c2 - c1 + 1]);
    if ((r2 - r1 + 1) * (c2 - c1 + 1) < 100000) for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) if (r !== r1 || c !== c1) covered.add(`${r},${c}`);
  }
  for (let from = 0; from < s.rows.length; from += CHUNK) {
    const to = Math.min(s.rows.length, from + CHUNK), t = el('table'), g = el('colgroup'), body = el('tbody');
    t.style.width = `${width}px`;
    if (s.styles) t.className = 'styled';
    const h = el('col'); h.style.width = `${HEAD}px`; g.append(h);
    for (const w of s.cols) if (w) { const c = el('col'); c.style.width = `${w}px`; g.append(c); }
    for (let r = from; r < to; r++) {
      if (hidden.has(r)) continue;
      const tr = el('tr'), cells = new Map(s.rows[r].map(c => [c.c, c]));
      tr.append(el('td', {class: 'num', 'data-n': r + 1, 'aria-hidden': 'true'}));
      for (let c = 0; c < s.cols.length; c++) {
        if (!s.cols[c] || covered.has(`${r},${c}`)) continue;
        tr.append(cell(cells.get(c), start.get(`${r},${c}`), !cells.get(c + 1)?.t, to - r, s.styles));
      }
      body.append(tr);
    }
    t.append(g, body);
    const chunk = el('div', {class: 'chunk'}, t);
    chunk.style.containIntrinsicSize = `${width}px auto ${(to - from) * ROW}px`;
    panel.append(chunk);
    if (from % 1000 === 900) await breathe();
  }
}

function cell(x, span, free, rowsLeft, styles) {
  const td = el('td');
  if (span) { td.rowSpan = Math.min(span[0], rowsLeft); td.colSpan = span[1]; }
  if (!x) return td;
  if (x.t) { if (x.href) td.append(linkTo(el('a', {textContent: x.t}), x.href)); else td.textContent = x.t; }
  const s = x.s && styles?.[x.s];
  if (x.n) td.classList.add('n');
  if (x.t.includes('\n') || s?.wrap) td.classList.add('wrap');
  else if (free && !x.n && !span) td.classList.add('spill');
  if (s) {
    const d = td.style;
    if (s.b) d.fontWeight = 'bold';
    if (s.i) d.fontStyle = 'italic';
    if (s.u || s.st) d.textDecoration = `${s.u ? 'underline ' : ''}${s.st ? 'line-through' : ''}`;
    if (s.sz) d.fontSize = `${s.sz}pt`;
    if (s.c) d.color = s.c;
    if (s.bg) d.backgroundColor = s.bg;
    if (s.al) d.textAlign = s.al;
    if (s.va) d.verticalAlign = s.va;
    s.bd?.forEach((b, i) => { if (b) d.setProperty(`border-${['top', 'right', 'bottom', 'left'][i]}`, `${b.w}px solid ${b.c}`); });
  }
  return td;
}
