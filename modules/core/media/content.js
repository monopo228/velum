// A page may cancel the menu of the right button and show nothing instead. Then
// the picture under the pointer gets a small menu of ours. With Shift the usual
// menu of the browser always opens.
(() => {
  if (location.protocol === 'chrome-extension:') return;
  let enabled = true;
  chrome.storage.local.get('settings.media').then(s => { enabled = s['settings.media']?.menu ?? true; }, () => {});

  addEventListener('contextmenu', event => {
    if (!enabled || !event.isTrusted) return;
    if (event.shiftKey) {
      event.stopImmediatePropagation();
      return;
    }
    const {clientX: x, clientY: y} = event;
    const before = document.elementFromPoint(x, y);
    setTimeout(() => {
      if (!event.defaultPrevented) return;
      // The page answers with a menu of its own: it appears at the pointer.
      if ([[0, 0], [8, 8], [-8, 8], [8, -8]].some(([dx, dy]) => {
        const now = document.elementFromPoint(x + dx, y + dy);
        return now && !dx && now !== before || now && dx && before && !before.contains(now) && !now.contains(before) && overlay(now);
      })) return;
      chrome.runtime.sendMessage({target: 'media', type: 'menu', x, y}).catch(() => {});
    }, 220);
  }, true);
  const overlay = node => {
    for (let i = 0; node && i < 8; i++, node = node.parentElement) {
      if (/^(fixed|absolute)$/.test(getComputedStyle(node).position)) return true;
    }
    return false;
  };
})();
