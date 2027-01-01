// QR codes: decodes what the page watcher finds. The watcher (watch.js) runs on
// every page and is tiny; the interface (ui.js) is injected after a find.
import '../shared/t.js';
import {handle} from '../shared/messages.js';
import * as settings from '../shared/settings.js';
import {decodeBlob} from './decode.js';
import {DEFAULTS} from './defaults.js';
import {safeLink} from './link.js';

const SCRIPT = {id: 'vela-qr', js: ['qr/watch.js'], matches: ['<all_urls>'], allFrames: true,
  matchOriginAsFallback: true, runAt: 'document_start', persistAcrossSessions: true};
const MENU = {id: 'vela-qr-visible', title: $t('Найти QR-код на экране'), contexts: ['page', 'image', 'video', 'link']};
const MAX_FILE = 20 * 1024 * 1024;

export function init() {
  handle('qr', {
    scan,
    visible: ({tabId}, sender) => scanVisible(tabId ?? sender.tab?.id),
    open: ({url}, sender) => openLink(url, sender.tab),
  });
  settings.onChange('qr', register);
  register();
  chrome.contextMenus.create(MENU, () => void chrome.runtime.lastError);  // Exists after a restart.
  chrome.contextMenus.onClicked.addListener((info, tab) => {
    if (info.menuItemId === MENU.id) scanVisible(tab?.id).catch(() => {});
  });
}

let registering = Promise.resolve();
function register() {
  registering = registering.then(async () => {
    const {enabled} = await settings.load('qr', DEFAULTS);
    const present = (await chrome.scripting.getRegisteredContentScripts({ids: [SCRIPT.id]})).length > 0;
    if (enabled && present) await chrome.scripting.updateContentScripts([SCRIPT]);
    else if (enabled) await chrome.scripting.registerContentScripts([SCRIPT]);
    else if (present) await chrome.scripting.unregisterContentScripts({ids: [SCRIPT.id]});
  }).catch(error => console.error('[vela] qr script', error));
}

// The watcher sends pixels when it may read them, otherwise the address of the
// picture, otherwise its place on the screen.
async function scan({pixels, url, area, playing}, sender) {
  const {enabled, video} = await settings.load('qr', DEFAULTS);
  if (!enabled || (playing && !video)) return {off: true, codes: []};
  let codes = null;
  if (pixels) {
    codes = await decodeBlob(new Blob([Uint8Array.fromBase64(pixels)]));
  } else if (url) {
    codes = await fetchPicture(url).then(blob => decodeBlob(blob)).catch(() => null);
  }
  if (!codes && area && sender.frameId === 0) codes = await decodeBlob(await capture(sender.tab), {crop: area});
  if (codes?.length) {
    await chrome.scripting.executeScript({
      target: {tabId: sender.tab.id, documentIds: [sender.documentId]}, files: ['shared/t.js', 'shared/glass.js', 'qr/ui.js']});
  }
  return {codes: withLinks(codes ?? [])};
}

const withLinks = codes => codes.map(code => ({...code, link: safeLink(code.text)}));

export async function fetchPicture(url) {
  if (!/^https?:/.test(url)) throw new Error('unsupported address');
  const response = await fetch(url, {credentials: 'omit', referrerPolicy: 'no-referrer',
    cache: 'force-cache', signal: AbortSignal.timeout(8000)});
  if (!response.ok || Number(response.headers.get('content-length')) > MAX_FILE) throw new Error('no picture');
  const blob = await response.blob();
  if (blob.size > MAX_FILE) throw new Error('too large');
  return blob;
}

// Chrome refuses more than two captures per second, so they take turns.
let captures = Promise.resolve();
function capture(tab) {
  const shot = captures.then(() => captureNow(tab));
  captures = shot.catch(() => {}).then(() => new Promise(resolve => setTimeout(resolve, 550)));
  return shot;
}

async function captureNow(tab) {
  const {active} = await chrome.tabs.get(tab.id);
  if (!active) throw new Error($t('Вкладка не видна'));
  const data = await chrome.tabs.captureVisibleTab(tab.windowId, {format: 'png'});
  return (await fetch(data)).blob();
}

async function scanVisible(tabId) {
  const codes = withLinks(await decodeBlob(await capture(await chrome.tabs.get(tabId)), {sides: [1400, 4000]}));
  await chrome.scripting.executeScript({target: {tabId}, files: ['shared/t.js', 'shared/glass.js', 'qr/ui.js']});
  await chrome.scripting.executeScript({target: {tabId},
    func: found => globalThis.velaQrUi.showScreen(found), args: [codes]});
  return {codes};
}

async function openLink(url, tab) {
  const link = safeLink(url);
  if (!link) throw new Error($t('Открывать можно только адреса http и https'));
  await chrome.tabs.create({url: link, ...tab && {openerTabId: tab.id, index: tab.index + 1, windowId: tab.windowId}});
  return null;
}
