import * as settings from '../shared/settings.js';

for (const [feature, key] of [['paste', 'enabled'], ['media', 'menu']]) {
  const box = document.getElementById(feature);
  box.checked = (await settings.load(feature, {[key]: true}))[key];
  box.addEventListener('change', () => settings.save(feature, {[key]: box.checked}));
}

// A page may not follow links to chrome:, but tabs.update may.
document.querySelector('nav').addEventListener('click', event => {
  const link = event.target.closest('a[href^="chrome:"]');
  if (!link || event.ctrlKey || event.shiftKey) return;
  event.preventDefault();
  chrome.tabs.update({url: link.href});
});
