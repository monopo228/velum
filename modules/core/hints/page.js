import '../shared/frame.js';
import {address} from '../shared/links.js';
import * as settings from '../shared/settings.js';
import {TIPS} from './tips.js';

const make = (tag, text) => Object.assign(document.createElement(tag), {textContent: text});
document.getElementById('tips').append(...TIPS.map(({title, text, link}) => {
  const box = document.createElement('article');
  box.append(make('h2', title), make('p', text));
  if (link) box.append(Object.assign(make('a', link[0]), {href: address(link[1])}));
  return box;
}));
const enabled = document.getElementById('enabled');
enabled.checked = (await settings.load('hints', {enabled: true})).enabled;
enabled.addEventListener('change', () => settings.save('hints', {enabled: enabled.checked}));
