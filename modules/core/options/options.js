// Up to 0.8 the settings of Velum were a page of their own. Tabs and bookmarks
// that still lead here go to the settings of the browser.
chrome.tabs.update({url: 'chrome://settings/'});
