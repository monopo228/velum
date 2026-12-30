// The interface in other languages than Russian.
import assert from 'node:assert/strict';
import {readdirSync, readFileSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {BUILT_IN, launch, REPO, sleep, until} from '../cdp.mjs';
import {collect, LANGUAGES, words} from '../../tools/texts.mjs';

const marks = text => (text.match(/\{\d\}|%s/g) ?? []).sort().join();
const CYRILLIC = /[А-Яа-яЁё]/;

test('every text of the extension is translated and none is left out', () => {
  const {texts, bare} = collect();
  assert.deepEqual(bare, []);
  assert.deepEqual(LANGUAGES.sort(), ['de', 'en', 'es']);
  for (const language of LANGUAGES) {
    const have = words(language);
    assert.deepEqual([...texts.keys()].filter(text => !have[text]), [], `missing in ${language}`);
    assert.deepEqual(Object.keys(have).filter(text => !texts.has(text)), [], `unused in ${language}`);
    for (const [text, translation] of Object.entries(have)) assert.equal(marks(translation), marks(text), text);
  }
});
test('every text of the native code is in the table', () => {
  const files = folder => readdirSync(folder, {withFileTypes: true, recursive: true})
      .filter(each => each.isFile() && /\.(cc|h|patch)$/.test(each.name)).map(each => `${each.parentPath}/${each.name}`);
  const joined = text => text.replace(/"\s*\+?\s*u?"/g, '');
  const table = joined(readFileSync(`${REPO}/overlay/vela/text/text.cc`, 'utf8'));
  let found = 0;
  for (const file of [...files(`${REPO}/overlay`), ...files(`${REPO}/patches`)]) {
    if (file.endsWith('text.cc') || file.endsWith('text.h')) continue;
    // A patch marks its lines; what stays Russian there is a comment or a test.
    const source = joined(readFileSync(file, 'utf8').replace(/^\+/gm, ''));
    for (const [, text] of source.matchAll(/u"((?:[^"\\\n]|\\.)*[А-Яа-яЁё](?:[^"\\\n]|\\.)*)"/g)) {
      ++found;
      assert.ok(table.includes(`{u"${text}"`), `${file}: ${text}`);
    }
  }
  assert.ok(found > 40, String(found));
});

test('every page with words loads the translator', () => {
  const core = `${REPO}/modules/core/`;
  const loads = (file, seen = new Set()) => file.endsWith('shared/t.js') || !seen.has(file) && Boolean(seen.add(file)) &&
      [...readFileSync(file, 'utf8').matchAll(/(?:from|import)\s*\(?'(\.[^']+)'/g)].some(([, next]) => loads(path.posix.join(path.posix.dirname(file), next), seen));
  for (const file of readdirSync(core, {recursive: true}).map(each => core.replaceAll('\\', '/') + each.replaceAll('\\', '/'))) {
    // options/index.html only leads to the settings.
    if (!file.endsWith('.html') || file.includes('/vendor/') || file.endsWith('/options/index.html')) continue;
    const scripts = [...readFileSync(file, 'utf8').matchAll(/<script[^>]*src="([^"]+)"/g)].map(([, src]) => path.posix.join(path.posix.dirname(file), src));
    assert.ok(!scripts.length || scripts.some(script => loads(script)), file);
  }
});

const ID = 'chrome-extension://licifohjoibdhepofcjkfeopmfemedmi';
const PAGES = {pages: 'options/pages.html', tablo: 'ntp/index.html', hints: 'hints/index.html', sync: 'sync/settings.html', translate: 'translate/settings.html',
  speech: 'speech/settings.html', import: 'import/index.html', viewer: 'viewer/index.html', documents: 'viewer/settings.html', quick: 'quick/settings.html', selection: 'selection/settings.html'};
for (const [language, title, menu] of [['en', 'What Velum can do', 'Translate page'], ['de', 'Was Velum kann', 'Seite übersetzen'], ['es', 'Qué puede hacer Velum', 'Traducir página'], ['fr', 'What Velum can do']]) {
  test(`the pages in ${language}`, {skip: !BUILT_IN}, async () => {
    const browser = await launch(`i18n-${language}`, {args: [`--lang=${language}`]});
    try {
      const hints = await browser.open(`${ID}/${PAGES.hints}`);
      assert.equal(await until(() => hints.eval('document.title'), 'title'), title);
      if (menu) assert.equal(await hints.eval(`$t('Перевести страницу')`), menu);
      assert.ok(!CYRILLIC.test(await hints.eval('chrome.runtime.getManifest().description')));
      await Promise.all(Object.entries(PAGES).map(async ([name, path]) => {
        const page = await browser.open(`${ID}/${path}`);
        await sleep(1500);
        // Names of languages in themselves and names of sites are not translated.
        const text = (await page.eval(`document.title + '\\n' + document.body.innerText + '\\n' + [...document.querySelectorAll('[title],[aria-label],[placeholder]')].map(e => [e.title, e.ariaLabel, e.placeholder].join(' ')).join('\\n')`))
            .split('\n').filter(line => CYRILLIC.test(line) && !/^(English, Deutsch|Русский$|Српски)/.test(line.trim()));
        assert.deepEqual(text, [], `${language} ${name}`);
        if (process.env.VELA_SHOTS && language !== 'fr') writeFileSync(`${process.env.VELA_SHOTS}/${language}-${name}.png`, Buffer.from((await page.cdp('Page.captureScreenshot')).data, 'base64'));
      }));
    } finally { await browser.close(); }
  });
}
