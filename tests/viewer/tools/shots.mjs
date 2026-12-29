// Visual check: node tests/viewer/tools/shots.mjs <output folder> [file...]
import {launch, serve, samples} from './cdp.mjs';
import fs from 'node:fs';
const [out, ...only] = process.argv.slice(2);
const files = only.length ? only : fs.readdirSync(samples);
const b = await launch({name: 'viewer-shots', war: true}), s = await serve();
try {
  await Promise.all(files.map(async f => {
    const p = await b.open(`${b.viewer}?src=${encodeURIComponent(s.url + f)}`);
    const state = await p.wait('document.documentElement.dataset.state?.match(/ready|error/)?.[0]').catch(e => e.message);
    await new Promise(r => setTimeout(r, 700));
    await p.shot(`${out}/${f}.png`);
    const text = await p.eval('(() => { getSelection().selectAllChildren(document.getElementById("content")); return getSelection().toString(); })()');
    console.log(`== ${f}: ${state}, ${text.length} chars`, p.errors.length ? p.errors : '');
    if (only.length) console.log(text.slice(0, 1500));
  }));
} finally { await b.close(); s.close(); }
