// Opens documents in the viewer instead of downloading them.
//
// Interception is declarative: rules look at the response headers of top-level
// GET navigations and redirect documents to viewer/index.html?src=<address>.
// Out of reach for an extension, by design or by platform:
//  - POST results: the request cannot be repeated, so they stay downloads;
//  - "Content-Disposition: attachment": the site asked for a download;
//  - one-time links: the viewer has to request the address a second time;
//  - frames, <embed> and <object>: only top-level navigations are redirected.
// The first and third need a native hook that hands over the response body.
import '../shared/t.js';
import {FORMATS, mergeSettings} from './types.js';
import {load, onChange} from '../shared/settings.js';
import {handle} from '../shared/messages.js';

const PAGE = 'viewer/index.html';
const BASE = 41000, NATIVE = 41900;  // Rule ids of this module: 41000-41999.
const GENERIC = ['application/octet-stream*', 'binary/octet-stream*', 'application/download*', 'application/x-download*', 'application/force-download*'];

export function buildRules(settings, page, {web = true} = {}) {
  const rules = [], redirect = {type: 'redirect', redirect: {regexSubstitution: `${page}?src=\\0`}};
  let id = BASE;
  const add = (regexFilter, extra, isWeb = true) => {
    id++;
    if (isWeb && !web) return;
    rules.push({id, priority: 1, action: redirect, condition: {regexFilter, isUrlFilterCaseSensitive: false, resourceTypes: ['main_frame'], ...extra}});
  };
  const headers = values => ({requestMethods: ['get'], responseHeaders: [{header: 'content-type', values}],
    excludedResponseHeaders: [{header: 'content-disposition', values: ['attachment*']}]});
  for (const [type, f] of Object.entries(FORMATS)) {
    if (!settings.types[type]) { id += 3; continue; }
    const ext = `\\.(${f.ext.join('|')})`;
    add('^https?://.*', headers(f.mime.map(m => `${m}*`)));
    // Servers without a MIME table send documents as binary or plain text.
    const vague = type === 'md' || type === 'csv' ? [...GENERIC, 'text/plain*'] : [...GENERIC, 'application/zip*'];
    add(`^https?://[^?#]*${ext}([?#].*)?$`, headers(type === 'txt' ? GENERIC : vague));
    add(`^file:///[^?#]*${ext}([?#].*)?$`, {}, false);
  }
  return rules;
}

let queue = Promise.resolve();
const sync = () => queue = queue.then(async () => {
  const settings = mergeSettings(await load('viewer', {}));
  // Without this manifest entry Chromium blocks redirects from the web to the
  // viewer, and every document link would end on an error page.
  const web = (chrome.runtime.getManifest().web_accessible_resources ?? []).some(r => r.resources.some(x => x === PAGE || x === 'viewer/*'));
  const old = (await chrome.declarativeNetRequest.getDynamicRules()).filter(r => r.id >= BASE && r.id < BASE + 1000).map(r => r.id);
  await chrome.declarativeNetRequest.updateDynamicRules({removeRuleIds: old, addRules: buildRules(settings, chrome.runtime.getURL(PAGE), {web})});
}).catch(e => console.error('[viewer] rules', e.message));

export const viewerUrl = src => `${chrome.runtime.getURL(PAGE)}?src=${encodeURIComponent(src)}`;

function menus() {
  const add = item => chrome.contextMenus.create(item, () => void chrome.runtime.lastError);
  const ext = Object.values(FORMATS).flatMap(f => f.ext);
  add({id: 'viewer.link', title: $t('Открыть документ в просмотрщике'), contexts: ['link'],
    targetUrlPatterns: ext.flatMap(e => [`*://*/*.${e}`, `*://*/*.${e}?*`])});
  add({id: 'viewer.image', title: $t('Распознать текст на изображении'), contexts: ['image'], targetUrlPatterns: ['http://*/*', 'https://*/*', 'file:///*']});
}

export function init() {
  chrome.runtime.onInstalled.addListener(() => { menus(); sync(); });
  chrome.runtime.onStartup.addListener(() => { menus(); sync(); });
  onChange('viewer', sync);
  chrome.contextMenus.onClicked.addListener((info, tab) => {
    const src = {'viewer.link': info.linkUrl, 'viewer.image': info.srcUrl}[info.menuItemId];
    if (src) chrome.tabs.create({url: viewerUrl(src), index: tab ? tab.index + 1 : undefined, openerTabId: tab?.id > 0 ? tab.id : undefined});
  });
  handle('viewer', {
    // Shows the original in Chromium's own PDF viewer, in this tab only.
    async native({url}, {tab}) {
      if (!tab || !/^(https?|file):/.test(url)) throw new Error('bad request');
      const rule = {id: NATIVE + tab.id % 100, priority: 2, action: {type: 'allow'}, condition: {tabIds: [tab.id], resourceTypes: ['main_frame']}};
      await chrome.declarativeNetRequest.updateSessionRules({removeRuleIds: [rule.id], addRules: [rule]});
      await chrome.tabs.update(tab.id, {url});
      setTimeout(() => chrome.declarativeNetRequest.updateSessionRules({removeRuleIds: [rule.id]}), 15000);
    },
  });
}
