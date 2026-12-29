// Chromium allows one offscreen document per extension, so all modules share
// this one: neural speech plays in it and forced paste reads the clipboard.
// Never call chrome.offscreen.closeDocument(): the page closes itself when idle.
import './t.js';
const PAGE = 'speech/offscreen.html';

let opening;
export function openOffscreen() {
  opening ??= (async () => {
    const found = await chrome.runtime.getContexts({contextTypes: ['OFFSCREEN_DOCUMENT']});
    if (found.length) return;
    await chrome.offscreen.createDocument({
      url: `${PAGE}#${$t.language}`, reasons: ['WORKERS', 'AUDIO_PLAYBACK', 'CLIPBOARD'],
      justification: 'Озвучивание текста и вставка по команде пользователя',
    });
  })().finally(() => { opening = undefined; });
  return opening;
}
