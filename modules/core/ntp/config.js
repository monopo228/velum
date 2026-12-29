// Settings of the new tab page, stored under "settings.ntp".
import '../shared/t.js';
export const DEFAULTS = {
  // Tiles keep their row and column in a window of any size; only their size
  // follows the window.
  columns: 6,
  rows: 4,               // that fit the window without scrolling
  scale: 0.85,           // part of the space available to a tile
  fill: false,           // stretch the tiles over the whole page
  aspect: 1.6,           // width / height
  gap: 14,
  radius: 14,
  theme: 'soft',         // see TONES
  palette: 'sea',        // see PALETTES
  scene: 'wave',         // see SCENES; drawn on a background of type 'theme'
  shuffle: 'open',       // 'off' or a new palette and scene with every 'start' of the browser, every 'open' page
  background: {type: 'theme', color: '#20242c', asset: null, tone: null, dim: 0.15, blur: 0},
  search: false,
  engine: 'google',
  customEngine: '',
  clock: true,
  addTile: true,
  pinMarks: true,
  captions: false,       // name under every tile
  newTab: false,         // open sites in a new tab
  learn: true,           // refine the look from pages the user opens
};

export const PALETTES = [['sea', $t('Море')], ['night', $t('Ночь')], ['aurora', $t('Сияние')], ['lagoon', $t('Лагуна')],
  ['dusk', $t('Закат')], ['sakura', $t('Сакура')], ['rose', $t('Роза')], ['flamingo', $t('Фламинго')], ['dunes', $t('Дюны')], ['storm', $t('Шторм')]];
export const TONES = [['auto', $t('Как в системе')], ['light', $t('Светлая')], ['soft', $t('Мягкая')], ['dim', $t('Сумерки')], ['dark', $t('Тёмная')]];
export const SCENES = [['wave', $t('Волна')], ['current', $t('Течение')], ['sail', $t('Парус')], ['horizon', $t('Горизонт')], ['depth', $t('Глубина')], ['plain', $t('Гладкий')]];

export const PRESETS = [
  [$t('Крупно'), {columns: 3, rows: 2, scale: 0.85, fill: false}],
  [$t('Обычно'), {columns: 6, rows: 4, scale: 0.85, fill: false}],
  [$t('Много'), {columns: 9, rows: 6, scale: 0.95, fill: false}],
  [$t('Весь экран'), {columns: 6, rows: 4, scale: 1, fill: true}],
];

export const ENGINES = {
  google: ['Google', 'https://www.google.com/search?q=%s'],
  yandex: [$t('Яндекс'), 'https://yandex.ru/search/?text=%s'],
  duckduckgo: ['DuckDuckGo', 'https://duckduckgo.com/?q=%s'],
  bing: ['Bing', 'https://www.bing.com/search?q=%s'],
  custom: [$t('Другая'), ''],
};

export function searchUrl(settings, query) {
  const template = settings.engine === 'custom' ? settings.customEngine : ENGINES[settings.engine]?.[1];
  const usable = /^https?:\/\/.+%s/.test(template ?? '') ? template : ENGINES.google[1];
  return usable.replace('%s', () => encodeURIComponent(query));
}
