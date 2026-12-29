// Side panel with the settings of the new tab page. Changes apply at once.
import '../shared/t.js';
import * as settingsStore from '../shared/settings.js';
import {ENGINES, PALETTES, PRESETS, SCENES, TONES} from './config.js';
import {el} from './tile.js';
import {check, field, openDialog, pickFile} from './ui.js';

export function open(current) {
  const settings = structuredClone(current);
  const {body} = openDialog($t('Новая вкладка'), {className: 'side'});
  const save = (key, value) => { settings[key] = value; return settingsStore.save('ntp', {[key]: value}); };
  const saveBackground = patch => save('background', {...settings.background, ...patch});

  const range = (label, key, min, max, step, format) => {
    const output = el('output', {}, format(settings[key]));
    const input = el('input', {type: 'range', min, max, step, value: settings[key], oninput: event => {
      output.textContent = format(+event.target.value);
      save(key, +event.target.value);
    }});
    const row = field(label, input);
    row.firstChild.append(' ', output);
    return row;
  };
  const select = (label, options, value, onchange) => field(label, el('select', {onchange: event => onchange(event.target.value)},
      ...options.map(([id, text]) => el('option', {value: id, selected: String(id) === String(value)}, text))));
  const error = el('p', {class: 'error', role: 'alert'});

  const color = field($t('Цвет фона'), el('input', {type: 'color', value: settings.background.color, oninput: event => saveBackground({color: event.target.value})}));
  color.classList.add('row');
  const photo = el('div', {class: 'stackform'},
      el('button', {type: 'button', onclick: async () => {
        const file = await pickFile('image/*');
        if (!file) return;
        try {
          const {storePicture} = await import('./engine/detect.js');
          const {asset, color: tone} = await storePicture(file, Math.max(1920, Math.min(3840, screen.width * devicePixelRatio)));
          error.textContent = '';
          await saveBackground({type: 'image', asset, tone});
        } catch { error.textContent = $t('Не удалось прочитать это изображение'); }
      }}, $t('Выбрать изображение…')), error,
      field($t('Затемнение'), el('input', {type: 'range', min: 0, max: 0.8, step: 0.05, value: settings.background.dim, oninput: event => saveBackground({dim: +event.target.value})})),
      field($t('Размытие'), el('input', {type: 'range', min: 0, max: 30, step: 1, value: settings.background.blur, oninput: event => saveBackground({blur: +event.target.value})})));
  // Samples to pick from: a palette on the current scene, a scene in the current palette.
  const samples = (label, key, list) => {
    const buttons = list.map(([id, name]) => el('button', {type: 'button', class: 'variant preset', 'data-value': id,
      onclick: () => { save(key, id); showLooks(); }}, el('span', {class: 'look', 'aria-hidden': 'true'}), name));
    return el('div', {class: 'palettes', role: 'group', 'aria-label': label, 'data-key': key}, ...buttons);
  };
  const palettes = samples($t('Цвета'), 'palette', PALETTES);
  const scenes = samples($t('Рисунок фона'), 'scene', SCENES);
  const tones = samples($t('Яркость'), 'theme', TONES);
  const showLooks = () => {
    for (const button of [...palettes.children, ...scenes.children, ...tones.children]) {
      const {key} = button.parentElement.dataset;
      const {value} = button.dataset;
      button.setAttribute('aria-pressed', String(settings[key] === value));
      Object.assign(button.firstChild.dataset, {palette: settings.palette, scene: settings.scene, theme: settings.theme, [key]: value});
    }
  };
  const when = select($t('Менять'), [['open', $t('В каждой новой вкладке')], ['start', $t('При каждом запуске браузера')]],
      settings.shuffle, value => save('shuffle', value));
  const shuffle = check($t('Каждый раз другой рисунок и цвет'), settings.shuffle !== 'off', value => {
    save('shuffle', value ? when.querySelector('select').value : 'off');
    showBackground();
  });
  const colors = el('div', {class: 'stackform'}, el('h3', {}, $t('Цвет')), palettes);
  const showBackground = () => {
    const drawn = settings.background.type === 'theme';
    const mixed = drawn && settings.shuffle !== 'off';
    shuffle.hidden = !drawn;
    when.hidden = !mixed;
    colors.hidden = mixed;
    scenes.hidden = !drawn || mixed;
    color.hidden = settings.background.type !== 'color';
    photo.hidden = settings.background.type !== 'image';
  };
  const custom = field($t('Адрес поиска, %s вместо запроса'), el('input', {type: 'text', value: settings.customEngine, placeholder: 'https://example.com/?q=%s',
                       spellcheck: 'false', onchange: event => save('customEngine', event.target.value.trim())}));
  const engine = select($t('Поисковая система'), Object.entries(ENGINES).map(([id, [name]]) => [id, name]), settings.engine, value => { save('engine', value); showSearch(); });
  const showSearch = () => {
    engine.hidden = !settings.search;
    custom.hidden = !settings.search || settings.engine !== 'custom';
  };
  const toggle = (label, key, after) => check(label, settings[key], value => { save(key, value); after?.(); });

  const columns = range($t('Столбцов'), 'columns', 1, 14, 1, String);
  const rows = range($t('Рядов без прокрутки'), 'rows', 1, 10, 1, String);
  const scale = range($t('Величина плиток'), 'scale', 0.3, 1, 0.05, value => `${Math.round(value * 100)}%`);
  const fill = toggle($t('Растянуть на весь экран'), 'fill', () => showGrid());
  const showGrid = () => {
    for (const [row, key] of [[columns, 'columns'], [rows, 'rows'], [scale, 'scale']]) {
      const input = row.querySelector('input');
      input.value = settings[key];
      row.querySelector('output').textContent = key === 'scale' ? `${Math.round(settings.scale * 100)}%` : settings[key];
    }
    fill.querySelector('input').checked = settings.fill;
    scale.hidden = settings.fill;
  };
  const presets = el('div', {class: 'presets', role: 'group', 'aria-label': $t('Готовые сетки')}, ...PRESETS.map(([name, values]) =>
    el('button', {type: 'button', class: 'variant preset', onclick: () => {
      Object.assign(settings, values);
      settingsStore.save('ntp', values);
      showGrid();
    }}, el('span', {class: `sketch${values.fill ? ' full' : ''}`, style: {'--c': values.columns, '--l': values.rows}, 'aria-hidden': 'true'}), name)));

  body.append(el('div', {class: 'stackform'},
      el('h3', {}, $t('Сетка')),
      presets,
      columns, rows, scale, fill,
      el('p', {class: 'hint'}, $t('Плитки всегда остаются на своих местах. Когда вы меняете размер окна, меняется только их величина.')),
      el('h3', {}, $t('Плитки')),
      select($t('Форма'), [[2, $t('Широкая')], [1.6, $t('Обычная')], [1.3, $t('Высокая')], [1, $t('Квадрат')]], settings.aspect, value => save('aspect', +value)),
      range($t('Отступы'), 'gap', 4, 40, 2, value => `${value} px`),
      range($t('Скругление'), 'radius', 0, 32, 2, value => `${value} px`),
      toggle($t('Подписи под плитками'), 'captions'),
      toggle($t('Метки закреплённых'), 'pinMarks'),
      toggle($t('Плитка «Добавить»'), 'addTile'),
      toggle($t('Открывать сайты в новой вкладке'), 'newTab'),
      toggle($t('Уточнять оформление при посещении'), 'learn'),
      el('p', {class: 'hint'}, $t('Когда вы открываете сайт с плитки, браузер берёт логотип и цвета из шапки страницы. Данные остаются на компьютере.')),
      el('h3', {}, $t('Фон')),
      select($t('Вид'), [['theme', $t('Рисунок Velum')], ['color', $t('Цвет')], ['image', $t('Своё изображение')]], settings.background.type, value => { saveBackground({type: value}); showBackground(); }),
      shuffle, when, scenes, color, photo,
      colors,
      el('h3', {}, $t('Яркость')),
      tones,
      el('p', {class: 'hint'}, $t('Рисунок, цвет и яркость сочетаются как угодно. Яркость сама не меняется.')),
      el('h3', {}, $t('Дополнительно')),
      toggle($t('Строка поиска'), 'search', showSearch), engine, custom,
      toggle($t('Часы'), 'clock')));
  showBackground();
  showLooks();
  showSearch();
  showGrid();
}
