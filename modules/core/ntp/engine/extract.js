// Finds logo candidates and colour hints in a fetched page. The document comes
// from DOMParser: it is inert (no scripts, no loading) and is never attached.
import {parseColor, luminance} from './color.js';

const GOOD = /logo|brand|wordmark|logotip|логотип/i;
const HEADER = /header|masthead|navbar|topbar|top-bar|banner|site-?head|шапка/i;
const BAD = /footer|partner|sponsor|client|payment|visa|mastercard|maestro|app-?store|google-?play|play-?store|huawei|appgallery|rustore|badge|award|social|facebook|instagram|twitter|tiktok|telegram|whatsapp|linkedin|vkontakte|avatar|flag|cookie|consent|onetrust|search|burger|hamburger|chevron|arrow|close|cart|basket|user|login|carousel|testimonial|customer|review|promo|payline|qr/i;
const POPUP = /cookie|consent|onetrust|modal|popup|dialog/i;

const describe = el => [el.getAttribute('class'), el.id, el.getAttribute('alt'), el.getAttribute('aria-label'),
  el.getAttribute('title'), el.getAttribute('data-testid'), el.getAttribute('data-test'), el.getAttribute('itemprop'),
  el.getAttribute('data-qa'), el.getAttribute('data-icon')].filter(Boolean).join(' ');

export function absolute(url, base) {
  try {
    const result = new URL(url, base);
    return /^(https?|data):$/.test(result.protocol) ? result.href : null;
  } catch {
    return null;
  }
}

/** The part of an address that may say "logo". A folder counts only in the
 * singular: /logos/ holds other people's logos. */
function fileName(url) {
  if (!url || /^data:/.test(url)) return '';
  const [folder, name] = url.split(/[?#]/)[0].split('/').slice(-2);
  return /^(logo|brand|branding)$/i.test(folder) ? `${folder}/${name}` : name ?? '';
}

function largestSource(srcset) {
  let best = null;
  for (const part of (srcset ?? '').split(/,\s+/)) {
    const [url, size = '1x'] = part.trim().split(/\s+/);
    if (url && (!best || parseFloat(size) > best.size)) best = {url, size: parseFloat(size) || 1};
  }
  return best?.url;
}

const imageUrl = img => largestSource(img.getAttribute('srcset') || img.getAttribute('data-srcset')) ||
    ['data-src', 'data-lazy-src', 'data-original', 'src'].map(name => img.getAttribute(name))
        .find(value => value && !/^data:image\/gif|^data:image\/svg\+xml[^<]*%3Csvg[^>]*%3E%3C\/svg/i.test(value));

// ---------- a small part of CSS: colours, backgrounds and SVG paint ----------

const PAINT = ['fill', 'stroke', 'color', 'display', 'background-color', 'background-image', 'stop-color'];

/** Parses CSS text without applying or loading anything. */
export function parseCss(texts) {
  const rules = [];
  const vars = new Map();
  const visit = list => {
    for (const rule of list) {
      if (rules.length > 20000) return;
      if (rule.media && /prefers-color-scheme:\s*dark|print/.test(rule.media.mediaText)) continue;
      if (rule.style && rule.selectorText) {
        const selector = rule.selectorText;
        const root = /(^|,)\s*(:root|:host|html|body)\b/.test(selector) && !/dark/i.test(selector);
        const paints = {};
        for (const name of PAINT) {
          const value = rule.style.getPropertyValue(name);
          if (value) paints[name] = value;
        }
        if (root || /light/i.test(selector)) {
          for (const name of rule.style) {
            if (name.startsWith('--') && !vars.has(name)) vars.set(name, rule.style.getPropertyValue(name).trim());
          }
        }
        if (Object.keys(paints).length) rules.push({selector, paints});
      }
      if (rule.cssRules?.length) visit(rule.cssRules);
    }
  };
  for (const text of texts) {
    try {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(text);
      visit(sheet.cssRules);
    } catch { /* a broken stylesheet must not stop detection */ }
  }
  const resolve = (value, depth = 0) => depth > 6 ? '' : String(value ?? '').replace(
      /var\(\s*(--[\w-]+)\s*(?:,((?:[^()]|\([^()]*\))*))?\)/g,
      (_, name, fallback) => resolve(vars.get(name) ?? fallback ?? '', depth + 1)).trim();
  return {rules, vars, resolve};
}

/** Rules that could apply to the element, by a cheap token test first. */
function paintsOf(el, css) {
  const result = {};
  const tokens = [...el.classList].map(name => `.${CSS.escape(name)}`);
  if (el.id) tokens.push(`#${CSS.escape(el.id)}`);
  for (const {selector, paints} of css.rules) {
    if (!tokens.some(token => selector.includes(token)) && !selector.includes(el.localName)) continue;
    if (/dark|:hover|:focus|:active|::/i.test(selector)) continue;
    try {
      if (el.matches(selector)) Object.assign(result, paints);
    } catch { /* selector the parser accepts but matches() does not */ }
  }
  for (const name of PAINT) {
    const own = el.style?.getPropertyValue(name);
    if (own) result[name] = own;
  }
  return result;
}

// ---------- inline SVG ----------

/** Copies an inline SVG into a standalone document source. */
export function standaloneSvg(svg, doc, css) {
  const copy = svg.cloneNode(true);
  const from = [svg, ...svg.querySelectorAll('*')];
  const to = [copy, ...copy.querySelectorAll('*')];
  if (from.length > 600) return null;
  if (css?.rules.length) {
    from.forEach((el, i) => {
      if (i && !el.classList.length && !el.getAttribute('style')?.includes('var(')) return;
      const paints = paintsOf(el, css);
      // currentColor usually comes from the link around the logo.
      for (let up = el.parentElement, n = 0; i === 0 && !paints.color && up && n < 5; up = up.parentElement, n++) {
        paints.color = paintsOf(up, css).color;
      }
      for (const name of ['fill', 'stroke', 'color', 'stop-color', ...(i ? ['display'] : [])]) {
        const value = css.resolve(paints[name]);
        if (!value || /var\(|!/.test(value)) continue;
        // Grey inherited from interface text is not a brand colour.
        const color = i === 0 && parseColor(value);
        const grey = color && Math.max(...color.slice(0, 3)) - Math.min(...color.slice(0, 3)) < 12 && luminance(color) > 0.02 && luminance(color) < 0.4;
        to[i].style.setProperty(name, grey ? '#17181c' : value);
      }
    });
  }
  for (const el of to) {
    for (const name of ['fill', 'stroke', 'stop-color']) {
      const value = el.getAttribute(name);
      if (value?.includes('var(')) el.setAttribute(name, css?.resolve(value) || 'currentColor');
    }
  }
  // <use href="#id"> refers to a sprite elsewhere in the page.
  const defs = [];
  const seen = new Set();
  const follow = root => {
    for (const use of root.querySelectorAll('use')) {
      const ref = use.getAttribute('href') || use.getAttributeNS('http://www.w3.org/1999/xlink', 'href') || use.getAttribute('xlink:href');
      if (!ref?.startsWith('#') || seen.has(ref)) continue;
      seen.add(ref);
      const target = doc.getElementById(ref.slice(1));
      if (!target || copy.querySelector(`[id="${CSS.escape(ref.slice(1))}"]`)) continue;
      const clone = target.cloneNode(true);
      if (!copy.getAttribute('viewBox') && target.getAttribute('viewBox')) copy.setAttribute('viewBox', target.getAttribute('viewBox'));
      defs.push(clone);
      follow(clone);
    }
  };
  follow(copy);
  if (defs.length) {
    const holder = doc.createElementNS('http://www.w3.org/2000/svg', 'defs');
    holder.append(...defs);
    copy.prepend(holder);
  }
  const external = [...copy.querySelectorAll('use')].map(use => use.getAttribute('href') || use.getAttribute('xlink:href'))
      .find(ref => ref && !ref.startsWith('#'));
  copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  return {source: new XMLSerializer().serializeToString(copy), external};
}

// ---------- candidates ----------

function contextOf(el, home, words) {
  let hint = 0;
  let hinted = false;
  let header = false;
  let ownText = describe(el);
  if (el.localName === 'img') ownText += ' ' + fileName(imageUrl(el));
  if (el.localName === 'svg') ownText += ' ' + (el.querySelector('title')?.textContent ?? '').slice(0, 80);
  if (GOOD.test(ownText)) { hint += 16; hinted = true; }
  if (words.some(word => ownText.toLowerCase().includes(word))) hint += 9;
  // "Meta logo" on facebook.com: the label names somebody else.
  const label = el.getAttribute('alt') || el.getAttribute('aria-label') || el.querySelector?.('title')?.textContent || '';
  const named = label.replace(/logo(type)?|логотип|icon|home|homepage|company|brand|image|\W*svg/gi, '').trim();
  if (named.length > 1 && named.length < 30 && !words.some(word => named.toLowerCase().includes(word) || word.includes(named.toLowerCase()))) hint -= 16;
  if (/new-?_?year|x-?mas|christmas|holiday|halloween/i.test(ownText + (imageUrl(el) ?? ''))) hint -= 50;
  if (BAD.test(ownText.replace(GOOD, ''))) hint -= 26;
  for (let node = el.parentElement, depth = 0; node && node.localName !== 'body'; node = node.parentElement, depth++) {
    const text = describe(node);
    if (depth < 4 && !hinted && GOOD.test(text) && !BAD.test(text)) { hint += 14 - depth * 2; hinted = true; }
    if (!header && (node.localName === 'header' || node.getAttribute('role') === 'banner' || HEADER.test(text))) header = true;
    if (node.localName === 'a' && depth < 5) {
      const href = absolute(node.getAttribute('href') ?? 'x:', home);
      if (href && sameHome(href, home)) { hint += 14; hinted ||= header; }
      else if (href && new URL(href).hostname !== new URL(home).hostname) hint -= 24;
    }
    if (node.localName === 'footer' || /(^|[\s_-])footer/i.test(text)) hint -= 26;
    if (POPUP.test(text)) hint -= 40;
    if (depth < 3 && /partner|sponsor|client|payment|brands|carousel|slider/i.test(text)) hint -= 24;
  }
  return {hint, hinted, header};
}

function sameHome(href, home) {
  const [a, b] = [new URL(href), new URL(home)];
  return a.hostname.replace(/^www\./, '') === b.hostname.replace(/^www\./, '') &&
      (a.pathname === '/' || a.pathname === b.pathname || /^\/[a-z]{2}([-_][a-z]{2})?\/?$/i.test(a.pathname));
}

/** home: final URL of the page. words: lower-case site names. */
export function pageCandidates(doc, home, base, css, words) {
  const found = [];
  let order = 0;
  for (const el of doc.querySelectorAll('img, svg, image')) {
    if (el.localName === 'svg' && el.parentElement?.closest('svg')) continue;
    if (++order > 1500) break;
    const context = contextOf(el, home, words);
    // Without a word or a place that says "logo" it is just a picture.
    if (context.hint < 9) continue;
    const early = Math.max(0, 6 - found.length);
    const common = {source: context.header ? 'header' : 'page', hint: Math.min(34, context.hint) + early, hinted: context.hinted};
    if (el.localName === 'svg') {
      if (!el.childElementCount) continue;
      const [, , w, h] = (el.getAttribute('viewBox') ?? '').split(/[\s,]+/).map(Number);
      // Square 16-24 px drawings without a logo word are interface icons.
      if (!GOOD.test(describe(el)) && w === h && w <= 24 && !context.hinted) continue;
      found.push({...common, element: el});
    } else {
      const url = absolute(imageUrl(el) ?? '', base);
      if (url) found.push({...common, url});
    }
  }
  // Logos set as a CSS background, or drawn by an element with a logo class.
  for (const el of [...doc.querySelectorAll('[class*="logo" i], [id*="logo" i], [class*="brand" i]')].slice(0, 60)) {
    const paints = paintsOf(el, css);
    const image = css.resolve(paints['background-image']).match(/url\(\s*["']?([^"')]+)/)?.[1];
    if (!image) continue;
    const context = contextOf(el, home, words);
    const url = absolute(image, base);
    if (url && context.hint > 0) found.push({source: context.header ? 'header' : 'page', hint: Math.min(30, context.hint), hinted: true, url});
  }
  found.sort((a, b) => (b.hint + (b.source === 'header' ? 18 : 0)) - (a.hint + (a.source === 'header' ? 18 : 0)));
  const seen = new Set();
  return found.filter(({url, element}) => {
    const key = url ?? element.outerHTML;
    return !seen.has(key) && seen.add(key);
  }).slice(0, 9);
}

const sizeOf = text => Math.max(0, ...(String(text ?? '').match(/\d+(?=x)/gi) ?? []).map(Number));

/** Icons, colours and names declared in the head. */
export function metaCandidates(doc, base) {
  const list = [];
  const votes = [];
  const names = [];
  let manifest = null;
  let tableau = null;
  let tileColor = null;
  const add = (source, href, extra) => {
    const url = href && absolute(href, base);
    if (url) list.push({source, url, ...extra});
  };
  for (const link of doc.querySelectorAll('link[rel]')) {
    const rel = link.getAttribute('rel').toLowerCase();
    const href = link.getAttribute('href');
    if (/prefers-color-scheme:\s*dark/.test(link.getAttribute('media') ?? '')) continue;
    if (rel === 'manifest') manifest = absolute(href, base);
    else if (rel === 'yandex-tableau-widget') tableau = absolute(href, base);
    else if (rel.includes('apple-touch-icon')) add('apple', href, {size: sizeOf(link.getAttribute('sizes')) || 100});
    else if (rel === 'fluid-icon') add('apple', href, {size: 256});
    else if (rel === 'mask-icon') {
      add('mask', href, {size: 100});
      votes.push({color: parseColor(link.getAttribute('color')), weight: 24});
    } else if (rel.split(/\s+/).includes('icon')) {
      const svg = /svg/.test(link.getAttribute('type') ?? '') || /\.svg($|\?)/.test(href ?? '');
      add(svg ? 'svgicon' : 'icon', href, {size: svg ? 512 : sizeOf(link.getAttribute('sizes')) || 16});
    } else if (rel === 'preload' && link.getAttribute('as') === 'image') {
      const url = largestSource(link.getAttribute('imagesrcset')) ?? href;
      if (GOOD.test(fileName(url))) add('header', url, {hint: 12, hinted: true});
    }
  }
  for (const meta of doc.querySelectorAll('meta')) {
    const name = (meta.getAttribute('name') ?? meta.getAttribute('property') ?? '').toLowerCase();
    const content = meta.getAttribute('content')?.trim();
    if (!content) continue;
    if (name === 'yandex-tableau-widget') {
      const logo = content.match(/logo=([^,\s]+)/)?.[1];
      tileColor = parseColor(content.match(/color=([^,\s]+)/)?.[1]);
      add('tableau', logo, {titled: true, hinted: true});
      votes.push({color: tileColor, weight: 90});
    } else if (name === 'theme-color') {
      if (!/dark/.test(meta.getAttribute('media') ?? '')) votes.push({color: parseColor(content), weight: 26});
    } else if (name === 'msapplication-tilecolor') votes.push({color: parseColor(content), weight: 22});
    else if (name === 'msapplication-tileimage') add('tile', content, {size: 144});
    else if (name === 'og:image' || name === 'og:image:url') add('og', content);
    else if (name === 'og:site_name') names.push({text: content, weight: 24});
    else if (name === 'application-name' || name === 'apple-mobile-web-app-title') names.push({text: content, weight: 22});
  }
  const title = doc.querySelector('title')?.textContent.trim();
  if (title) names.push({text: title, weight: 10});
  for (const script of doc.querySelectorAll('script[type="application/ld+json"]')) {
    try { readJsonLd(JSON.parse(script.textContent), add, names); } catch { /* invalid JSON-LD is common */ }
  }
  return {list, votes, names, manifest, tableau, tileColor};
}

function readJsonLd(node, add, names, depth = 0) {
  if (!node || typeof node !== 'object' || depth > 5) return;
  if (Array.isArray(node)) return node.slice(0, 40).forEach(each => readJsonLd(each, add, names, depth + 1));
  const type = String(node['@type'] ?? '');
  if (/Organization|Store|Business|Corporation|WebSite|Bank/.test(type)) {
    const logo = [].concat(node.logo ?? [])[0];
    const url = typeof logo === 'string' ? logo : logo?.url ?? logo?.contentUrl;
    if (typeof url === 'string') add('jsonld', url, {hinted: true});
    if (typeof node.name === 'string') names.push({text: node.name, weight: 14});
  }
  for (const key of ['@graph', 'publisher', 'mainEntity']) readJsonLd(node[key], add, names, depth + 1);
}

/** Logo files mentioned only in scripts of client-rendered sites. */
export function scanText(html, base, words) {
  const text = html.replace(/\\u002F/gi, '/').replace(/\\\//g, '/');
  const found = new Map();
  for (const [, url] of text.matchAll(/["'(=]((?:https?:)?\/{1,2}[^"'()\s<>\\]{3,300}?\.(?:svg|png))\b/gi)) {
    const name = fileName(url);
    if (!GOOD.test(name) || BAD.test(name.replace(GOOD, ''))) continue;
    const full = absolute(url, base);
    if (full && !found.has(full)) {
      found.set(full, {source: 'scan', url: full, hinted: true,
                       hint: words.some(word => name.toLowerCase().includes(word)) ? 8 : 0});
    }
  }
  return [...found.values()].sort((a, b) => b.hint - a.hint).slice(0, 4);
}

/** Brand hints from stylesheets: named variables and the header background. */
export function cssVotes(doc, css) {
  const votes = [];
  const byColor = new Map();
  for (const [name, value] of css.vars) {
    const strong = /brand|primary|accent|corporate/i.test(name);
    if (!strong && !/theme|main|link|button|btn/i.test(name)) continue;
    if (/text|foreground|on-|hover|disabled|border|shadow|dark|inverse|error|success|warning/i.test(name)) continue;
    const color = parseColor(css.resolve(value));
    if (!color || color[3] < 0.9) continue;
    const key = color.join();
    byColor.set(key, {color, weight: Math.min(18, (byColor.get(key)?.weight ?? 0) + (strong ? 5 : 1.5)), soft: true});
  }
  votes.push(...[...byColor.values()].sort((a, b) => b.weight - a.weight).slice(0, 12));

  // How often a colour is used as a background says what the interface is made of.
  const used = new Map();
  for (const {paints} of css.rules) {
    const color = parseColor(css.resolve(paints['background-color']));
    if (color && color[3] > 0.9) used.set(color.join(), {color, n: (used.get(color.join())?.n ?? 0) + 1});
  }
  const top = [...used.values()].filter(({color}) => luminance(color) < 0.8 && Math.max(...color.slice(0, 3)) - Math.min(...color.slice(0, 3)) > 40)
      .sort((a, b) => b.n - a.n).slice(0, 4);
  top.forEach(({color, n}, i) => votes.push({color, weight: Math.min(12, 3 + n) / (i + 1), soft: true}));

  let header = null;
  for (const el of [...doc.querySelectorAll('header, [role=banner], [class*="header" i], [id*="header" i], nav')].slice(0, 6)) {
    const paints = paintsOf(el, css);
    const color = parseColor(css.resolve(paints['background-color']));
    if (color && color[3] > 0.9) { header = color.slice(0, 3); break; }
  }
  if (header) votes.push({color: header, weight: 20});
  return {votes, header};
}
