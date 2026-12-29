// The texts of the Vela Core extension and their translations.
//   node tools/texts.mjs            what is not translated and what is not used
//   node tools/texts.mjs --list     all Russian texts, as keys of modules/core/i18n
import {readdirSync, readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {fileURLToPath, pathToFileURL} from 'node:url';

const CORE = fileURLToPath(new URL('../modules/core/', import.meta.url));
const node = createRequire(pathToFileURL(`${process.env.VELA_SRC ?? 'E:/BrowserSSD/src'}/third_party/node/node_modules/`));
const RUSSIAN = /[А-Яа-яЁё]/;
// Letters, words and samples that are data and not words of the interface.
const DATA = /^(speech\/langdetect|speech\/backends\/system|translate\/translit|viewer\/ocr|shared\/)/, SAMPLES = ['Доброе утро'];

function files(folder = '') {
  return readdirSync(CORE + folder, {withFileTypes: true}).flatMap(each =>
    ['vendor', '_locales', 'i18n'].includes(each.name) ? [] : each.isDirectory() ? files(`${folder}${each.name}/`) : [folder + each.name]);
}

// {texts: Map of a text to its files, bare: [places with Russian outside $t]}
export function collect() {
  const {parse} = node('acorn');
  const html = node('parse5');
  const texts = new Map(), bare = [];
  const add = (text, file) => texts.set(text, [...texts.get(text) ?? [], file]);
  for (const file of files()) {
    const source = /\.(js|html|json)$/.test(file) ? readFileSync(CORE + file, 'utf8') : '';
    if (!RUSSIAN.test(source)) continue;
    if (file.endsWith('.json')) {
      JSON.parse(source, (_, value) => { if (typeof value === 'string' && RUSSIAN.test(value)) add(value, file); return value; });
    } else if (file.endsWith('.js')) {
      const visit = (at, parent) => {
        if (at.type === 'CallExpression' && at.callee.name === '$t' && at.arguments[0].type === 'Literal') { add(at.arguments[0].value, file); return; }
        if (at.type === 'TaggedTemplateExpression' && at.tag.name === '$t') add(at.quasi.quasis.map(q => q.value.cooked).reduce((all, part, i) => `${all}{${i}}${part}`), file);
        else if (at.type === 'Literal' && RUSSIAN.test(at.value) && typeof at.value === 'string' || at.type === 'TemplateLiteral' && parent.type !== 'TaggedTemplateExpression' && at.quasis.some(q => RUSSIAN.test(q.value.raw))) {
          if (!DATA.test(file) && !SAMPLES.includes(at.value)) bare.push(`${file}:${at.loc.start.line}`);
        }
        for (const each of Object.values(at)) for (const child of Array.isArray(each) ? each : [each]) if (child?.type) visit(child, at);
      };
      visit(parse(source, {ecmaVersion: 'latest', sourceType: 'module', locations: true}), {});
    } else {
      const visit = at => {
        if (at.nodeName === '#text' && !/^(script|style)$/.test(at.parentNode.nodeName) && RUSSIAN.test(at.value)) add(at.value.replace(/\s+/g, ' ').trim(), file);
        for (const {name, value} of at.attrs ?? []) if (['title', 'placeholder', 'aria-label', 'alt'].includes(name) && RUSSIAN.test(value)) add(value, file);
        at.childNodes?.forEach(visit);
      };
      visit(html.parse(source));
    }
  }
  return {texts, bare};
}

export const LANGUAGES = readdirSync(CORE + 'i18n').map(each => each.replace('.json', ''));
export const words = language => JSON.parse(readFileSync(`${CORE}i18n/${language}.json`, 'utf8'));

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const {texts, bare} = collect();
  if (process.argv.includes('--list')) for (const [text, where] of texts) console.log(JSON.stringify(text), process.argv.includes('--files') ? where[0] : '');
  else {
    if (bare.length) console.log('Without $t:', bare.join(', '));
    for (const language of LANGUAGES) {
      const have = words(language);
      console.log(`${language}: missing`, [...texts.keys()].filter(text => !have[text]), 'unused', Object.keys(have).filter(text => !texts.has(text)));
    }
  }
}
