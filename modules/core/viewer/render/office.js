// DOCX through docx-preview and PPTX through pptx-renderer. Both libraries
// build DOM nodes; their output is still treated as untrusted and cleaned.
import '../../shared/t.js';
import {el, linkTo, classicScript, cssZoom, breathe} from './common.js';

const BANNED = 'script,iframe,frame,object,embed,link,meta,base,form,noscript,template';
const REMOTE = /^\s*(https?|ftp|file|\/\/)/i;

export function clean(root) {
  for (const e of root.querySelectorAll(BANNED)) e.remove();
  for (const e of root.querySelectorAll('*')) {
    for (const n of e.getAttributeNames()) {
      if (/^on/i.test(n) || n === 'srcdoc' || n === 'formaction') e.removeAttribute(n);
      else if (['src', 'srcset', 'poster'].includes(n) && REMOTE.test(e.getAttribute(n))) e.removeAttribute(n);
    }
    if (e.localName !== 'a') continue;
    const href = e.getAttribute('href') ?? e.getAttributeNS('http://www.w3.org/1999/xlink', 'href');
    if (!href) continue;
    if (href.startsWith('#')) {
      e.addEventListener('click', ev => { ev.preventDefault(); root.querySelector(`#${CSS.escape(href.slice(1))}`)?.scrollIntoView(); });
    } else linkTo(e, href);
  }
}

// Style text comes from the document. Parsing it first guarantees balanced
// rules, and @scope keeps them away from the viewer's own interface.
function adoptStyles(holder) {
  const sheet = new CSSStyleSheet();
  for (const s of holder.querySelectorAll('style')) {
    const parsed = new CSSStyleSheet();
    parsed.replaceSync(s.textContent);
    for (const r of parsed.cssRules) {
      try { sheet.insertRule(r instanceof CSSFontFaceRule ? r.cssText : `@scope (#content) { ${r.cssText} }`, sheet.cssRules.length); } catch {}
    }
  }
  document.adoptedStyleSheets = [sheet];
}

export async function docx(zip, host) {
  await classicScript('../vendor/jszip/jszip.min.js');
  await classicScript('../vendor/docx-preview/docx-preview.min.js');
  const body = el('div'), styles = el('div');
  await window.docx.renderAsync(zip, body, styles, {className: 'docx', inWrapper: true, breakPages: true, ignoreLastRenderedPageBreak: false,
    renderAltChunks: false, renderComments: false, renderChanges: false, experimental: false, useBase64URL: false, debug: false, hideWrapperOnPrint: true});
  clean(body); adoptStyles(styles);
  host.classList.add('docx-host'); host.append(body);
  const pages = [...body.querySelectorAll('section.docx')], outline = [];
  for (const p of body.querySelectorAll('p')) {
    const m = /_?(?:heading|заголовок)?-?([1-6])$/i.exec([...p.classList].find(c => /heading|заголовок|docx_[1-6]$/i.test(c)) ?? '');
    if (m && p.textContent.trim()) outline.push({title: p.textContent, level: +m[1], go: () => p.scrollIntoView()});
  }
  const s = pages[0]?.style, h = s?.minHeight || s?.height;
  return {pages, outline, setZoom: cssZoom(body), width: pages[0]?.offsetWidth ?? 800, print: true,
    ...(s?.width && h ? {pageSize: `${s.width} ${h}`, pageMargin: [s.paddingTop, s.paddingRight, s.paddingBottom, s.paddingLeft].map(x => x || '0').join(' ')} : {})};
}

export async function pptx(zip, host) {
  const {PptxViewer, parseZip, buildPresentation, RECOMMENDED_ZIP_LIMITS} = await import('../vendor/pptx-renderer/pptx-renderer.js');
  const stack = el('div', {class: 'stack'});
  host.append(stack);
  const files = await parseZip(zip.buffer, RECOMMENDED_ZIP_LIMITS);
  const v = new PptxViewer(el('div'), {externalMedia: 'block', pdfjs: false, fitMode: 'none'});
  v.load(buildPresentation(files));
  const pages = [], handles = [], w = v.slideWidth, h = v.slideHeight;
  for (let i = 0; i < v.slideCount; i++) {
    const s = el('article', {class: 'slide', 'aria-label': $t`Слайд ${i + 1}`});
    s.style.width = `${w}px`; s.style.height = `${h}px`;
    const inner = el('section');
    inner.style.cssText = 'width:100%;height:100%';
    s.append(inner); stack.append(s); pages.push(s);
    try {
      const handle = v.renderSlideToContainer(i, inner, 1);
      if (handle) { handles.push(handle); await Promise.race([handle.ready, new Promise(r => setTimeout(r, 3000))]); }
      clean(inner);
    } catch { inner.textContent = $t('Этот слайд не удалось показать'); }
    await breathe();
  }
  return {pages, outline: pages.map((p, i) => ({level: 1, title: `${i + 1}. ${p.innerText.trim().split('\n')[0].slice(0, 80)}`, go: () => p.scrollIntoView()})),
    setZoom: cssZoom(stack), width: w, print: true, pageSize: `${w}px ${h}px`,
    destroy: () => { handles.forEach(x => x.dispose()); v.destroy(); }};
}
