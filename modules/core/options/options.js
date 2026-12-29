import '../shared/t.js';
import '../shared/links.js';
import * as settings from '../shared/settings.js';

for (const [feature, key] of [['paste', 'enabled'], ['media', 'menu']]) {
  const box = document.getElementById(feature);
  box.checked = (await settings.load(feature, {[key]: true}))[key];
  box.addEventListener('change', () => settings.save(feature, {[key]: box.checked}));
}

if (!/^ru\b/.test($t.language)) document.querySelector('a[href$="terms.txt"]').href = '../legal/terms.en.txt';

