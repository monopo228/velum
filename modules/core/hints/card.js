// The card in the corner of the start page: one for every start of the browser.
import '../shared/t.js';
import {el} from '../ntp/tile.js';
import {address} from '../shared/links.js';
import * as settings from '../shared/settings.js';
import {browsers} from '../import/import.js';
import {after, choose} from './choose.js';
import {TIPS} from './tips.js';

const KEY = 'hints.state', SHOWN = 'hints.shown';
// Before 0.8.0 there were no tips, so nothing was remembered.
const BEFORE_TIPS = '0.7.2';

const link = ([text, page], main) => el('a', {class: main ? 'main' : '', href: address(page)}, text);
const content = card => {
  if (card.kind === 'import') {
    const names = card.browsers.map(each => each.name);
    return [$t('Перенести ваши данные?'), [el('p', {}, $t`На компьютере есть ${names.join(', ')}. Закладки, история и плитки переносятся одной кнопкой, для паролей есть пошаговая подсказка.`)],
      [$t('Перенести'), `import/index.html?from=${card.browsers[0].browser}`]];
  }
  if (card.kind === 'news') {
    return [$t`Новое в Velum ${card.version}`, [el('ul', {}, ...card.tips.map(tip =>
        el('li', {}, el('b', {}, tip.title), ' ', tip.text, ...(tip.link ? [' ', link(tip.link)] : []))))]];
  }
  return [card.tip.title, [el('p', {}, card.tip.text)], card.tip.link];
};

function show(card, close, off) {
  const [title, body, action] = content(card);
  const box = el('aside', {class: 'hint-card', 'aria-label': title},
      el('header', {}, el('h2', {}, title), el('button', {type: 'button', class: 'round close', 'aria-label': $t('Закрыть'), title: $t('Закрыть'), onclick: () => finish()}, '✕')),
      ...body,
      el('footer', {}, ...(action ? [link(action, true)] : []),
         el('button', {type: 'button', class: 'later', onclick: () => finish(card.kind !== 'import' && off)}, card.kind === 'import' ? $t('Не нужно') : $t('Больше не показывать'))));
  const finish = also => { box.remove(); close(); if (also) also(); };
  // A followed link has done its work.
  box.addEventListener('click', event => { if (event.target.closest('a')) close(); });
  document.body.append(box);
}

export async function start(hasTiles) {
  if (document.querySelector('.hint-card')) return;
  const {enabled} = await settings.load('hints', {enabled: true});
  const info = await chrome.velaPrivate?.getUpdateState?.();
  if (!enabled || !info?.version) return;
  await navigator.locks.request(SHOWN, async () => {
    if ((await chrome.storage.session.get(SHOWN))[SHOWN]) return;
    let {[KEY]: state} = await chrome.storage.local.get(KEY);
    if (!state) {
      state = {version: hasTiles ? BEFORE_TIPS : info.version, seen: [], offered: false};
      await chrome.storage.local.set({[KEY]: state});
    }
    const card = choose(state, info.version, TIPS, {browsers: state.offered ? [] : await browsers().catch(() => [])});
    if (!card) return;
    // Another tab must not bring the next one at once.
    await chrome.storage.session.set({[SHOWN]: true});
    show(card, () => chrome.storage.local.set({[KEY]: after(state, card, info.version)}), () => settings.save('hints', {enabled: false}));
  });
}
