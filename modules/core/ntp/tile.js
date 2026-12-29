// Turns data into tile elements. All text goes through textContent and all
// images through <img> or CSS masks; site markup never reaches this document.
import '../shared/t.js';
import {children, lookOf} from './store.js';
import {WHITE, luminance, parseColor, readableOn, toHex} from './engine/color.js';

export const el = (tag, attributes = {}, ...content) => {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) {
    if (name.startsWith('on')) node.addEventListener(name.slice(2), value);
    else if (name === 'style') for (const [k, v] of Object.entries(value)) node.style.setProperty(k, v);
    else if (value === true) node.setAttribute(name, '');
    else if (value !== false && value != null) node.setAttribute(name, value);
  }
  node.append(...content.filter(each => each != null));
  return node;
};

/** Plain description of a tile: everything needed to draw it, nothing else. */
export function viewOf(items, item, pending = false) {
  if (item.type === 'folder') {
    const inside = children(items, item.id);
    return {id: item.id, folder: true, name: item.custom.name || $t('Папка'), bg: item.custom.bg ?? null,
            pinned: item.pinned, count: inside.length, minis: inside.slice(0, 4).map(each => viewOf(items, each))};
  }
  const look = lookOf(item);
  const bg = look.bg ?? '#5b6475';
  const rgb = parseColor(bg) ?? [91, 100, 117];
  return {id: item.id, url: item.url, name: look.name || item.url, bg, bgImage: look.bgImage ?? null,
          fg: look.fg ?? toHex(readableOn(rgb)), logo: look.logo, ratio: look.ratio || 1, px: look.px ?? null, mono: Boolean(look.mono),
          scale: look.scale || 1, showName: look.showName || !look.logo, pinned: item.pinned,
          light: luminance(rgb) > 0.8, dark: luminance(rgb) < 0.02, pending: pending && !item.auto};
}

/** Fills `box` with the picture of a tile. source(assetId): url or promise. */
export function paintFace(box, view, source) {
  box.replaceChildren();
  box.style.setProperty('--bg', view.bg);
  box.style.setProperty('--fg', view.fg);
  box.classList.toggle('light', Boolean(view.light));
  box.classList.toggle('dark', Boolean(view.dark));
  box.classList.toggle('pending', Boolean(view.pending));
  const put = (id, apply) => {
    const url = source(id);
    if (typeof url === 'string') apply(url);
    else url?.then(ready => ready && apply(ready));
  };
  if (view.bgImage) {
    const image = el('img', {class: 'cover', alt: '', draggable: 'false'});
    put(view.bgImage, url => { image.src = url; });
    box.append(image);
  }
  const face = el('span', {class: 'face', style: {'--r': view.ratio, '--q': Math.sqrt(view.ratio).toFixed(3), '--s': view.scale}});
  if (view.logo) {
    // A small picture stays small and clear instead of large and blurred.
    if (view.px) face.style.setProperty('--px', `${Math.round(view.px * 1.25 / devicePixelRatio)}px`);
    const logo = view.mono ? el('span', {class: 'logo mask'}) : el('img', {class: 'logo', alt: '', draggable: 'false', decoding: 'sync'});
    put(view.logo, url => {
      if (view.mono) logo.style.setProperty('--mask', `url("${url}")`);
      else logo.src = url;
    });
    face.append(logo);
  }
  if (view.showName) {
    const length = Math.max(4, [...view.name].length);
    const longest = Math.max(4, ...view.name.split(/[\s-]+/).map(word => [...word].length));
    face.classList.add(!view.logo ? 'type' : length <= 9 && view.ratio < 1.5 ? 'lockup' : 'stack');
    face.append(el('span', {class: 'name', style: {'--n': length, '--w': longest}}, view.name));
  }
  box.append(face);
}

/** The interactive element of a tile. */
export function createTile(view, source, {captions = false, pinMarks = true} = {}) {
  const box = el('span', {class: 'box'});
  const tile = view.folder
      ? el('button', {type: 'button', class: 'tile folder', 'aria-haspopup': 'dialog', 'aria-label': $t`Папка «${view.name}», сайтов: ${view.count}`})
      : el('a', {class: 'tile', href: view.url, draggable: 'false', 'aria-label': view.name, title: view.name});
  tile.dataset.id = view.id;
  tile.append(box);
  if (view.folder) {
    if (view.bg) {
      box.style.setProperty('--bg', view.bg);
      box.style.setProperty('--fg', toHex(readableOn(parseColor(view.bg) ?? WHITE)));
      box.classList.add('tinted');
    }
    const minis = el('span', {class: 'minis'});
    for (const each of view.minis) {
      const mini = el('span', {class: 'mini box'});
      paintFace(mini, each, source);
      minis.append(mini);
    }
    box.append(minis, el('span', {class: 'label'}, view.name));
  } else {
    paintFace(box, view, source);
  }
  if (view.pinned && pinMarks) tile.append(el('span', {class: 'pin', 'aria-hidden': 'true'}));
  if (captions && !view.folder) tile.append(el('span', {class: 'caption'}, view.name));
  return el('div', {role: 'listitem', class: 'cell'}, tile);
}
