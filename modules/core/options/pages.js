import '../shared/frame.js';
import * as settings from '../shared/settings.js';
import {DEFAULTS as qr} from '../qr/defaults.js';

const DEFAULTS = {qr, paste: {enabled: true}, media: {menu: true}};
for (const box of document.querySelectorAll('[data-setting]')) {
  const [feature, key] = box.dataset.setting.split('.');
  box.checked = (await settings.load(feature, DEFAULTS[feature]))[key];
  box.addEventListener('change', () => settings.save(feature, {[key]: box.checked}));
}
