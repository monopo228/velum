import '../shared/t.js';
import * as settings from '../shared/settings.js';
import {DEFAULTS} from './defaults.js';

const options = await settings.load('qr', DEFAULTS);
for (const id of Object.keys(DEFAULTS)) {
  const box = document.getElementById(id);
  box.checked = options[id];
  box.addEventListener('change', () => settings.save('qr', {[id]: box.checked}));
}
