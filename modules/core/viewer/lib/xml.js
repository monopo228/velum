// Small XML reader for Workers, where DOMParser does not exist. DTDs are
// skipped and only the five standard entities are decoded, so entity expansion
// attacks have nothing to expand.
import '../../shared/t.js';
const ENT = {lt: '<', gt: '>', amp: '&', quot: '"', apos: "'"};
const decode = s => s.includes('&') ? s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => {
  if (e[0] !== '#') return ENT[e] ?? m;
  const c = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : +e.slice(1);
  return c > 0 && c <= 0x10ffff ? String.fromCodePoint(c) : '';
}) : s;

const MAX_NODES = 5e6, MAX_DEPTH = 200;

export function parseXml(input) {
  const s = typeof input === 'string' ? input : decodeXml(input);
  const root = {n: '#root', a: {}, c: []};
  const stack = [root];
  let top = root, i = 0, nodes = 0;
  const attr = /([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  while (i < s.length) {
    const lt = s.indexOf('<', i);
    if (lt < 0) break;
    if (lt > i) top.c.push(decode(s.slice(i, lt)));
    if (s.startsWith('<!--', lt)) i = end(s, '-->', lt);
    else if (s.startsWith('<![CDATA[', lt)) {
      const e = end(s, ']]>', lt);
      top.c.push(s.slice(lt + 9, e - 3)); i = e;
    } else if (s[lt + 1] === '?') i = end(s, '?>', lt);
    else if (s[lt + 1] === '!') {
      const sub = s.indexOf('[', lt), gt = end(s, '>', lt);
      i = sub > 0 && sub < gt ? end(s, ']>', sub) : gt;
    } else if (s[lt + 1] === '/') {
      if (stack.length > 1) { stack.pop(); top = stack.at(-1); }
      i = end(s, '>', lt);
    } else {
      // '>' may legally occur inside attribute values.
      let e = lt + 1, q = '';
      for (; e < s.length; e++) {
        const ch = s[e];
        if (q) { if (ch === q) q = ''; } else if (ch === '"' || ch === "'") q = ch; else if (ch === '>') break;
      }
      const self = s[e - 1] === '/', tag = s.slice(lt + 1, self ? e - 1 : e);
      const n = /^[^\s/>]+/.exec(tag)?.[0] ?? '';
      const node = {n, a: Object.create(null), c: []};
      if (n.length < tag.length) for (const m of tag.slice(n.length).matchAll(attr)) node.a[m[1]] = decode(m[2] ?? m[3]);
      if (++nodes > MAX_NODES) throw new Error($t('Документ слишком сложный'));
      top.c.push(node);
      if (!self) {
        if (stack.length >= MAX_DEPTH) throw new Error($t('Слишком большая вложенность документа'));
        stack.push(node); top = node;
      }
      i = e + 1;
    }
  }
  return root;
}

function end(s, mark, from) {
  const e = s.indexOf(mark, from);
  return e < 0 ? s.length : e + mark.length;
}

function decodeXml(b) {
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b);
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b);
  return new TextDecoder().decode(b);
}

export const kids = (n, name) => n ? n.c.filter(c => c.n && (!name || c.n === name)) : [];
export const kid = (n, name) => n?.c.find(c => c.n === name);
export const textOf = n => typeof n === 'string' ? n : n.c.map(textOf).join('');
export function* walk(n, name) {
  for (const c of n.c) if (c.n) { if (c.n === name) yield c; yield* walk(c, name); }
}
