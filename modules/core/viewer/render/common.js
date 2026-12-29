// Helpers shared by the renderers.
import '../../shared/t.js';
export function el(tag, props = {}, ...children) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') e.className = v; else if (k in e) e[k] = v; else e.setAttribute(k, v);
  }
  e.append(...children);
  return e;
}

export function safeHref(href) {
  try {
    const u = new URL(href);
    return ['http:', 'https:', 'mailto:'].includes(u.protocol) ? u.href : null;
  } catch { return null; }
}

// Applies link policy to an anchor; an unsafe target leaves plain text.
export function linkTo(a, href) {
  const url = safeHref(href);
  for (const n of a.getAttributeNames()) if (/^on|^(ping|download|target)$/.test(n)) a.removeAttribute(n);
  if (!url) { a.removeAttribute('href'); return a; }
  a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.title ||= url;
  return a;
}

export const breathe = () => new Promise(r => {
  const c = new MessageChannel();
  c.port1.onmessage = () => { c.port1.close(); r(); };
  c.port2.postMessage(0);
});

// img.decode() never settles in a background tab, the load event does.
export const loaded = img => img.complete && img.naturalWidth ? Promise.resolve()
  : new Promise((ok, bad) => { img.onload = ok; img.onerror = () => bad(new Error('image')); });

// Object URLs live as long as the opened document.
let urls = [];
export function blobUrl(bytes, mime) {
  const u = URL.createObjectURL(new Blob([bytes], {type: mime}));
  urls.push(u);
  return u;
}
export function releaseUrls() { urls.forEach(u => URL.revokeObjectURL(u)); urls = []; }
export const imageUrls = images => images.map(i => blobUrl(i.bytes, i.mime));

export const scripts = new Map();
export function classicScript(path) {
  if (!scripts.has(path)) {
    scripts.set(path, new Promise((ok, bad) => {
      document.head.append(el('script', {src: new URL(path, import.meta.url).href, onload: ok, onerror: () => bad(new Error($t('Не удалось загрузить компонент просмотра')))}));
    }));
  }
  return scripts.get(path);
}

export const cssZoom = target => z => { target.style.zoom = z; };
