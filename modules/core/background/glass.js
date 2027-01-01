// Tells menus and panels in pages how see-through they are, see shared/glass.js.
async function write() {
  const level = await chrome.velaPrivate?.getGlass?.() ?? 0;
  const {glass} = await chrome.storage.local.get('glass');
  if (glass !== level) await chrome.storage.local.set({glass: level});
}

export function init() {
  // The worker must be awake once in every run of the browser.
  chrome.runtime.onStartup.addListener(() => {});
  write().catch(error => console.warn('[vela] glass', error));
}
