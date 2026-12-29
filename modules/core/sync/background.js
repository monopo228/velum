// When to synchronize: soon after a change here and every quarter of an hour.
import {status, sync} from './sync.js';
import {KEY} from '../ntp/store.js';

const REGULAR = 'sync', SOON = 'sync.soon';

async function soon() {
  if ((await status()).state === 'off' || await chrome.alarms.get(SOON)) return;
  // Half a minute: several changes in a row become one.
  chrome.alarms.create(SOON, {delayInMinutes: 0.5});
}

async function arrange(state) {
  if (state === 'off') await chrome.alarms.clear(REGULAR);
  else if (!await chrome.alarms.get(REGULAR)) await chrome.alarms.create(REGULAR, {periodInMinutes: 15});
}

// The menu of the browser shows it.
const tell = state => chrome.velaPrivate?.setSyncState?.(state === 'off' ? '' : state === 'waiting' ? 'running' : state);

export function init() {
  chrome.alarms.onAlarm.addListener(({name}) => { if (name === REGULAR || name === SOON) sync(); });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes[KEY]) soon();
    // The settings have connected this device or disconnected it.
    const now = changes['sync.status']?.newValue?.state;
    if (area !== 'local' || !now) return;
    arrange(now);
    tell(now);
  });
  for (const event of ['onCreated', 'onRemoved', 'onChanged', 'onMoved']) chrome.bookmarks[event].addListener(soon);
  chrome.runtime.onStartup.addListener(async () => { const {state} = await status(); tell(state); await arrange(state); await soon(); });
  // An update of the browser has no start of its own for it.
  chrome.runtime.onInstalled.addListener(async () => tell((await status()).state));
}
