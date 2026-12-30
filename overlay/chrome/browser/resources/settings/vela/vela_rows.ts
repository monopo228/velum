// Part of Vela. What Velum adds to the sections of the settings, in one table.
//
// A row leads to `href`, or opens `page` of the built-in extension below itself.
// The words are Russian, English, German and Spanish, like those in
// overlay/vela/text/text.cc; other languages get English.

const CORE = 'chrome-extension://licifohjoibdhepofcjkfeopmfemedmi/';
const BLOCKER = 'chrome-extension://nnklbncobbhlopngkjpfooicmcjnnnjo/';

type Words = [ru: string, en: string, de: string, es: string];

export interface Row {
  label?: Words;
  hint?: Words;
  // More words by which the search of the settings finds the row.
  find?: Words;
  href?: string;
  page?: string;
  // The page is shown at once, without a line to press.
  open?: boolean;
}

export const ROWS: Record<string, Row> = {
  sync: {
    label: [
      'Синхронизация',
      'Sync',
      'Synchronisierung',
      'Sincronización',
    ],
    hint: [
      'Табло, закладки и пароли на всех компьютерах',
      'Start page, bookmarks and passwords on all your computers',
      'Startseite, Lesezeichen und Passwörter auf allen Computern',
      'Página de inicio, marcadores y contraseñas en todos tus equipos',
    ],
    href: CORE + 'sync/settings.html',
  },
  import: {
    label: [
      'Перенос из других браузеров',
      'Import from other browsers',
      'Aus anderen Browsern übernehmen',
      'Importar de otros navegadores',
    ],
    hint: [
      'Закладки, история, Табло и пароли',
      'Bookmarks, history, start page and passwords',
      'Lesezeichen, Verlauf, Startseite und Passwörter',
      'Marcadores, historial, página de inicio y contraseñas',
    ],
    href: CORE + 'import/index.html',
  },
  passwordsImport: {
    label: [
      'Перенести пароли из другого браузера',
      'Move passwords from another browser',
      'Passwörter aus einem anderen Browser übernehmen',
      'Pasar contraseñas de otro navegador',
    ],
    hint: [
      'С подсказкой по шагам',
      'With step-by-step instructions',
      'Mit einer Anleitung in Schritten',
      'Con instrucciones paso a paso',
    ],
    href: CORE + 'import/index.html',
  },
  passwordsSync: {
    label: [
      'Синхронизация паролей',
      'Password sync',
      'Passwörter synchronisieren',
      'Sincronización de contraseñas',
    ],
    hint: [
      'Пароли шифруются на этом компьютере, до отправки',
      'Passwords are encrypted on this computer before they are sent',
      'Passwörter werden vor dem Senden auf diesem Computer verschlüsselt',
      'Las contraseñas se cifran en este equipo antes de enviarse',
    ],
    href: CORE + 'sync/settings.html',
  },
  blocker: {
    label: [
      'Блокировщик рекламы',
      'Ad blocker',
      'Werbeblocker',
      'Bloqueador de anuncios',
    ],
    hint: [
      'Настройки uBlock Origin Lite',
      'Settings of uBlock Origin Lite',
      'Einstellungen von uBlock Origin Lite',
      'Configuración de uBlock Origin Lite',
    ],
    href: BLOCKER + 'dashboard.html',
  },
  tablo: {
    label: [
      'Табло и новая вкладка',
      'Start page and new tab',
      'Startseite und neuer Tab',
      'Página de inicio y pestaña nueva',
    ],
    hint: [
      'Фон, рисунок, сетка, плитки, строка поиска, часы',
      'Background, picture, grid, tiles, search box, clock',
      'Hintergrund, Bild, Raster, Kacheln, Suchfeld, Uhr',
      'Fondo, dibujo, cuadrícula, mosaicos, búsqueda, reloj',
    ],
    href: CORE + 'ntp/index.html#settings',
  },
  tabloSearch: {
    label: [
      'Поиск на Табло',
      'Search on the start page',
      'Suche auf der Startseite',
      'Búsqueda en la página de inicio',
    ],
    hint: [
      'Строка поиска на новой вкладке и её поисковая система',
      'The search box of a new tab and its search engine',
      'Das Suchfeld im neuen Tab und seine Suchmaschine',
      'El cuadro de búsqueda de la pestaña nueva y su buscador',
    ],
    href: CORE + 'ntp/index.html#settings',
  },
  quick: {
    label: [
      'Кнопка быстрого доступа',
      'Quick access button',
      'Schnellzugriff',
      'Botón de acceso rápido',
    ],
    hint: [
      'Google, ChatGPT, Claude, Gemini или свой сайт',
      'Google, ChatGPT, Claude, Gemini or a site of your own',
      'Google, ChatGPT, Claude, Gemini oder eine eigene Website',
      'Google, ChatGPT, Claude, Gemini o un sitio propio',
    ],
    page: 'quick/settings.html',
  },
  translate: {
    label: [
      'Перевод страниц и текста',
      'Translation of pages and text',
      'Übersetzung von Seiten und Text',
      'Traducción de páginas y texto',
    ],
    hint: [
      'Язык, сервис, слово по Shift, субтитры, автоматический перевод',
      'Language, service, word with Shift, subtitles, automatic translation',
      'Sprache, Dienst, Wort mit Umschalttaste, Untertitel, automatische ' +
          'Übersetzung',
      'Idioma, servicio, palabra con Mayús, subtítulos, traducción automática',
    ],
    page: 'translate/settings.html',
  },
  speech: {
    label: [
      'Озвучивание',
      'Reading aloud',
      'Vorlesen',
      'Lectura en voz alta',
    ],
    hint: [
      'Живой голос, скорость, громкость, голоса Windows',
      'Live voice, speed, volume, Windows voices',
      'Lebendige Stimme, Tempo, Lautstärke, Windows-Stimmen',
      'Voz natural, velocidad, volumen, voces de Windows',
    ],
    page: 'speech/settings.html',
  },
  speechLink: {
    label: [
      'Озвучивание страниц',
      'Reading pages aloud',
      'Seiten vorlesen',
      'Lectura de páginas en voz alta',
    ],
    hint: [
      'В разделе «Страницы и документы»',
      'In the section “Pages and documents”',
      'Im Bereich „Seiten und Dokumente“',
      'En la sección «Páginas y documentos»',
    ],
    href: '/pages?vela=speech',
  },
  documents: {
    label: [
      'Документы',
      'Documents',
      'Dokumente',
      'Documentos',
    ],
    hint: [
      'Какие форматы открывать в браузере, распознавание текста',
      'Which formats open in the browser, text recognition',
      'Welche Formate im Browser geöffnet werden, Texterkennung',
      'Qué formatos se abren en el navegador, reconocimiento de texto',
    ],
    find: [
      'PDF Word Excel PowerPoint DOCX XLSX просмотр файлов',
      'PDF Word Excel PowerPoint DOCX XLSX viewer files',
      'PDF Word Excel PowerPoint DOCX XLSX Dateien anzeigen',
      'PDF Word Excel PowerPoint DOCX XLSX visor archivos',
    ],
    page: 'viewer/settings.html',
  },
  selection: {
    label: [
      'Выделенный текст',
      'Selected text',
      'Markierter Text',
      'Texto seleccionado',
    ],
    hint: [
      'Валюты, единицы, время, вычисления и карта в меню правой кнопки',
      'Currencies, units, time, calculations and maps in the right-click menu',
      'Währungen, Einheiten, Zeit, Rechnen und Karte im Kontextmenü',
      'Monedas, unidades, hora, cálculos y mapa en el menú contextual',
    ],
    find: [
      'курс конвертер калькулятор часовой пояс телефон адрес сербский',
      'exchange rate converter calculator time zone phone address Serbian',
      'Wechselkurs Umrechner Rechner Zeitzone Telefon Adresse Serbisch',
      'cambio conversor calculadora zona horaria teléfono dirección serbio',
    ],
    page: 'selection/settings.html',
  },
  pages: {
    hint: [
      'Помощь на страницах сайтов',
      'Help on the pages of sites',
      'Hilfe auf Webseiten',
      'Ayuda en las páginas de los sitios',
    ],
    find: [
      'принудительная вставка правая кнопка меню фото распознавание видео',
      'forced paste right click menu photo recognition video',
      'Einfügen erzwingen Rechtsklick Menü Foto Erkennung Video',
      'pegado forzado clic derecho menú foto reconocimiento vídeo',
    ],
    page: 'options/pages.html',
    open: true,
  },
  media: {
    label: [
      'Видео, фото и звук с сайтов',
      'Video, photos and sound from sites',
      'Video, Fotos und Ton von Websites',
      'Vídeo, fotos y sonido de los sitios',
    ],
    hint: [
      'Откройте «⋯» в адресной строке: там качество, только звук или отрезок ' +
          'по времени',
      'Open “⋯” in the address bar to choose quality, sound only or a part ' +
          'by time',
      'Öffnen Sie „⋯“ in der Adressleiste: Qualität, nur Ton oder ein ' +
          'Zeitabschnitt',
      'Abre «⋯» en la barra de direcciones: calidad, solo sonido o un ' +
          'fragmento por tiempo',
    ],
    find: [
      'скачать YouTube',
      'download YouTube',
      'herunterladen YouTube',
      'descargar YouTube',
    ],
  },
  hints: {
    label: [
      'Что умеет Velum',
      'What Velum can do',
      'Was Velum kann',
      'Qué puede hacer Velum',
    ],
    hint: [
      'Все функции коротко, подсказки на Табло',
      'All features in short, tips on the start page',
      'Alle Funktionen in Kürze, Tipps auf der Startseite',
      'Todas las funciones en breve, consejos en la página de inicio',
    ],
    href: CORE + 'hints/index.html',
  },
  terms: {
    label: [
      'Условия использования',
      'Terms of use',
      'Nutzungsbedingungen',
      'Condiciones de uso',
    ],
    hint: [
      'Лицензии, данные, правила живого голоса',
      'Licences, data, rules for the live voice',
      'Lizenzen, Daten, Regeln für die lebendige Stimme',
      'Licencias, datos, reglas de la voz natural',
    ],
    href: CORE + 'legal/terms.txt',
  },
};

const SYNC_STATES: Record<string, Words> = {
  ok: [
    'Включена. Табло, закладки и пароли на всех компьютерах',
    'On. Start page, bookmarks and passwords on all your computers',
    'Ein. Startseite, Lesezeichen und Passwörter auf allen Computern',
    'Activada. Página de inicio, marcadores y contraseñas en todos tus equipos',
  ],
  error: [
    'Остановилась. Откройте, чтобы увидеть причину',
    'Stopped. Open to see the reason',
    'Angehalten. Öffnen, um den Grund zu sehen',
    'Detenida. Abre para ver el motivo',
  ],
};

const language =
    ['ru', 'en', 'de', 'es'].indexOf(navigator.language.split('-')[0]);

export function say(words?: Words): string {
  return words ? words[language < 0 ? 1 : language] : '';
}

export function syncHint(state: string): string {
  return say(SYNC_STATES[state] ?? ROWS['sync'].hint);
}

export function addressOf(row: Row): string {
  if (row.page) {
    return CORE + row.page;
  }
  // The terms are in Russian and in English.
  const address = row.href ?? '';
  return language === 0 ? address :
                          address.replace('terms.txt', 'terms.en.txt');
}

export const CORE_ORIGIN = CORE.slice(0, -1);
