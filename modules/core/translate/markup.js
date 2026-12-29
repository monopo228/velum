// A paragraph with links and bold text is sent as one sentence with numbered
// tags, and the answer is put back into the same text nodes.
const ENTITIES = {amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0'};

export const escape = text => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export const unescape = text => text.replace(/&(?:#x([\da-f]{1,6})|#(\d{1,7})|(\w+));/gi, (all, hex, dec, name) => {
  if (name) return ENTITIES[name.toLowerCase()] ?? all;
  const code = parseInt(hex ?? dec, hex ? 16 : 10);
  return code <= 0x10ffff ? String.fromCodePoint(code) : all;
});

export function pack(parts) {
  if (parts.length === 1) return escape(parts[0].trim());
  return parts.map((part, i) => {
    const [, before, body, after] = part.match(/^(\s*)([\s\S]*?)(\s*)$/);
    return body ? `${before && ' '}<a i=${i}>${escape(body)}</a>${after && ' '}` : before && ' ';
  }).join('').trim();
}

// -> as many strings as there were parts. Outer white space is the original's.
export function unpack(html, parts) {
  const out = parts.map(() => '');
  if (parts.length === 1) {
    out[0] = unescape(html.replace(/<[^>]*>/g, '')).trim();
  } else {
    let last = -1, lead = '', position = 0;
    const loose = text => {
      const clean = unescape(text.replace(/<[^>]*>/g, ''));
      // The space goes to the side of the border where the original had it, so
      // that links are not underlined past their last word.
      if (last < 0 || (!clean.trim() && !/\s$/.test(parts[last]))) lead += clean;
      else out[last] += clean;
    };
    for (const match of html.matchAll(/<a i\s*=\s*["']?(\d+)["']?\s*>([\s\S]*?)<\/a>/gi)) {
      loose(html.slice(position, match.index));
      position = match.index + match[0].length;
      const index = Number(match[1]);
      if (index >= parts.length) {
        loose(match[2]);
        continue;
      }
      let body = unescape(match[2].replace(/<[^>]*>/g, ''));
      if (last >= 0 && /^[,.;:!?…)]/.test(body)) {
        out[last] = out[last].trimEnd();
        lead = '';
      }
      if (lead) {
        body = lead + body;
        lead = '';
      }
      out[index] += body;
      last = index;
    }
    loose(html.slice(position));
    if (last < 0) out[0] = lead;
  }
  const first = out.findIndex(text => text.trim());
  if (first < 0) return null;  // Nothing usable came back: keep the original.
  const final = out.findLastIndex(text => text.trim());
  out[first] = parts[0].match(/^\s*/)[0] + out[first].trimStart();
  out[final] = out[final].trimEnd() + parts.at(-1).match(/\s*$/)[0];
  return out;
}
