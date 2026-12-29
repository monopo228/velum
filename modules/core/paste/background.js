// Force paste: context menu entry and keyboard command. The work happens in
// content.js, in the frame that owns the focused field.
import '../shared/t.js';
import {handle} from '../shared/messages.js';
import {openOffscreen} from '../shared/offscreen.js';
import * as settings from '../shared/settings.js';

const MENU_ID = 'vela-force-paste';

export function init() {
  handle('paste-clipboard', {read: readClipboard});
  chrome.runtime.onInstalled.addListener(createMenu);
  chrome.runtime.onStartup.addListener(createMenu);
  settings.onChange('paste', createMenu);
  chrome.contextMenus.onClicked.addListener((info, tab) => {
    if (info.menuItemId === MENU_ID && tab?.id >= 0) {
      forcePaste(tab.id, info.frameId ?? 0);
    }
  });
  chrome.commands?.onCommand.addListener((command, tab) => {
    if (command === 'force-paste' && tab?.id >= 0) forcePaste(tab.id);
  });
}

async function createMenu() {
  const {enabled} = await settings.load('paste', {enabled: true});
  chrome.contextMenus.remove(MENU_ID, () => {
    void chrome.runtime.lastError;  // Absent on first run.
    if (!enabled) return;
    chrome.contextMenus.create({
      id: MENU_ID, title: $t('Вставить принудительно'), contexts: ['editable'],
    });
  });
}

function forcePaste(tabId, frameId) {
  const options = frameId === undefined ? {} : {frameId};
  chrome.tabs.sendMessage(tabId, {target: 'paste', type: 'force'}, options)
      .catch(() => {});  // Pages where content scripts cannot run.
}

// Service workers have no clipboard access; the shared offscreen document does.
async function readClipboard() {
  await openOffscreen();
  const reply = await chrome.runtime.sendMessage({target: 'paste-offscreen'});
  return reply?.text ?? '';
}
