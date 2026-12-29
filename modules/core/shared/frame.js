// The place of a settings page of Velum. chrome://settings shows most of them
// in a frame (overlay/chrome/browser/resources/settings/vela), where they look
// like the rows around them and tell their height. A page on its own, like
// that of sync, gets the row of sections that the built-in pages have.
import './t.js';
import './links.js';

const add = (tag, properties) => Object.assign(document.createElement(tag), properties);
const link = add('link', {rel: 'stylesheet', href: new URL('frame.css', import.meta.url).href});
document.head.append(link);

if (window !== window.top) {
  document.documentElement.classList.add('framed');
  // Before the styles are there the height would jump.
  link.addEventListener('load', () => new ResizeObserver(() =>
    window.top.postMessage({velaHeight: Math.ceil(document.body.getBoundingClientRect().height)}, 'chrome://settings')).observe(document.body));
} else {
  // The same row is in overlay/ui/webui/resources/js/vela_sections.ts.
  const nav = add('nav', {id: 'sections', ariaLabel: $t('Разделы браузера')});
  for (const [name, href] of [[$t('Закладки'), 'chrome://bookmarks/'], [$t('Загрузки'), 'chrome://downloads/'], [$t('История'), 'chrome://history/'],
    [$t('Расширения'), 'chrome://extensions/'], [$t('Пароли'), 'chrome://password-manager/passwords'], [$t('Безопасность'), 'chrome://settings/privacy'],
    [$t('Настройки'), 'chrome://settings/']]) nav.append(add('a', {href, textContent: name}));
  nav.lastChild.ariaCurrent = 'true';
  document.body.prepend(nav);
}
