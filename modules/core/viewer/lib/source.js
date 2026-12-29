// Address and file name handling for viewer/index.html?src=<address>.

// "src" is the last parameter. The network rule substitutes the address as is,
// other callers encode it; a scheme followed by "://" tells the two apart.
export function sourceOf(href) {
  const m = /[?&]src=(.*)$/s.exec(href);
  if (!m) return null;
  let s = m[1];
  if (!/^(https?|file):\/\//i.test(s)) { try { s = decodeURIComponent(s.replace(/[&#].*$/s, '')); } catch { return null; } }
  try { const u = new URL(s); return ['http:', 'https:', 'file:'].includes(u.protocol) ? u : null; } catch { return null; }
}

export const fromDisposition = h => {
  const star = /filename\*\s*=\s*([\w-]+)'[^']*'([^;]+)/i.exec(h ?? '');
  if (star) { try { return decodeURIComponent(star[2]); } catch {} }
  const raw = /filename\s*=\s*(?:"([^"]*)"|([^;]+))/i.exec(h ?? ''), s = raw?.[1] ?? raw?.[2];
  if (!s) return;
  // Header bytes arrive as Latin-1; servers usually mean UTF-8.
  try { return new TextDecoder('utf-8', {fatal: true}).decode(Uint8Array.from(s, c => c.charCodeAt(0))); } catch { return s; }
};
export const baseName = s => s?.split(/[\\/]/).pop().replace(/[\0-\x1f<>:"|?*]/g, '_').slice(0, 200);
