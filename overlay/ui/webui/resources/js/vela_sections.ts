// Part of Vela. The row of sections above the built-in pages.

const PRIVACY = '/privacy';

const SECTIONS: Array<[string, string]> = [
  ['Закладки', 'chrome://bookmarks/'],
  ['Загрузки', 'chrome://downloads/'],
  ['История', 'chrome://history/'],
  ['Расширения', 'chrome://extensions/'],
  ['Пароли', 'chrome://password-manager/passwords'],
  ['Безопасность', 'chrome://settings' + PRIVACY],
  // The settings of the built-in Velum extension; the same row is in its
  // options/index.html.
  [
    'Функции Velum',
    'chrome-extension://licifohjoibdhepofcjkfeopmfemedmi/options/index.html',
  ],
  ['Настройки', 'chrome://settings/'],
];

function isCurrent(address: string): boolean {
  const url = new URL(address);
  if (url.host !== location.host) {
    return false;
  }
  return url.host !== 'settings' ||
      (url.pathname === PRIVACY) === location.pathname.startsWith(PRIVACY);
}

const nav = document.createElement('nav');
nav.id = 'vela-sections';
nav.ariaLabel = 'Разделы браузера';
const links = SECTIONS.map(([name, address]) => {
  const link = document.createElement('a');
  link.textContent = name;
  link.href = address;
  nav.append(link);
  return link;
});

function markCurrent() {
  for (const link of links) {
    link.ariaCurrent = isCurrent(link.href) ? 'page' : null;
  }
}

// Modules run once the page is parsed, so the body is there.
markCurrent();
document.body.prepend(nav);
// Sections of the settings change the address without loading a page.
window.navigation.addEventListener('currententrychange', markCurrent);
