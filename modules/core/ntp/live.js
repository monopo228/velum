/**
 * Runs inside an opened page (isolated world) and must stay self-contained:
 * it is serialised by chrome.scripting. Reads only the header logo, its
 * background, the icons and the site name. The result is untrusted input for
 * engine/detect.js.
 */
export function collect() {
  const GOOD = /logo|brand|wordmark/i;
  const text = el => [el.getAttribute('class'), el.id, el.getAttribute('alt'), el.getAttribute('aria-label'), el.getAttribute('data-testid'),
                      el.getAttribute('title')].join(' ');
  const found = [];
  const nodes = [];
  const walk = root => {
    for (const el of root.querySelectorAll('*')) {
      if (nodes.length > 400) return;
      if (el.shadowRoot) walk(el.shadowRoot);
      if (el.localName === 'img' || el.localName === 'svg' || GOOD.test(el.getAttribute('class') ?? '')) nodes.push(el);
    }
  };
  walk(document);
  for (const el of nodes) {
    const r = el.getBoundingClientRect();
    // The logo is near the top of the page and has a sensible size.
    if (r.width < 16 || r.height < 12 || r.width > 520 || r.height > 220 || r.top + scrollY > 260 || r.top + scrollY < -5 || r.left < -5 || r.left > innerWidth) continue;
    const style = getComputedStyle(el);
    if (style.visibility === 'hidden' || +style.opacity < 0.3) continue;
    let hint = 0;
    let own = text(el) + (el.localName === 'img' ? el.currentSrc.slice(-120) : '');
    for (let node = el, depth = 0; node && depth < 5; node = node.parentElement ?? node.getRootNode().host, depth++) {
      if (depth) own += ' ' + text(node);
      if (node.localName === 'a' && node.href) {
        const url = new URL(node.href);
        if (url.origin === location.origin && url.pathname.length < 5) hint += 14;
        else if (url.hostname !== location.hostname) hint -= 25;
      }
    }
    if (GOOD.test(own)) hint += 10;
    if (hint < 10) continue;
    if (r.left < innerWidth * 0.4) hint += 4;
    let logo = null;
    if (el.localName === 'svg') {
      const copy = el.cloneNode(true);
      const from = [el, ...el.querySelectorAll('*')];
      const to = [copy, ...copy.querySelectorAll('*')];
      if (from.length > 400 || !el.childElementCount) continue;
      from.forEach((node, i) => {
        const s = getComputedStyle(node);
        for (const name of ['fill', 'stroke', 'stroke-width', 'fill-rule', 'stop-color', 'opacity', 'fill-opacity', 'display']) {
          if (i || !/opacity|display/.test(name)) to[i].style?.setProperty(name, s.getPropertyValue(name));
        }
      });
      for (const use of copy.querySelectorAll('use')) {
        const target = document.getElementById((use.getAttribute('href') ?? use.getAttribute('xlink:href') ?? '').replace(/^#/, ''));
        if (!target) continue;
        copy.prepend(target.cloneNode(true));
        if (!copy.getAttribute('viewBox') && target.getAttribute('viewBox')) copy.setAttribute('viewBox', target.getAttribute('viewBox'));
      }
      if (!copy.getAttribute('viewBox')) copy.setAttribute('viewBox', `0 0 ${r.width} ${r.height}`);
      logo = {svg: new XMLSerializer().serializeToString(copy)};
      if (logo.svg.length > 120000) continue;
    } else if (el.localName === 'img') {
      if (/^(https?|data):/.test(el.currentSrc) && el.currentSrc.length < 200000) logo = {url: el.currentSrc};
    } else {
      const url = style.backgroundImage.match(/^url\("([^"]+)"\)$/)?.[1];
      if (url && /^(https?|data):/.test(url) && url.length < 200000) logo = {url};
    }
    if (logo) found.push({...logo, hint: Math.min(28, hint), el});
  }
  found.sort((a, b) => b.hint - a.hint);
  let header = null;
  for (let node = found[0]?.el; node && !header; node = node.parentElement ?? node.getRootNode().host) {
    const color = getComputedStyle(node).backgroundColor;
    if (!/^rgba\(.*, 0(\.\d+)?\)$|transparent/.test(color)) header = color;
  }
  const meta = name => document.querySelector(`meta[name="${name}"]:not([media*=dark])`)?.content?.slice(0, 500) ?? null;
  return {
    tableau: meta('yandex-tableau-widget'),
    theme: meta('theme-color'),
    logos: found.slice(0, 4).map(({svg, url, hint}) => ({svg, url, hint})),
    header,
    name: document.querySelector('meta[property="og:site_name"], meta[name="application-name"]')?.content?.slice(0, 80) ?? null,
    title: document.title.slice(0, 200),
    icons: [...document.querySelectorAll('link[rel~="apple-touch-icon"], link[rel~="icon"]')].map(link => link.href).filter(url => /^https?:/.test(url)).slice(0, 3),
  };
}
