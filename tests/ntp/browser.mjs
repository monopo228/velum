// Starts the test browser with a copy of the extension. The copy is made file
// by file: fs.cpSync crashes Node 24 on Windows when the path has Cyrillic.
import {copyFileSync, mkdirSync, readdirSync, rmSync} from 'node:fs';
import path from 'node:path';
import {BUILT_IN, launch, REPO, until} from '../cdp.mjs';

function copy(from, to) {
  mkdirSync(to, {recursive: true});
  for (const entry of readdirSync(from, {withFileTypes: true})) {
    const [a, b] = [path.join(from, entry.name), path.join(to, entry.name)];
    if (entry.isDirectory()) copy(a, b); else copyFileSync(a, b);
  }
}

export async function start(name = 'ntp', args = []) {
  const extension = `E:/BrowserSSD/profiles/${name}-ext`;
  if (!BUILT_IN) {
    rmSync(extension, {recursive: true, force: true});
    copy(path.join(REPO, 'modules/core'), extension);
  }
  const browser = await launch(name, {extension: false, args: BUILT_IN ? args : [`--load-extension=${extension}`, ...args]});
  try {
    const worker = await until(async () => (await browser.targets()).find(t => t.url.endsWith('/background/main.js')), 'service worker');
    return {...browser, base: `chrome-extension://${new URL(worker.url).host}/`};
  } catch (error) {
    await browser.close();
    throw error;
  }
}
