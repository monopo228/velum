// Service worker side of media/: helps content scripts, which cannot reach other
// sites, and owns the picture downloads. Video goes through media/index.html.
import {handle} from '../shared/messages.js';
import {loadPicture, savePicture} from './picture.js';

export function init() {
  // While the window is open it tells everything itself.
  chrome.velaPrivate?.onMediaProgress?.addListener(async task => {
    if (task.state !== 'done') return;
    const windows = await chrome.runtime.getContexts({documentUrls: [chrome.runtime.getURL('media/index.html')]});
    if (!windows.length) chrome.velaPrivate.announceMedia(task.id);
  });
  handle('media', {
    async menu({x, y}, {tab, frameId}) {
      const target = {tabId: tab.id, frameIds: [frameId]};
      await chrome.scripting.executeScript({target, files: ['shared/t.js', 'shared/glass.js', 'media/page.js']});
      await chrome.scripting.executeScript({target, func: (px, py) => globalThis.velaMedia.menu(px, py), args: [x, y]});
    },
    // Without cookies: a page must not learn more than anybody could.
    async png({url}, {tab, url: page}) {
      if (!tab || isPrivate(url) && !isPrivate(page)) throw new Error('not allowed');
      const {blob} = await loadPicture([url], {credentials: 'omit', convert: true});
      return new Uint8Array(await blob.arrayBuffer()).toBase64();
    },
    async save({picture, title}, {url: page}) {
      const urls = [picture.url, picture.small].filter(url => /^(https?:|data:image\/)/.test(url));
      if (!urls.length || (isPrivate(urls[0]) && !isPrivate(page))) throw new Error('not allowed');
      await savePicture(urls, title);
    },
    async open({url}, {tab}) {
      if (/^https?:/.test(url)) await chrome.tabs.create({url, openerTabId: tab?.id, index: tab ? tab.index + 1 : undefined});
    },
  });
}

function isPrivate(address) {
  try {
    const {hostname, protocol} = new URL(address);
    return /^https?:$/.test(protocol) && /^(localhost|127\.|10\.|192\.168\.|169\.254\.|0\.|172\.(1[6-9]|2\d|3[01])\.|\[)|\.(local|lan|internal|home|localhost)$/i.test(hostname);
  } catch {
    return true;
  }
}
