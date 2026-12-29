// Tile editor. Works on a draft; the store changes only on "Save".
import * as store from './store.js';
import {assetUrl} from './assets.js';
import {el, paintFace, viewOf} from './tile.js';
import {check, field, openDialog, pickFile} from './ui.js';

const BASIC = ['#ffffff', '#17181c', '#2459d3', '#0f7f74', '#2e7d43', '#c2321c', '#8a3ffc', '#f2b705'];

export function open(item, onClose) {
  if (!item) return;
  const folder = item.type === 'folder';
  const draft = structuredClone(item);
  let lockTouched = false;
  let auto = item.auto;           // replaced by a re-detection in this dialog
  let fresh = false;
  const ui = openDialog(folder ? 'Папка' : 'Оформление плитки', {className: folder ? 'small' : '', onClose});
  const {body} = ui;

  const swatches = (label, colors, current, apply, automatic) => {
    const pick = el('input', {type: 'color', value: current() ?? '#5b6475', 'aria-label': `${label}: другой цвет`, title: 'Другой цвет',
                              oninput: event => { apply(event.target.value); sync(); }});
    const row = el('div', {class: 'swatches', role: 'group', 'aria-label': label});
    const sync = () => {
      const value = current()?.toLowerCase();
      if (value) pick.value = value;
      row.replaceChildren(...[...new Set(colors().map(color => color.toLowerCase()))].map(color => el('button', {
        type: 'button', class: 'swatch', style: {'--c': color}, 'aria-label': color, title: color, 'aria-pressed': String(color === value),
        onclick: () => { apply(color); sync(); },
      })), pick, el('button', {type: 'button', onclick: () => { apply(null); sync(); }}, automatic));
    };
    sync();
    return {row, sync};
  };
  const set = (key, value) => {
    if (value === null || value === undefined) delete draft.custom[key];
    else draft.custom[key] = value;
    repaint();
  };

  if (folder) {
    const name = el('input', {type: 'text', value: draft.custom.name ?? '', maxlength: '60', oninput: event => { draft.custom.name = event.target.value; }});
    const color = swatches('Цвет', () => BASIC, () => draft.custom.bg, value => value ? draft.custom.bg = value : delete draft.custom.bg, 'Обычный');
    function repaint() {}
    body.append(el('form', {onsubmit: async event => {
      event.preventDefault();
      draft.custom.name = draft.custom.name?.trim() || 'Папка';
      await store.update(item.id, {custom: draft.custom});
      ui.close();
    }}, field('Название', name), el('div', {class: 'field'}, el('span', {}, 'Цвет'), color.row),
    el('footer', {}, el('button', {type: 'button', onclick: ui.close}, 'Отмена'), el('button', {type: 'submit', class: 'primary'}, 'Сохранить'))));
    name.select();
    return;
  }

  // ---------- preview ----------
  const preview = el('span', {class: 'box'});
  const view = () => viewOf({}, {...draft, auto});
  function repaint() {
    paintFace(preview, view(), assetUrl);
  }
  const touched = () => {
    // A manual change freezes the look unless the user says otherwise.
    if (lockTouched) return;
    draft.locked = true;
    lock.querySelector('input').checked = true;
    syncLock();
  };
  const manual = (key, value) => { set(key, value); touched(); };

  const status = el('p', {class: 'hint', role: 'status'});
  const variants = el('div', {class: 'variants'});
  const detectButton = el('button', {type: 'button', onclick: redetect}, 'Определить заново');
  const lock = check('Зафиксировать оформление', draft.locked, value => { lockTouched = true; draft.locked = value; syncLock(); });
  const syncLock = () => { detectButton.disabled = draft.locked; detectButton.title = draft.locked ? 'Сначала снимите фиксацию' : ''; };

  async function redetect() {
    const url = store.normalizeUrl(address.value);
    if (!url) { error.textContent = 'Проверьте адрес сайта'; return; }
    detectButton.disabled = true;
    status.textContent = 'Ищу логотип и цвета…';
    try {
      const {detect} = await import('./engine/detect.js');
      const result = await detect(url, {variants: 6});
      if (!ui.dialog.isConnected) return;
      auto = result.auto;
      fresh = true;
      for (const key of ['logo', 'ratio', 'mono', 'bg', 'bgImage', 'fg', 'scale']) delete draft.custom[key];
      scale.value = 100;
      status.textContent = auto.error ? 'Сайт не ответил, плитка собрана из того, что удалось найти.' : result.variants.length ? 'Другие варианты с этого сайта:' : 'Готово.';
      variants.replaceChildren(...result.variants.map(variant => {
        const box = el('span', {class: 'box'});
        paintFace(box, viewOf({}, {...item, custom: {}, auto: {...auto, ...variant}}), assetUrl);
        return el('button', {type: 'button', class: 'variant', 'aria-label': 'Выбрать этот вариант', onclick: event => {
          auto = {...auto, ...variant};
          for (const key of ['logo', 'ratio', 'mono', 'bg', 'fg', 'showName']) delete draft.custom[key];
          for (const each of variants.children) each.setAttribute('aria-pressed', String(each === event.currentTarget));
          touched();
          refresh();
        }}, box);
      }));
      refresh();
    } catch (failure) {
      status.textContent = `Не получилось: ${failure.message}`;
    } finally {
      syncLock();
    }
  }

  // ---------- fields ----------
  const error = el('p', {class: 'error', role: 'alert'});
  const name = el('input', {type: 'text', maxlength: '60', value: draft.custom.name ?? '', placeholder: auto?.name ?? store.hostName(item.url),
                            oninput: event => set('name', event.target.value.trim() || null)});
  const address = el('input', {type: 'text', value: item.url, spellcheck: 'false', autocomplete: 'off'});
  const showName = check('Показывать название на плитке', view().showName, value => manual('showName', value));
  const scale = el('input', {type: 'range', min: '40', max: '180', step: '5', value: Math.round((draft.custom.scale ?? 1) * 100),
                             oninput: event => manual('scale', event.target.value === '100' ? null : event.target.value / 100)});
  const background = swatches('Фон', () => [...(auto?.bg ? [auto.bg] : []), ...(auto?.palette ?? []), ...BASIC].slice(0, 12),
                              () => view().bg, value => { delete draft.custom.bgImage; manual('bg', value); ink.sync(); }, 'Авто');
  const ink = swatches('Цвет знака и надписи', () => ['#ffffff', '#17181c', ...(auto?.palette ?? [])].slice(0, 7), () => view().fg, value => manual('fg', value), 'Авто');
  function refresh() {
    repaint();
    background.sync();
    ink.sync();
    showName.querySelector('input').checked = view().showName;
  }
  async function useImage(file) {
    if (!file) return;
    try {
      const {designFromImage} = await import('./engine/detect.js');
      const look = await designFromImage(file);
      Object.assign(draft.custom, {logo: look.logo, ratio: look.ratio, px: look.px ?? null, mono: look.mono, showName: false});
      if (!item.custom.bg) Object.assign(draft.custom, {bg: look.bg, fg: look.fg});
      delete draft.custom.bgImage;
      touched();
      refresh();
    } catch {
      error.textContent = 'Не удалось прочитать это изображение';
    }
  }
  preview.addEventListener('dragover', event => event.preventDefault());
  preview.addEventListener('drop', event => { event.preventDefault(); useImage(event.dataTransfer.files[0]); });
  ui.dialog.addEventListener('paste', event => {
    const file = [...event.clipboardData.files].find(each => each.type.startsWith('image/'));
    if (file) { event.preventDefault(); useImage(file); }
  });

  body.append(el('form', {novalidate: true, onsubmit: async event => {
    event.preventDefault();
    const url = store.normalizeUrl(address.value);
    if (!url) { error.textContent = 'Проверьте адрес сайта'; address.focus(); return; }
    const patch = {custom: draft.custom, locked: draft.locked, url};
    if (fresh) Object.assign(patch, {auto, autoAt: Date.now()});
    else if (url !== item.url && !draft.locked) Object.assign(patch, {auto: null, autoAt: 0});
    await store.update(item.id, patch);
    ui.close();
  }}, el('div', {class: 'editor'},
      el('div', {class: 'preview'}, preview, lock,
         el('p', {class: 'hint'}, 'Зафиксированная плитка не меняется автоматически.'), detectButton, status, variants),
      el('div', {class: 'stackform'},
         field('Название', name), showName, field('Адрес', address),
         el('div', {class: 'field'}, el('span', {}, 'Логотип'), el('div', {class: 'buttons'},
            el('button', {type: 'button', onclick: async () => useImage(await pickFile('image/*'))}, 'Загрузить…'),
            el('button', {type: 'button', onclick: () => { draft.custom.logo = null; delete draft.custom.showName; touched(); refresh(); }}, 'Без логотипа'),
            el('button', {type: 'button', onclick: () => { for (const key of ['logo', 'ratio', 'mono', 'showName']) delete draft.custom[key]; refresh(); }}, 'Авто'))),
         field('Размер логотипа', scale),
         el('div', {class: 'field'}, el('span', {}, 'Фон'), background.row, el('div', {class: 'buttons'},
            el('button', {type: 'button', onclick: async () => {
              const file = await pickFile('image/*');
              if (!file) return;
              try {
                const {storePicture} = await import('./engine/detect.js');
                manual('bgImage', (await storePicture(file, 800)).asset);
              } catch { error.textContent = 'Не удалось прочитать это изображение'; }
            }}, 'Картинка на фон…'))),
         el('div', {class: 'field'}, el('span', {}, 'Цвет знака и надписи'), ink.row),
         error)),
  el('footer', {},
     el('button', {type: 'button', onclick: () => {
       draft.custom = draft.custom.name ? {name: draft.custom.name} : {};
       draft.locked = false;
       lockTouched = true;
       lock.querySelector('input').checked = false;
       scale.value = 100;
       syncLock();
       refresh();
     }}, 'Сбросить ручные изменения'),
     el('button', {type: 'button', onclick: ui.close}, 'Отмена'), el('button', {type: 'submit', class: 'primary'}, 'Сохранить'))));
  syncLock();
  repaint();
  name.focus();
}
