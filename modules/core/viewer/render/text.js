// Plain text and Markdown.
import '../../shared/t.js';
import {el, linkTo, safeHref, cssZoom, breathe} from './common.js';

export async function txt(text, host) {
  const box = el('div', {class: 'text'}), lines = text.split(/\r\n|\r|\n/);
  host.append(box);
  for (let i = 0; i < lines.length; i += 400) {
    // The newline between chunks belongs to the text, so copying keeps it.
    box.append(el('pre', {}, lines.slice(i, i + 400).join('\n') + (i + 400 < lines.length ? '\n' : '')));
    if (i % 8000 === 7600) await breathe();
  }
  return {pages: [], setZoom: cssZoom(box), print: true};
}

export async function md(text, host) {
  const {default: MarkdownIt} = await import('../vendor/markdown-it/markdown-it.esm.min.mjs');
  const box = el('article', {class: 'markdown'}), outline = [];
  // html:false escapes raw HTML; setHTML (Sanitizer API) is the second barrier.
  box.setHTML(new MarkdownIt({html: false, linkify: true}).render(text));
  for (const a of box.querySelectorAll('a')) linkTo(a, a.getAttribute('href'));
  for (const i of box.querySelectorAll('img')) {
    // Remote pictures would tell a server that the file was opened.
    const url = safeHref(i.getAttribute('src'));
    if (/^data:image\/(png|jpeg|gif|webp);/i.test(i.getAttribute('src'))) continue;
    const label = $t`[изображение: ${i.alt || $t('без описания')}]`;
    i.replaceWith(url ? linkTo(el('a', {textContent: label}), url) : label);
  }
  for (const h of box.querySelectorAll('h1,h2,h3,h4')) outline.push({title: h.textContent, level: +h.tagName[1], go: () => h.scrollIntoView()});
  host.append(box);
  return {pages: [], outline, setZoom: cssZoom(box), print: true};
}
