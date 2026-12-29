// The quick access button is native. On the first run it gets Google's icon.
import {PRESETS} from './presets.js';

export function init() {
  chrome.runtime.onInstalled.addListener(async () => {
    const api = chrome.velaPrivate;
    const {url, iconUrl} = await api?.getQuickButton() ?? {};
    const {google} = PRESETS;
    if (url !== google.url || iconUrl) return;
    const bytes = await (await fetch(chrome.runtime.getURL('quick/google.png'))).bytes();
    await api.setQuickButton({url, title: google.title, png: bytes.toBase64()});
  });
}
