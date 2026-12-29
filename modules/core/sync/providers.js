// Where the encrypted files lie. A storage needs four functions:
//   list()             -> [{name, version}]; version changes with the contents
//   read(name)         -> Uint8Array, or null if there is no such file
//   write(name, bytes)
//   remove(name)
// It sees only encrypted files, so it need not be trusted.
import {SyncError} from './crypto.js';
import {google} from './google.js';

const FOLDER = 'Velum Sync';

// ---------- a folder on this computer ----------
// Any program can carry it to the other devices: Google Drive, Yandex Disk,
// OneDrive, Dropbox, Syncthing, a network drive or a USB stick.

function folder({handle}) {
  const guarded = async task => {
    try {
      return await task();
    } catch (error) {
      if (error.name === 'NotFoundError') throw new SyncError('missing');
      if (error.name === 'NotAllowedError') throw new SyncError('access');
      throw error;
    }
  };
  const place = () => guarded(() => handle.getDirectoryHandle(FOLDER, {create: true}));
  const file = async name => (await place()).getFileHandle(name).then(each => each.getFile(), error => {
    if (error.name === 'NotFoundError') return null;
    throw error;
  });
  return {
    list: () => guarded(async () => {
      const files = [];
      for await (const [name, each] of (await place()).entries()) {
        if (each.kind !== 'file') continue;
        const {size, lastModified} = await each.getFile();
        files.push({name, version: `${size}-${lastModified}`});
      }
      return files;
    }),
    read: name => guarded(async () => {
      const found = await file(name);
      return found && new Uint8Array(await found.arrayBuffer());
    }),
    write: (name, bytes) => guarded(async () => {
      // Written to a temporary file and moved, so nobody sees a half of it.
      const stream = await (await (await place()).getFileHandle(name, {create: true})).createWritable();
      await stream.write(bytes);
      await stream.close();
    }),
    remove: name => guarded(async () => (await place()).removeEntry(name)),
  };
}

// ---------- WebDAV ----------
// Yandex Disk, Nextcloud, ownCloud, Koofr, a home server.

function webdav({url, user, password}) {
  const root = new URL(url.endsWith('/') ? url : `${url}/`);
  // The password goes with every request.
  if (root.protocol !== 'https:' && !/^(localhost|127\.0\.0\.1|\[::1\])$/.test(root.hostname)) throw new SyncError('insecure');
  const base = new URL(`${encodeURIComponent(FOLDER)}/`, root);
  const authorization = `Basic ${btoa(Array.from(new TextEncoder().encode(`${user}:${password}`), byte => String.fromCharCode(byte)).join(''))}`;
  async function ask(method, address, {headers, body, allow = []} = {}) {
    let response;
    try {
      response = await fetch(address, {method, body, headers: {...headers, authorization}, credentials: 'omit', cache: 'no-store', redirect: 'follow'});
    } catch {
      throw new SyncError('network');
    }
    if (response.ok || allow.includes(response.status)) return response;
    if (response.status === 401 || response.status === 403) throw new SyncError('login');
    if (response.status === 507) throw new SyncError('full');
    throw new SyncError('server', `${method}: ${response.status}`);
  }
  const listing = async () => ask('PROPFIND', base, {headers: {depth: '1', 'content-type': 'application/xml'}, allow: [404],
    body: '<?xml version="1.0"?><propfind xmlns="DAV:"><prop><getetag/><getlastmodified/><getcontentlength/></prop></propfind>'});
  // No XML parser in a service worker. Namespaces have any prefix.
  const pick = (xml, tag) => xml.match(new RegExp(`<(?:[\\w-]+:)?${tag}(?:\\s[^>]*)?>([^<]*)<`, 'i'))?.[1].trim() ?? '';
  return {
    async list() {
      let response = await listing();
      if (response.status === 404) {
        await ask('MKCOL', base, {allow: [405]});
        response = await listing();
      }
      const xml = await response.text();
      return xml.split(/<(?:[\w-]+:)?response(?:\s[^>]*)?>/i).slice(1).map(part => ({
        name: decodeURIComponent(pick(part, 'href').split('/').pop()),
        version: [pick(part, 'getetag'), pick(part, 'getlastmodified'), pick(part, 'getcontentlength')].join(' '),
      })).filter(each => each.name);
    },
    async read(name) {
      const response = await ask('GET', new URL(name, base), {allow: [404]});
      return response.status === 404 ? null : new Uint8Array(await response.arrayBuffer());
    },
    write: (name, bytes) => ask('PUT', new URL(name, base), {body: bytes, headers: {'content-type': 'application/octet-stream'}}),
    remove: name => ask('DELETE', new URL(name, base), {allow: [404]}),
  };
}

export const PROVIDERS = {folder, webdav, google};

/** settings: {type, ...}, see the functions above. */
export function connect(settings) {
  const make = PROVIDERS[settings?.type];
  if (!make) throw new SyncError('missing');
  return make(settings);
}
