// The picture of the start page for the public description, from an empty profile.
//   VELA_BROWSER=<chrome.exe> node tools/start_picture.mjs docs/public/start.png
import {writeFileSync} from 'node:fs';
import {launch, sleep} from '../tests/cdp.mjs';

const SITES = ['www.youtube.com', 'ru.wikipedia.org', 'github.com', 'web.telegram.org', 'habr.com', 'www.reddit.com', 'open.spotify.com', 'chatgpt.com', 'claude.ai',
  'stackoverflow.com', 'www.mozilla.org', 'news.ycombinator.com', 'www.google.com', 'vk.com', 'www.rtings.com', 'www.twitch.tv', 'store.steampowered.com', 'www.nasa.gov'];
const NTP = 'chrome-extension://licifohjoibdhepofcjkfeopmfemedmi/ntp/index.html';
const browser = await launch('picture', {args: ['--window-size=1440,960', '--lang=ru']});
try {
  const page = await browser.open(NTP);
  await page.eval(`(async () => {
    await chrome.storage.local.set({'settings.hints': {enabled: false}, 'settings.ntp': {theme: 'dark', palette: 'sea', scene: 'wave', shuffle: 'off', columns: 6, rows: 3}});
    const store = await import('./store.js');
    for (const site of ${JSON.stringify(SITES)}) await store.add({url: 'https://' + site + '/'});
  })()`);
  await sleep(45000);  // Logos and colours are looked up on the sites.
  const fresh = await browser.open(NTP);
  await sleep(1500);
  writeFileSync(process.argv[2], Buffer.from((await fresh.cdp('Page.captureScreenshot')).data, 'base64'));
} finally { await browser.close(); }
