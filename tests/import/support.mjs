// Made-up profiles of other browsers.
import {mkdirSync, rmSync, writeFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';

const field = (number, bytes) => {
  const size = [];
  for (let n = bytes.length; ; n >>= 7) { if (n < 128) { size.push(n); break; } size.push(n & 127 | 128); }
  return Buffer.concat([Buffer.from([number << 3 | 2, ...size]), bytes]);
};
/** The file "Tablo" as Yandex Browser writes it: item > site > address. */
export const tablo = urls => new Uint8Array(Buffer.concat([Buffer.from([1 << 3, 5]),
  ...urls.map(url => field(2, field(1, Buffer.concat([field(1, Buffer.from(url)), field(2, Buffer.from('title'))]))))]));

export const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const chromeTime = ms => BigInt(Math.round(ms)) * 1000n + 11644473600000000n;

/** pages: [[url, title, days ago, visits]] */
export function profile(folder, {name = 'Default', title, bookmarks, account, pages, tiles, links, icons = []}) {
  const at = `${folder}/${name}`;
  mkdirSync(at, {recursive: true});
  writeFileSync(`${folder}/Local State`, JSON.stringify({profile: {info_cache: {[name]: {name: title ?? 'Я'}}}}));
  writeFileSync(`${at}/Preferences`, JSON.stringify({secret: 'marker', ...(links && {custom_links: {initialized: true, list: links}})}));
  if (bookmarks) writeFileSync(`${at}/Bookmarks`, JSON.stringify({roots: bookmarks}));
  if (account) writeFileSync(`${at}/AccountBookmarks`, JSON.stringify({roots: account}));
  if (tiles) writeFileSync(`${at}/Tablo`, tablo(tiles));
  if (!pages) return;
  const history = new DatabaseSync(`${at}/History`);
  history.exec('CREATE TABLE urls(id INTEGER PRIMARY KEY,url LONGVARCHAR,title LONGVARCHAR,visit_count INTEGER,typed_count INTEGER,last_visit_time INTEGER,hidden INTEGER)');
  const add = history.prepare('INSERT INTO urls(url,title,visit_count,typed_count,last_visit_time,hidden) VALUES(?,?,?,1,?,?)');
  for (const [url, name, days, visits = 1, hidden = 0] of pages) add.run(url, name, visits, chromeTime(Date.now() - days * 864e5), hidden);
  history.close();
  const favicons = new DatabaseSync(`${at}/Favicons`);
  favicons.exec(`CREATE TABLE favicons(id INTEGER PRIMARY KEY,url TEXT,icon_type INTEGER);CREATE TABLE icon_mapping(id INTEGER PRIMARY KEY,page_url TEXT,icon_id INTEGER);
    CREATE TABLE favicon_bitmaps(id INTEGER PRIMARY KEY,icon_id INTEGER,image_data BLOB,width INTEGER,height INTEGER)`);
  icons.forEach((page, i) => {
    favicons.prepare('INSERT INTO favicons VALUES(?,?,1)').run(i + 1, `${new URL(page).origin}/favicon.ico`);
    favicons.prepare('INSERT INTO icon_mapping(page_url,icon_id) VALUES(?,?)').run(page, i + 1);
    favicons.prepare('INSERT INTO favicon_bitmaps(icon_id,image_data,width,height) VALUES(?,?,16,16)').run(i + 1, PNG);
  });
  favicons.close();
}
export const clean = root => rmSync(root, {recursive: true, force: true});
