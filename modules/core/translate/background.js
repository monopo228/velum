// Translation: requests from the native menu, the panel and the page translator.
import '../shared/t.js';
import {handle} from '../shared/messages.js';
import * as settings from '../shared/settings.js';
import {DEFAULTS, SECRETS} from './defaults.js';
import {detect} from '../speech/langdetect.js';
import {openOffscreen} from '../shared/offscreen.js';
import {fetchPicture} from '../qr/background.js';
import {LANGUAGES, family, isGuess, languageInText} from './languages.js';
import {byId} from './providers/index.js';
import {Service} from './service.js';

const LINE_LENGTH = 120;
const DEBOUNCE_MS = 80;
const MENU = [
  {id: 'vela-translate-selection', title: $t('Перевести выделенное'), contexts: ['selection']},
  {id: 'vela-translate-page', title: $t('Перевести страницу'), contexts: ['page']},
  {id: 'vela-translate-picture', title: $t('Перевести текст на картинке'), contexts: ['image']},
  {id: 'vela-subtitles', title: $t('Субтитры с переводом'), type: 'checkbox', contexts: ['video']},
  {id: 'vela-subtitles-youtube', title: $t('Субтитры с переводом'), type: 'checkbox', contexts: ['page'],
    documentUrlPatterns: ['*://*.youtube.com/watch*', '*://*.youtube.com/shorts/*']},
];

async function config() {
  const [options, stored] = await Promise.all([
    settings.load('translate', DEFAULTS), chrome.storage.local.get(SECRETS)]);
  return {...options, keys: stored[SECRETS] ?? {}};
}
export const service = new Service({byId, config});

export function init() {
  handle('translate', {
    translate: ({text, from, to}) => service.translate({text, from, to: known(to)}),
    quick: message => quick(message),
    word: message => word(message),
    picture: message => picture(message),
    always: ({lang, on}) => setAlways(lang, on),
    blocks: async ({blocks, to}) => service.translateBlocks({blocks, to: known(to) ?? (await config()).target}),
    openPanel: ({tabId, ...message}, sender) => openPanel(tabId ?? sender.tab?.id, message),
    page: ({tabId, to}, sender) => translatePage(tabId ?? sender.tab?.id, to),
    options: async () => {
      const {target, secondary, provider} = await config();
      return {target, secondary, provider, languages: LANGUAGES};
    },
    setTarget: ({to}) => settings.save('translate', {target: known(to) ?? DEFAULTS.target}),
    openSettings: () => chrome.tabs.create({url: 'chrome://settings/languages?vela=translate'}).then(() => null),
  });
  // The native menu shows the translation itself; other browsers get an item.
  const native = globalThis.chrome.velaPrivate;
  native?.onTranslationRequested.addListener(async (requestId, text) => {
    try {
      const result = await quick({text});
      native.setTranslation(requestId, result.text, true,
        isGuess(result.from, text) ? $t('Перевод') : $t`Перевод: ${languageInText(result.from)} → ${languageInText(result.to)}`);
    } catch (error) {
      if (error.name !== 'AbortError') native.setTranslation(requestId, $t('Перевод не получен'), false);
    }
  });
  native?.onPageTranslationRequested.addListener(tabId => {
    translatePage(tabId).catch(error => console.warn('page translation:', error.message));
  });
  native?.onTranslationSelected.addListener(async (text, language) => {
    const [tab] = await chrome.tabs.query({active: true, lastFocusedWindow: true});
    openPanel(tab?.id, {text, to: known(language)});
  });
  settings.onChange('translate', () => { service.clear(); registerScripts(); showSubtitlesState(); });
  registerScripts();
  chrome.tabs.onUpdated.addListener((tabId, change) => {
    if (change.status === 'complete') translateByItself(tabId).catch(() => {});
  });
  for (const item of native ? MENU.filter(({id}) => id !== 'vela-translate-selection') : MENU) {
    chrome.contextMenus.create(item, () => void chrome.runtime.lastError);  // Exists after a restart.
  }
  showSubtitlesState();
  chrome.contextMenus.onClicked.addListener((info, tab) => {
    if (info.menuItemId === 'vela-translate-selection') openPanel(tab?.id, {text: info.selectionText});
    if (info.menuItemId === 'vela-translate-page') translatePage(tab?.id).catch(() => {});
    if (info.menuItemId === 'vela-translate-picture') translatePicture(tab.id, info).catch(error => console.warn('[vela] picture', error));
    if (info.menuItemId.startsWith?.('vela-subtitles')) setSubtitles(info.checked, tab.id).catch(error => console.warn('[vela] subtitles', error));
  });
}

const known = lang => lang in LANGUAGES ? lang : undefined;

// One line for the native context menu. Only the newest request matters: when
// the selection changes, the previous one is dropped before it is sent.
let newest;
export async function quick({text, from, to}) {
  newest?.abort();
  const {signal} = newest = new AbortController();
  await new Promise(resolve => setTimeout(resolve, DEBOUNCE_MS));
  signal.throwIfAborted();
  const result = await service.translate({text, from, to: known(to), signal});
  const flat = result.text.replace(/\s+/g, ' ').trim();
  const short = flat.length <= LINE_LENGTH;
  return {...result, complete: short && !/\n/.test(result.text),
    line: short ? flat : `${flat.slice(0, LINE_LENGTH - 1).replace(/\s+\S*$/, '')}…`};
}

export async function openPanel(tabId, {text, to}) {
  if (!text?.trim()) throw new Error($t('Нет выделенного текста'));
  const message = {target: 'translate-ui', type: 'panel', text, to};
  try {
    await chrome.scripting.executeScript({target: {tabId}, files: ['shared/t.js', 'shared/glass.js', 'translate/panel.js']});
    await chrome.tabs.sendMessage(tabId, message, {frameId: 0});
  } catch {
    // Built-in pages and the PDF viewer: the same panel in its own window.
    await chrome.storage.session.set({'translate.panel': {text, to}});
    await chrome.windows.create({url: chrome.runtime.getURL('translate/panel.html'),
      type: 'popup', width: 480, height: 420});
  }
  return null;
}

// A word under the pointer; the text around it tells its language.
async function word({text, around}) {
  const {target, secondary} = await config();
  const from = detect(around ?? text);
  const to = from && family(from) === family(target) ? secondary : target;
  return service.translate({text, to, from: from && from !== to ? from : 'auto'});
}

// ---------- hover and subtitles: scripts that run only while they are on ----------

let registering = Promise.resolve();
function registerScripts() {
  registering = registering.then(async () => {
    const {hover, subtitles} = await config();
    for (const [id, on, extra] of [['hover', hover, {matchOriginAsFallback: true}], ['subtitles', subtitles, {}]]) {
      const script = {id: `vela-${id}`, js: ['shared/glass.js', `translate/${id}.js`], matches: ['<all_urls>'], allFrames: true,
        runAt: 'document_idle', persistAcrossSessions: true, ...extra};
      const present = (await chrome.scripting.getRegisteredContentScripts({ids: [script.id]})).length > 0;
      if (on) await (present ? chrome.scripting.updateContentScripts([script]) : chrome.scripting.registerContentScripts([script]));
      else if (present) await chrome.scripting.unregisterContentScripts({ids: [script.id]});
    }
  }).catch(error => console.error('[vela] translate scripts', error));
}
async function showSubtitlesState() {
  const {subtitles} = await config();
  for (const id of ['vela-subtitles', 'vela-subtitles-youtube']) {
    chrome.contextMenus.update(id, {checked: subtitles}, () => void chrome.runtime.lastError);
  }
}
async function setSubtitles(on, tabId) {
  await settings.save('translate', {subtitles: on});
  if (!on) return;
  await chrome.scripting.executeScript({target: {tabId, allFrames: true}, files: ['shared/t.js', 'translate/subtitles.js']});
  await chrome.scripting.executeScript({target: {tabId, allFrames: true}, func: () => globalThis.velaSubtitles.start()});
}

// ---------- pictures ----------

async function translatePicture(tabId, {srcUrl, frameId = 0}) {
  const target = {tabId, frameIds: [frameId]};
  await chrome.scripting.executeScript({target, files: ['shared/t.js', 'images/picture.js']});
  await chrome.scripting.executeScript({target, func: url => { globalThis.velaPicture.start(url); }, args: [srcUrl]});
}
async function picture({pixels, url}) {
  if (!pixels) {
    const bytes = new Uint8Array(await (await fetchPicture(url)).arrayBuffer());
    pixels = bytes.toBase64();
  }
  await openOffscreen();
  const reply = await chrome.runtime.sendMessage({target: 'speech-offscreen', type: 'recognize', pixels});
  if (!reply?.ok) throw new Error(reply?.error ?? $t('Распознавание не запустилось'));
  const {parts, ...size} = reply.result;
  const {target} = await config();
  const texts = await service.translateBlocks({blocks: parts.map(({text}) => [text]), to: target});
  return {...size, parts: parts.map((part, i) => ({...part, translated: texts[i]?.[0]})).filter(part => part.translated && part.translated !== part.text)};
}

// ---------- pages ----------

async function setAlways(lang, on) {
  const {always} = await config();
  const code = family(lang);
  await settings.save('translate', {always: on ? [...new Set([...always, code])] : always.filter(each => each !== code)});
  return null;
}
// -> 'sr', 'en'...; '' when there is too little text.
async function pageLanguage(tabId) {
  const reported = await chrome.tabs.detectLanguage(tabId).catch(() => 'und');
  if (reported && reported !== 'und') return family(reported);
  const [{result}] = await chrome.scripting.executeScript({target: {tabId},
    func: () => [document.documentElement.lang, document.body?.innerText.slice(0, 4000) ?? '']}).catch(() => [{}]);
  return result && result[1].length > 40 ? family(detect(result[1], result[0])) : '';
}
async function translateByItself(tabId) {
  const {always, never, target} = await config();
  if (!always.length) return;
  const {url, incognito} = await chrome.tabs.get(tabId);
  if (incognito || !/^https?:/.test(url) || never.includes(new URL(url).hostname.replace(/^www\./, ''))) return;
  const lang = await pageLanguage(tabId);
  if (always.includes(lang) && lang !== family(target)) await translatePage(tabId, undefined, true);
}

// keep: translate, but do not turn an existing translation back.
export async function translatePage(tabId, to, keep = false) {
  const {target, always} = await config();
  const page = await pageLanguage(tabId);
  const source = !page || page === family(target) ? null :
    {code: page, name: languageInText(page), always: always.includes(page)};
  await chrome.scripting.executeScript({target: {tabId, allFrames: true}, files: ['shared/t.js', 'shared/glass.js', 'translate/page.js']});
  const [{result}] = await chrome.scripting.executeScript({target: {tabId, allFrames: true},
    func: (...values) => globalThis.velaPage.toggle(...values), args: [known(to) ?? target, source, keep]});
  globalThis.chrome.velaPrivate?.setPageTranslated(tabId, result === 'translated');
  return result;
}
