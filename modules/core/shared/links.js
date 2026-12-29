// A page may not follow links to chrome:, but tabs.update may.
document.addEventListener('click', event => {
  const link = event.target.closest('a[href^="chrome:"]');
  if (!link || event.ctrlKey || event.shiftKey) return;
  event.preventDefault();
  chrome.tabs.update({url: link.href});
});

/** Address of a page of the extension or of the browser. */
export const address = page => page.startsWith('chrome:') ? page : `../${page}`;
