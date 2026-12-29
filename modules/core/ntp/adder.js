// Adding a site: an address, and under it the sites the user opens anyway.
// Everything offered comes from the history and known-sites.js; nothing is
// requested from the network.
import '../shared/t.js';
import * as store from './store.js';
import {el, paintFace, viewOf} from './tile.js';
import {openDialog} from './ui.js';
import {KNOWN} from './known-sites.js';

const DAY = 24 * 3600e3;
const LIMIT = 40;

/** Sites of the history: {host, url, visits, last}, the page itself dropped. */
export function sitesOf(pages) {
  const sites = new Map();
  for (const {url, visitCount = 0, lastVisitTime = 0} of pages) {
    if (!/^https?:/.test(url)) continue;
    const {origin} = new URL(url);
    const host = store.hostName(url);
    if (!/\.[^.\d]+$/.test(host)) continue; // localhost, 127.0.0.1
    const site = sites.get(host) ?? {host, url: `${origin}/`, visits: 0, last: 0};
    site.visits += visitCount;
    if (lastVisitTime > site.last) Object.assign(site, {last: lastVisitTime, url: `${origin}/`});
    sites.set(host, site);
  }
  return [...sites.values()];
}

/** What the two tabs show. `taken`: addresses that have a tile already. */
export function suggest(pages, taken) {
  const known = KNOWN.map(([name, url, bg]) => ({name, url, bg, host: store.hostName(url)}));
  const used = new Set(taken.map(url => store.hostName(url)));
  // Several services may share a host, and then only the address tells them apart.
  const addresses = new Set(taken);
  const whole = site => new URL(site.url).pathname === '/';
  const free = site => !addresses.has(site.url) && !(whole(site) && used.has(site.host));
  const own = sitesOf(pages).filter(free).map(site => ({...site, visited: true, name: known.find(each => whole(each) && each.host === site.host)?.name ?? site.host}));
  const often = own.filter(site => site.visits > 2).sort((a, b) => b.visits - a.visits).slice(0, 16);
  const shown = new Set(often.map(site => site.host));
  return {
    popular: [...often, ...known.filter(site => free(site) && !(whole(site) && shown.has(site.host)))],
    recent: own.sort((a, b) => b.last - a.last).slice(0, LIMIT),
  };
}

const favicon = url => `/_favicon/?pageUrl=${encodeURIComponent(url)}&size=64`;

/** A quick look for the row. The tile itself gets a real one after adding. */
const faceOf = site => viewOf({}, {type: 'site', url: site.url, custom: {}, pinned: false, auto: {
  name: site.name, showName: true, bg: site.bg ?? '#ffffff', logo: site.visited ? favicon(site.url) : null, ratio: 1, scale: site.visited ? 0.8 : 1,
}});

export async function open(parent, items, announce) {
  const {dialog, body, heading, close} = openDialog($t('Новый сайт'), {className: 'adder'});
  heading.parentElement.classList.add('sr');

  const url = el('input', {type: 'text', name: 'url', placeholder: $t('Введите адрес сайта'), 'aria-label': $t('Адрес сайта'), autocomplete: 'off', spellcheck: 'false', inputmode: 'url'});
  const name = el('input', {type: 'text', name: 'name', placeholder: $t('Подпись: определится сама'), 'aria-label': $t('Подпись'), autocomplete: 'off', maxlength: '60', hidden: true});
  const caption = el('button', {type: 'button', class: 'plain', onclick: () => { caption.hidden = true; name.hidden = false; name.focus(); }}, $t('Добавить подпись'));
  const error = el('p', {class: 'error', role: 'alert'});
  const row = el('div', {class: 'offers', role: 'group'});
  const arrow = (label, side) => el('button', {type: 'button', class: `round arrow ${side}`, 'aria-label': label, title: label,
    onclick: () => row.scrollBy({left: (side === 'next' ? 0.8 : -0.8) * row.clientWidth, behavior: 'smooth'})}, side === 'next' ? '›' : '‹');
  const back = arrow($t('Предыдущие сайты'), 'back');
  const next = arrow($t('Следующие сайты'), 'next');
  const syncArrows = () => {
    back.hidden = row.scrollLeft < 2;
    next.hidden = row.scrollLeft + row.clientWidth > row.scrollWidth - 2;
  };
  row.addEventListener('scroll', syncArrows);
  row.addEventListener('wheel', event => {
    if (event.shiftKey || !event.deltaY) return;
    event.preventDefault();
    row.scrollLeft += event.deltaY;
  }, {passive: false});

  const tabs = [['popular', $t('Популярные')], ['recent', $t('Недавно посещённые')]].map(([id, label]) =>
    el('button', {type: 'button', class: 'plain tab', role: 'tab', 'data-tab': id, onclick: () => show(id)}, label));

  body.append(el('form', {novalidate: true, onsubmit: async event => {
    event.preventDefault();
    if (!url.value.trim()) return close();
    const address = store.normalizeUrl(url.value);
    if (!address) {
      error.textContent = $t('Проверьте адрес: например, example.com');
      url.focus();
      return;
    }
    close();
    await store.add({url: address, name: name.value.trim(), parent});
    announce($t('Сайт добавлен'));
  }}, el('div', {class: 'address'}, url, caption, name, el('button', {type: 'button', class: 'round', 'aria-label': $t('Закрыть'), title: $t('Закрыть'), onclick: close}, '✕')),
  error, el('div', {class: 'tabs', role: 'tablist'}, ...tabs), el('div', {class: 'strip'}, back, row, next),
  el('footer', {}, el('button', {type: 'submit', class: 'primary'}, $t('Готово')))));
  url.focus();

  const pages = await chrome.history.search({text: '', startTime: Date.now() - 90 * DAY, maxResults: 5000});
  const lists = suggest(pages, Object.values(items).filter(item => !item.deleted && item.type === 'site').map(item => item.url));
  const added = new Map();

  const offer = site => {
    const box = el('span', {class: 'box'});
    paintFace(box, faceOf(site), id => id);
    const button = el('button', {type: 'button', class: 'offer', title: site.host, 'aria-label': site.name, 'aria-pressed': String(added.has(site.url)), onclick: async () => {
      button.disabled = true;
      if (added.has(site.url)) {
        await store.remove(added.get(site.url));
        added.delete(site.url);
      } else {
        added.set(site.url, (await store.add({url: site.url, parent})).id);
        announce($t`Сайт ${site.name} добавлен`);
      }
      button.disabled = false;
      button.setAttribute('aria-pressed', String(added.has(site.url)));
      button.focus();
    }}, box);
    return button;
  };
  function show(id) {
    for (const tab of tabs) tab.setAttribute('aria-selected', String(tab.dataset.tab === id));
    row.replaceChildren(...lists[id].map(offer));
    if (!lists[id].length) row.append(el('p', {class: 'hint'}, $t('Здесь появятся сайты, которые вы откроете.')));
    row.scrollLeft = 0;
    syncArrows();
  }
  if (dialog.open) show('popular');
}
