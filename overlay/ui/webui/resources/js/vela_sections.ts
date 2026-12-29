// Part of Vela. The row of sections above the built-in pages.

const PRIVACY = '/privacy';

// The same row is above the pages of Velum, modules/core/shared/frame.js.
const NAMES: Record<string, string[]> = {
  ru: ['Закладки', 'Загрузки', 'История', 'Расширения', 'Пароли',
       'Безопасность', 'Настройки', 'Разделы браузера'],
  en: ['Bookmarks', 'Downloads', 'History', 'Extensions', 'Passwords',
       'Security', 'Settings', 'Sections of the browser'],
  de: ['Lesezeichen', 'Downloads', 'Verlauf', 'Erweiterungen', 'Passwörter',
       'Sicherheit', 'Einstellungen', 'Bereiche des Browsers'],
  es: ['Marcadores', 'Descargas', 'Historial', 'Extensiones', 'Contraseñas',
       'Seguridad', 'Configuración', 'Secciones del navegador'],
};
// The pages of Chromium name the language of the interface here.
const names = NAMES[document.documentElement.lang.split('-')[0]!] ?? NAMES['en']!;

const SECTIONS: string[] = [
  'chrome://bookmarks/',
  'chrome://downloads/',
  'chrome://history/',
  'chrome://extensions/',
  'chrome://password-manager/passwords',
  'chrome://settings' + PRIVACY,
  'chrome://settings/',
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
nav.ariaLabel = names[SECTIONS.length]!;
const links = SECTIONS.map((address, i) => {
  const link = document.createElement('a');
  link.textContent = names[i]!;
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
