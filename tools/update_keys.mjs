// Keys that sign the updates.
//
//   node tools/update_keys.mjs make            makes two keys, once
//   node tools/update_keys.mjs sign FILE KEY   prints the signature of a manifest
//
// The private halves stay in E:/BrowserSSD/keys and never get into the
// repository. Whoever has one can put a program on every computer with Velum.
import {createPrivateKey, createPublicKey, generateKeyPairSync, sign} from 'node:crypto';
import {existsSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const FOLDER = process.env.VELUM_KEYS ?? 'E:/BrowserSSD/keys';
const HEADER = path.join(path.dirname(path.dirname(fileURLToPath(import.meta.url))), 'overlay/vela/updates/release.h');
// The same as in update_service.cc.
export const CONTEXT = 'velum-update-v1\n';
export const publicOf = key => createPublicKey(key).export({format: 'der', type: 'spki'}).subarray(-32).toString('base64');
export const signature = (manifest, key) => sign(null, Buffer.from(CONTEXT + manifest), createPrivateKey(key)).toString('base64');

function make() {
  const names = ['velum-update.pem', 'velum-update-spare.pem'];
  if (names.some(name => existsSync(path.join(FOLDER, name)))) throw new Error(`${FOLDER} already has keys. A new one would cut off every installed browser.`);
  mkdirSync(FOLDER, {recursive: true});
  const lines = names.map(name => {
    const {privateKey} = generateKeyPairSync('ed25519');
    const pem = privateKey.export({format: 'pem', type: 'pkcs8'});
    writeFileSync(path.join(FOLDER, name), pem, {flag: 'wx', mode: 0o600});
    return `    "${publicOf(pem)}",`;
  });
  const text = readFileSync(HEADER, 'utf8');
  const next = text.replace(/(kReleaseKeys\[\] = \{\r?\n)[^}]*\}/, `$1${lines.join('\n')}\n}`);
  if (next === text) throw new Error(`no place for the keys in ${HEADER}`);
  writeFileSync(HEADER, next);
  console.log(`Private keys: ${FOLDER}. Public keys: ${HEADER}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [command, file, key] = process.argv.slice(2);
  if (command === 'make') make();
  else if (command === 'sign') console.log(signature(readFileSync(file, 'utf8'), readFileSync(key, 'utf8')));
  else { console.error('make | sign FILE KEY'); process.exit(1); }
}
