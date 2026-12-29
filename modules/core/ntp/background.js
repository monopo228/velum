// Watches for visits to sites whose tile could look better and takes the logo
// from the open page. ntp/main.js lists such sites in "ntp.wanted"; when the
// list is empty nothing else happens.
import {collect} from './live.js';

// Sites like to send visitors on to a sign-in page at a neighbouring address:
// where each tab was heading a moment ago.
const heading = new Map();
const MOMENT = 8000;
const STAY = 2500;

export function init() {
  chrome.tabs.onUpdated.addListener((tabId, change, tab) => {
    if (tab.incognito || !/^https?:/.test(tab.url ?? '')) return;
    if (change.url) {
      const host = hostOf(change.url);
      const trail = (heading.get(tabId) ?? []).filter(step => Date.now() - step.at < MOMENT && related(step.host, host));
      heading.set(tabId, [...trail, {host, at: Date.now()}].slice(-6));
    }
    if (change.status !== 'complete') return;
    // A page that stays open is a destination: what follows is not a redirect.
    const now = Date.now();
    setTimeout(() => heading.set(tabId, (heading.get(tabId) ?? []).filter(step => step.at > now)), STAY);
    const hosts = new Set([hostOf(tab.url), ...(heading.get(tabId) ?? []).map(step => step.host)]);
    refine(tabId, hosts).catch(() => { /* the tab was closed or is protected */ });
  });
  chrome.tabs.onRemoved.addListener(tabId => heading.delete(tabId));
}

const hostOf = url => new URL(url).hostname.replace(/^(www|m)\./, '');

/** Whether two hosts belong to one owner: mfin.gov.rs yes, gov.rs or co.uk no. */
export function related(a, b) {
  if (a === b) return true;
  const [x, y] = [a.split('.').reverse(), b.split('.').reverse()];
  let same = 0;
  while (same < x.length && x[same] === y[same]) same++;
  return same > 2 || (same === 2 && x[1].length > 3 && !/^\d+$/.test(x[0]));
}

async function refine(tabId, hosts) {
  const {'ntp.wanted': wanted = {}} = await chrome.storage.local.get('ntp.wanted');
  const ids = Object.keys(wanted).filter(id => hosts.has(wanted[id].replace(/^m\./, '')));
  if (!ids.length) return;
  // Client-rendered headers appear after the load event.
  await new Promise(resolve => setTimeout(resolve, 1500));
  const [{result} = {}] = await chrome.scripting.executeScript({target: {tabId}, func: collect});
  if (!(result?.logos.length || result?.tableau) || JSON.stringify(result).length > 600000) return;
  await navigator.locks.request('ntp.live', async () => {
    const {'ntp.live': live = {}} = await chrome.storage.local.get('ntp.live');
    for (const id of ids) live[id] = result;
    await chrome.storage.local.set({'ntp.live': live});
  });
}
